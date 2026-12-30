import {
  simulate,
  compare,
  branch,
  SAMPLE_TICKS,
  TICKS_PER_SECOND as HZ,
} from "./model.mjs";

const el = (id) => document.getElementById(id);
const clock = el("clock"),
  chart = el("chart"),
  plot = el("plot");
const seconds = (tick) => (tick / HZ).toFixed(3) + " s";
const instant = (tick) => seconds(tick).replace(" s", "");
const sum = (n) => n.toLocaleString("en-US");
const title = ["Retry all", "Classify"];
const tone = ["base", "alt"];
let runs,
  comparison,
  until,
  at = 10 * HZ,
  marker,
  selected = 10,
  branchTick = 0;
let animation = null,
  frameTime,
  previous;
let trails = [];

function rules() {
  return {
    rate: +el("rate").value,
    bad: +el("bad").checked,
    limit: +el("limit").value,
    outage: el("outage").checked,
    shared: el("shared").checked,
  };
}

function recompute(tick = 0) {
  stop();
  branchTick = tick;
  const input = rules();
  const base = simulate(input);
  runs = [base, branch(base, { classified: true }, tick)];
  comparison = compare(...runs);
  until =
    (Math.max(...runs.map((run) => run.samples.length)) - 1) * SAMPLE_TICKS;
  clock.max = until;
  el("fork").textContent = branchTick
    ? "Classify from start"
    : "Classify from here";
  el("recover").hidden = !input.outage;
  el("metric").querySelector('[value="B"]').disabled = !input.shared;
  if (!input.shared && el("metric").value === "B") el("metric").value = "1";
  const { first, sample, delta } = comparison;
  const work = -delta.attempts;
  const successes = delta.done;
  const change =
    successes === 0
      ? "the same number of successes"
      : sum(Math.abs(successes)) +
        (successes > 0 ? " more" : " fewer") +
        (Math.abs(successes) === 1 ? " success" : " successes");
  el("finding").textContent = work
    ? `${sum(Math.abs(work))} ${work > 0 ? "fewer" : "more"} attempts, ${change}.`
    : "Both policies use the same number of attempts.";
  const [a, b] = runs;
  const good = (run) => run.samples.at(-1)[4];
  const poison = input.bad ? input.rate : 0;
  const lost = (run) => run.samples.at(-1)[5] - poison;
  const outcome = `Retry all delivers ${sum(good(a))} messages. Classify delivers ${sum(good(b))}.`;
  let result;
  if (lost(a) === 0 && lost(b) === 0)
    result = "Every valid message survives the outage.";
  else if (lost(a) === 0)
    result = `With less time in the queue, ${lost(b)} valid messages use all their attempts before recovery.`;
  else if (lost(b) === 0)
    result = `Only retry all exhausts the attempts of valid messages during the outage. It loses ${lost(a)}.`;
  else
    result = `During the outage, retry all loses ${lost(a)} valid messages and classify loses ${lost(b)}.`;
  el("interpretation").textContent = !first
    ? !input.bad
      ? "Every message is valid, so there is nothing to classify."
      : input.limit === 1
        ? "With one attempt every failure goes straight to dead letter."
        : "No permanent failure remains to classify after the chosen branch time."
    : outcome +
      " " +
      (input.outage
        ? result
        : `Both policies eventually send all ${poison} invalid messages to dead letter.`);
  el("split").disabled = !first;
  el("split").textContent = first
    ? "First split · " + seconds(first.tick)
    : "No split";
  const when = branchTick
    ? `Classification begins at ${seconds(branchTick)}. `
    : "";
  el("difference").textContent =
    when +
    (first
      ? `At ${seconds(first.tick)}, #${first.left.id} fails permanently. Retry all schedules another attempt. Classify sends it to dead letter.` +
        (sample
          ? ` The first differing 100 ms sample is at ${seconds(sample.tick)}.`
          : "")
      : "The two event histories are identical.");
  el("capacity").textContent = input.shared
    ? "A takes 50 ms. B takes 100 ms. Both queues use the same five workers."
    : "Each occupied slot serves one A message for 50 ms.";
  const counts = [
    ["Workers", "slots"],
    ["Waiting", 1],
    ...(input.shared ? [["Waiting in B", "B"]] : []),
    ["Retry delay", 3],
    ["Completed", 4],
    ["Dead letters", 5],
    ["Arrived", 0],
  ];
  el("counts").innerHTML = counts
    .map(
      ([label, field]) =>
        `<tr><th scope="row">${label}</th><td data-key="${field}"></td><td data-key="${field}"></td></tr>`,
    )
    .join("");
  el("totals").innerHTML = [
    ["All attempts", (run) => sum(run.tried)],
    ["Final dead", (run) => sum(run.samples.at(-1)[5])],
    ["Drain time", (run) => seconds(run.finish)],
  ]
    .map(
      ([label, render]) =>
        `<tr><th scope="row">${label}</th>${runs.map((run) => `<td>${render(run)}</td>`).join("")}</tr>`,
    )
    .join("");
  const terminal = (run, id) => run.trail(id).at(-1).kind;
  const changed =
    b.events.find(
      (e) =>
        e.reason === "transient" &&
        e.kind === "dead" &&
        terminal(a, e.id) === "ack",
    ) ??
    a.events.find(
      (e) =>
        e.reason === "transient" &&
        e.kind === "dead" &&
        terminal(b, e.id) === "ack",
    );
  const recovered = b.events.find(
    (e) =>
      e.kind === "delay" &&
      e.reason === "transient" &&
      terminal(b, e.id) === "ack",
  );
  const choices = [[10, input.bad ? "Invalid" : "Valid"]];
  if (changed) choices.push([changed.id, "Split outcome"]);
  if (recovered && recovered.id !== changed?.id)
    choices.push([recovered.id, "Recovered"]);
  if (input.shared) choices.push(["B1", "Shared"]);
  el("picks").replaceChildren(
    ...choices.map(([id, text]) => {
      const button = document.createElement("button");
      button.textContent = `${text} #${id}`;
      button.value = id;
      button.onclick = () => inspect(id);
      return button;
    }),
  );
  inspect(changed?.id ?? recovered?.id ?? 10);
  draw();
  seek(Math.min(at, until));
}

function describe(event) {
  const { kind, reason, attempt, worker, lane } = event;
  const failure = reason === "permanent" ? "Permanent" : "Transient";
  return {
    arrive: "Entered queue " + lane,
    rejoin: "Rejoined the tail",
    start: `Attempt ${attempt} · worker ${worker}`,
    ack: "Acknowledged",
    dead: failure + " → dead letter",
    delay: failure + " → 500 ms delay",
  }[kind];
}

function inspect(id) {
  const traces = runs.map((run) => run.trail(id));
  if (!traces[0].length) {
    el("invalid").textContent =
      "Choose an A number from 1 to " +
      runs[0].rules.rate * 10 +
      (runs[0].rules.shared ? " or B1 to B180." : ".");
    return;
  }
  selected = id;
  el("invalid").textContent = "";
  el("message").value = selected;
  for (const button of el("picks").children)
    button.setAttribute("aria-pressed", button.value === String(id));
  const [a, b] = traces.map((trace) => trace.at(-1));
  const reason = traces.flat().some((e) => e.reason === "permanent")
    ? "invalid"
    : "valid";
  const late = a.kind === "ack" ? a : b;
  const early = a.kind === "dead" ? a : b;
  el("story").textContent =
    a.kind !== b.kind
      ? `#${id} is valid. In ${a.kind === "ack" ? "Retry all" : "Classify"}, it succeeds ${late.tick < 4 * HZ ? "before the outage" : "after recovery"} at ${seconds(late.tick)}. The other run exhausts its attempts at ${seconds(early.tick)}, while the dependency is still down.`
      : reason === "invalid"
        ? `#${id} is permanently invalid. More time cannot repair its input.`
        : b.lane === "B"
          ? `#${id} needs a worker for 100 ms. It shares capacity with A, but does not call the failing dependency.`
          : b.kind === "dead"
            ? `#${id} is valid. Both runs exhaust its attempt budget during the outage.`
            : traces.flat().some((e) => e.kind === "delay")
              ? `#${id} is valid. At least one attempt fails during the outage. Both policies eventually deliver it.`
              : `#${id} succeeds without a retry in both runs.`;
  const panels = traces.map((events, index) => {
    const trail = document.createElement("div");
    trail.className = "trail " + tone[index];
    const end = events.at(-1);
    trail.innerHTML = `<h3>${title[index]}<span>${end.kind === "ack" ? "Delivered" : "Dead letter"} · ${seconds(end.tick)}</span></h3>`;
    for (const event of events) {
      const row = document.createElement("button");
      row.className = "event";
      row.innerHTML = `<span>${describe(event)}</span><time datetime="PT${instant(event.tick)}S">${seconds(event.tick)}</time>`;
      row.dataset.tick = event.tick;
      row.onclick = () => jump(event.tick);
      trail.append(row);
    }
    return trail;
  });
  el("trails").replaceChildren(...panels);
  trails = panels.map((panel) => [...panel.querySelectorAll(".event")]);
  markEvents();
}

function markEvents() {
  for (const trail of trails) {
    const active = trail.findLast((button) => +button.dataset.tick <= at);
    for (const button of trail) {
      button.setAttribute("aria-current", String(button === active));
      button.dataset.after = String(+button.dataset.tick > at);
    }
  }
}

function value(state, metric) {
  return metric === "B" ? state.lanes.B[1] : state.row[+metric];
}

function draw() {
  const metric = el("metric").value;
  const series = runs.map((run) =>
    metric === "B"
      ? run.lanes.B.map((row) => row[1])
      : run.samples.map((row) => row[+metric]),
  );
  const w = plot.clientWidth,
    h = plot.clientHeight;
  const peak = Math.max(1, ...series.flat());
  const scale = 10 ** Math.floor(Math.log10(peak));
  const top = Math.max(2, Math.ceil(peak / (scale / 2)) * (scale / 2));
  const start = top >= 1000 ? 44 : 32,
    end = w - 9,
    bottom = h - 29;
  const x = (t) => start + ((end - start) * t) / until;
  const y = (v) => bottom - ((bottom - 29) * Math.min(v, top)) / top;
  const number = (n) => n.toFixed(2);
  const label = el("metric").selectedOptions[0].textContent;
  chart.setAttribute(
    "aria-label",
    `${label} over ${instant(until)} seconds. Peaks of ${Math.max(...series[0])} for retry all and ${Math.max(...series[1])} for classify.`,
  );
  chart.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const marks = [];
  if (runs[0].rules.outage) {
    marks.push(`<rect x="${x(4 * HZ)}" y="23" width="${x(6 * HZ) - x(4 * HZ)}" height="${bottom - 23}" fill="#f3e5c4" />
      <text x="${x(5 * HZ)}" y="15" text-anchor="middle">outage</text>`);
  }
  for (const mark of [0, Math.round(top / 2), top]) {
    marks.push(`<line x1="${start}" y1="${y(mark)}" x2="${end}" y2="${y(mark)}" stroke="#d8dbd2"/>
      <text x="${start - 7}" y="${y(mark) + 4}" text-anchor="end">${mark}</text>`);
  }
  for (let second = 0; second <= until / HZ; second += w < 420 ? 4 : 2) {
    if (x(second * HZ) > end - 6) continue;
    marks.push(
      `<text x="${x(second * HZ)}" y="${h - 10}" text-anchor="middle">${second}s</text>`,
    );
  }
  for (const [index, line] of series.entries()) {
    const color = index ? "var(--alt)" : "var(--base)";
    const d = line
      .map(
        (v, i) =>
          `${i === 0 ? "M" : "L"}${number(x(i * SAMPLE_TICKS))} ${number(y(v))}`,
      )
      .join("");
    const last = x((line.length - 1) * SAMPLE_TICKS);
    marks.push(`<path d="${d}L${last} ${bottom}H${start}Z" fill="${color}" opacity=".06"/>
      <path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" ${index ? 'stroke-dasharray="7 4"' : ""}/>`);
  }
  marks.push(`<g id="cursor"><line y1="24" y2="${bottom}" stroke="var(--ink)" stroke-width="1.25"/>
    <circle r="5" fill="var(--base)" stroke="white" stroke-width="1.5"/>
    <circle r="3.5" fill="var(--alt)" stroke="white" stroke-width="1"/></g>`);
  chart.innerHTML = marks.join("");
  const cursor = el("cursor");
  marker = (states) => {
    cursor.setAttribute("transform", `translate(${x(at)} 0)`);
    cursor
      .querySelectorAll("circle")
      .forEach((node, i) =>
        node.setAttribute("cy", y(value(states[i], metric))),
      );
  };
  plot.onclick = (event) => {
    const fraction =
      (event.clientX - plot.getBoundingClientRect().left - start) /
      (end - start);
    jump(Math.round((fraction * until) / 10) * 10);
  };
  marker(runs.map((run) => run.stateAt(at)));
}

function seek(tick) {
  at = Math.max(0, Math.min(until, tick));
  clock.value = at;
  el("time").textContent = seconds(at);
  clock.setAttribute("aria-valuetext", seconds(at));
  el("now").textContent = "At " + seconds(at);
  el("fork").disabled = !branchTick && (at === 0 || at >= runs[0].finish);
  const states = runs.map((run) => run.stateAt(at));
  for (const row of el("counts").rows) {
    for (let i = 0; i < 2; i++) {
      const state = states[i],
        cell = row.cells[i + 1],
        key = cell.dataset.key;
      if (key === "slots") {
        const occupants = state.workers.map((id) =>
          id === null ? "·" : typeof id === "string" ? "B" : "A",
        );
        const slots = occupants.join("");
        if (cell.dataset.slots !== slots) {
          cell.dataset.slots = slots;
          cell.innerHTML =
            '<span class="slots" aria-hidden="true">' +
            occupants
              .map((letter) => `<i data-lane="${letter}">${letter}</i>`)
              .join("") +
            "</span>";
        }
        const names = state.workers
          .map((id) => (id == null ? "free" : "#" + id))
          .join(", ");
        cell.title = names;
        cell.setAttribute(
          "aria-label",
          state.row[2] + " busy. Workers in order: " + names,
        );
      } else cell.textContent = sum(value(state, key));
    }
  }
  marker(states);
  markEvents();
}

function stop() {
  if (animation !== null) cancelAnimationFrame(animation);
  animation = null;
  el("play").textContent = "Play";
}

function jump(tick) {
  stop();
  seek(tick);
}

function advance(timestamp) {
  if (previous === undefined) previous = timestamp;
  frameTime += Math.min(timestamp - previous, 100);
  previous = timestamp;
  if (frameTime >= 1000 / 30) {
    const ticks = Math.floor((frameTime * HZ) / 10000) * 10;
    frameTime -= (ticks * 1000) / HZ;
    seek(at + ticks);
  }
  if (at >= until) stop();
  else animation = requestAnimationFrame(advance);
}

el("play").onclick = () => {
  if (animation !== null) {
    stop();
    return;
  }
  if (at >= until) seek(0);
  el("play").textContent = "Pause";
  previous = undefined;
  frameTime = 0;
  animation = requestAnimationFrame(advance);
};
clock.oninput = () => jump(+clock.value);
clock.onkeydown = (event) => {
  if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
    event.preventDefault();
    jump(
      at +
        (event.key === "ArrowRight" ? 1 : -1) *
          (event.shiftKey ? 10 : SAMPLE_TICKS),
    );
  }
};
el("split").onclick = () => {
  inspect(comparison.first.left.id);
  jump(comparison.first.tick);
};
el("recover").onclick = () => jump(6 * HZ);
el("close").onclick = () => jump(10 * HZ);
el("drain").onclick = () => jump(Math.max(...runs.map((run) => run.finish)));
el("fork").onclick = () => recompute(branchTick ? 0 : at);
el("metric").onchange = draw;
el("rules").onchange = () => recompute();
el("reset-rules").onclick = () => {
  el("rules").reset();
  at = 10 * HZ;
  el("metric").value = "1";
  recompute();
};
el("lookup").onsubmit = (event) => {
  event.preventDefault();
  const raw = el("message").value.trim().toUpperCase();
  inspect(/^[1-9]\d*$/.test(raw) ? Number(raw) : raw);
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
});
recompute();
new ResizeObserver(draw).observe(plot);
