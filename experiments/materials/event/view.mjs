import { HZ, STEP_MS, STEP_TICKS, SIGNALS } from "./ledger.mjs";
import { openComparison } from "./comparison.mjs";

const byId = id => document.getElementById(id);
const builtIn = JSON.parse(byId("examples").textContent);
const labels = {
  arrive: "Arrives", start: "Starts service", ack: "Delivered",
  dead: "Sent to dead-letter queue", delay: "Sent to retry delay", rejoin: "Rejoins the queue",
};
const ms = tick => (1000 * tick / HZ).toFixed(3) + " ms";
const text = (id, value) => { byId(id).textContent = value; };
let source, comparison, selected, maximum;
let revision = 0;

function describe(event) {
  if (!event) return "End of event record.";
  const worker = event.worker ? " on worker " + event.worker : "";
  const attempt = event.attempt ? ", attempt " + event.attempt + worker : "";
  const failure = event.reason ? ". " + (event.reason === "permanent" ?
    "Invalid address." : "Directory unavailable.") : ".";
  return "Letter #" + event.id + attempt + ". " + labels[event.kind] + failure;
}

function explain(change, sides) {
  if (!change) return "The recorded event sequences are identical.";
  const { left, right, tick } = change;
  if (left?.id !== right?.id || left?.attempt !== right?.attempt ||
    left?.tick !== right?.tick) return "The table shows the earliest differing event number.";
  const [a, b] = sides.map(side => side.policyAt(tick));
  if (left.reason === "permanent" && right.reason === "permanent" && a.classified !== b.classified)
    return "On the earlier branch, classification is active at completion and the invalid address goes straight to the dead-letter queue. On the later branch, the worker commits a retry before classification takes effect.";
  if (left.kind === "ack" && right.reason === "transient" && a.outage !== b.outage) {
    const outcome = right.kind === "dead" ?
      "Attempt " + right.attempt + " reaches the limit of " + b.limit + " and the worker sends the letter to the dead-letter queue." :
      "Attempt " + right.attempt + " is below the limit of " + b.limit + ", so the worker commits a retry.";
    return "On the earlier branch, the directory recovers before the worker completes service at this tick. On the later branch, service finishes during the outage. " + outcome;
  }
  return "Read the decision and the active policy in each column.";
}

function policyText(side, tick) {
  const active = side.policyAt(tick);
  const edits = side.edits.map(edit => edit.tick).join(", ");
  const limit = active.limit + (active.limit === 1 ? " attempt allowed" : " attempts allowed");
  const classification = active.classified ? "classifies invalid addresses" : "retries invalid addresses";
  const outage = active.outage && tick >= 4 * HZ && tick < 6 * HZ ? "directory unavailable" : "directory available";
  return "Policy edit ticks " + (edits || "none") + ". At this position, " + limit +
    ", " + classification + ", " + outage + ".";
}

function seek(mode, value) {
  if (!Number.isSafeInteger(value)) return;
  if (mode === "event") selected = { mode, index: Math.max(0, Math.min(maximum - 1, value)) };
  else selected = { mode, tick: Math.max(0, Math.min(comparison.durationMs * HZ / 1000, value)) };
  render();
}

function render() {
  const { sides } = comparison;
  const { index, tick: requested } = selected;
  const byEvent = selected.mode === "event";
  let latestOrdinal = 0;
  let earliestTick = Infinity;
  for (const [i, side] of sides.entries()) {
    const suffix = i === 0 ? "a" : "b";
    const { ledger, sampled } = side;
    const ordinal = byEvent ? Math.min(index + 1, ledger.length) : ledger.ordinalAt(requested);
    const event = byEvent ? ledger.eventAt(index) : ledger.eventAt(ordinal - 1);
    const tick = byEvent ? event?.tick ?? ledger.lastTick : requested;
    const sampleMs = Math.min(sampled.durationMs, Math.floor(tick / STEP_TICKS) * STEP_MS);
    const exactRow = ledger.rowAt(tick, ordinal);
    const sampledRow = sampled.at(sampleMs);
    latestOrdinal = Math.max(latestOrdinal, ordinal);
    earliestTick = Math.min(earliestTick, tick);
    text("policy-" + suffix, policyText(side, tick));
    const eventLabel = event ? "Tick " + event.tick + " · " + ms(event.tick) + ". " : "";
    text("event-" + suffix, eventLabel + (ordinal || byEvent ? describe(event) : "No event yet."));
    text("caption-" + suffix, "Exact tick " + tick + " and sample at " + sampleMs + " ms");
    const rows = SIGNALS.map((name, j) => {
      const row = document.createElement("tr");
      const label = document.createElement("th");
      label.scope = "row";
      label.textContent = name;
      row.append(label);
      for (const value of [exactRow[j], sampledRow[j]]) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    });
    byId("counts-" + suffix).replaceChildren(...rows);
  }
  const buttonIndex = byEvent ? index : Math.max(0, latestOrdinal - 1);
  byId("ordinal").value = buttonIndex + 1;
  byId("tick").value = byEvent ? earliestTick : requested;
  byId("prev").disabled = buttonIndex === 0;
  byId("next").disabled = buttonIndex >= maximum - 1;
  const where = byEvent ? "Event " + (index + 1) + " of " + maximum :
    "After all events through tick " + requested + " · " + ms(requested);
  text("position", where);
}

function install(data) {
  const opened = openComparison(data);
  source = data;
  comparison = opened;
  const { eventDifference, sampleDifference, focus, sides } = comparison;
  maximum = Math.max(...sides.map(side => side.ledger.length));
  byId("ordinal").max = maximum;
  byId("tick").max = comparison.durationMs * HZ / 1000;
  const eventSummary = eventDifference ? "Event " + (eventDifference.index + 1) +
    " first differs at tick " + eventDifference.tick + " · " + ms(eventDifference.tick) + "." :
    "The event records agree at every position.";
  text("headline", eventSummary);
  text("cause", explain(eventDifference, sides));
  const sampleLead = sampleDifference ? "The first differing sample is at " + sampleDifference.ms + " ms." :
    "The 100 ms samples agree throughout these histories.";
  const lag = sampleDifference && eventDifference ? " The sample follows the first differing event by " +
    ms(sampleDifference.tick - eventDifference.tick) + "." : "";
  text("first-sample", sampleLead + lag);
  byId("jump-event").disabled = !eventDifference;
  byId("jump-sample").disabled = !sampleDifference;
  const sizeSum = kind => sides.reduce((sum, side) => sum + side.bytes[kind], 0);
  text("sizes", "Both branches use " + sizeSum("event") + " event bytes and " + sizeSum("sampled") +
    " sample bytes before transport compression. The JSON file retains both streams and the recipes.");
  for (const [i, side] of sides.entries()) {
    const suffix = i === 0 ? "a" : "b";
    text("trail-title-" + suffix, "Letter #" + focus + " history");
    const items = side.ledger.trail(focus).map(event => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Tick " + event.tick + " · " + describe(event);
      button.addEventListener("click", () => seek("event", event.index));
      item.append(button);
      return item;
    });
    byId("trail-" + suffix).replaceChildren(...items);
  }
  seek("event", eventDifference?.index ?? 0);
}

byId("example").addEventListener("change", () => {
  revision++;
  install(builtIn[Number(byId("example").value)]);
  text("file-status", "");
});
byId("step-form").addEventListener("submit", event => {
  event.preventDefault();
  seek("event", byId("ordinal").valueAsNumber - 1);
});
byId("time-form").addEventListener("submit", event => {
  event.preventDefault();
  seek("tick", byId("tick").valueAsNumber);
});
byId("prev").addEventListener("click", () => seek("event", byId("ordinal").valueAsNumber - 2));
byId("next").addEventListener("click", () => seek("event", byId("ordinal").valueAsNumber));
byId("jump-event").addEventListener("click", () => seek("event", comparison.eventDifference.index));
byId("jump-sample").addEventListener("click", () => seek("tick", comparison.sampleDifference.tick));
byId("file").addEventListener("change", async () => {
  const token = ++revision;
  const file = byId("file").files[0];
  if (!file) return;
  try {
    if (file.size > 1048576) throw Error("File exceeds one MiB");
    const data = JSON.parse(await file.text());
    if (token !== revision) return;
    install(data);
    text("file-status", "Comparison opened for letter #" + comparison.focus + ".");
  } catch (error) {
    if (token === revision) text("file-status", "Comparison could not open. " + error.message);
  } finally {
    if (token === revision) byId("file").value = "";
  }
});
byId("save").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(source) + "\n"], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "letter-" + comparison.focus + ".queue-comparison.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  text("file-status", "Saved both recorded histories and their policy edits.");
});
install(builtIn[0]);
