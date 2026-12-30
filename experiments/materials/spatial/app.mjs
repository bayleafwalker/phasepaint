import {
  worlds,
  preset,
  camera,
  sample,
  anchor,
  HZ,
  phase,
  PERIOD,
} from "./world.mjs";
import { createRenderer } from "./gpu.mjs";

const el = (id) => document.getElementById(id);
const canvas = el("canvas"),
  scene = el("scene");
const load = async () => {
  const r = await fetch("../../giga/plate.frag");
  if (!r.ok) throw Error("Could not load the trusted shader");
  return r.text();
};

async function openStudy() {
  const source = await load();
  let renderer = createRenderer(canvas, source);
  let world = worlds.mail,
    view,
    chosen = "active",
    pin = world.labels[1],
    custom = false;
  let playing = false,
    origin = 0,
    base = 0,
    frame = 0,
    lastPaint = 0,
    request = null,
    action;
  const count = (n) => n.toLocaleString("en-US");
  function cancel() {
    if (request !== null) cancelAnimationFrame(request);
    request = null;
  }
  function positionPin() {
    const box = canvas.getBoundingClientRect();
    const at = anchor(view, pin, box.width, box.height);
    const marker = el("marker"),
      label = el("label");
    marker.hidden = !at;
    if (at) {
      marker.style.left = at.x + "px";
      marker.style.top = at.y + "px";
      label.textContent = pin.text;
      label.style.left = at.x > box.width - 140 ? "auto" : "13px";
      label.style.right = at.x > box.width - 140 ? "13px" : "auto";
      label.style.top =
        at.y < 17 ? "10px" : at.y > box.height - 17 ? "-31px" : "-11px";
    }
    el("pin").textContent =
      pin.text + " · " + pin.x + ", " + pin.y + (at ? "" : " · offscreen");
  }
  function arrange() {
    const rect = action.active,
      outline = el("outline");
    outline.hidden = !rect;
    if (rect) {
      outline.style.left = (rect.x * 100) / canvas.width + "%";
      outline.style.top = (rect.y * 100) / canvas.height + "%";
      outline.style.width = (rect.w * 100) / canvas.width + "%";
      outline.style.height = (rect.h * 100) / canvas.height + "%";
    }
    el("coverage").textContent = rect
      ? `${rect.w} × ${rect.h} px`
      : "None visible";
    el("view").textContent = `${view.w} × ${view.h} at ${view.x}, ${view.y}`;
    el("size").textContent = count(world.w) + " × " + count(world.h) + " cells";
    for (const button of el("presets").children)
      button.setAttribute("aria-pressed", button.value === chosen);
    positionPin();
  }
  function draw(now, layout = false) {
    if (playing)
      frame = (base + Math.floor(((now - origin) * HZ) / 1000)) % PERIOD;
    action = renderer.draw(world, view, frame);
    if (action.rect) {
      el("pixels").textContent = count(action.rect.w * action.rect.h) + " px";
      el("draws").textContent = count(renderer.stats.draws);
    }
    el("scrub").value = frame;
    el("scrub").setAttribute("aria-valuetext", `Tick ${frame} of ${PERIOD}`);
    el("status").textContent = !playing
      ? "Paused"
      : action.active
        ? "Rendering"
        : "Parked";
    el("play").textContent = playing ? "Pause" : "Play";
    if (layout) arrange();
    lastPaint = now;
  }
  function wake() {
    if (playing && action.active && !document.hidden && request === null)
      request = requestAnimationFrame(animate);
  }
  function animate(now) {
    request = null;
    if (now - lastPaint >= 1000 / 24) draw(now);
    wake();
  }
  function refresh() {
    cancel();
    draw(performance.now(), true);
    wake();
  }
  function seek(tick) {
    if (!Number.isSafeInteger(tick) || tick < 0) {
      el("error").textContent =
        "Enter a whole tick from 0 to 9007199254740991.";
      return;
    }
    el("error").textContent = "";
    playing = false;
    frame = phase(tick);
    el("tick").value = tick;
    refresh();
  }
  function change(name) {
    chosen = name;
    view = preset(world, name);
    if (!custom) {
      pin =
        name === "overview"
          ? world.labels[2]
          : world.id === "field" && name !== "detail"
            ? world.labels[0]
            : world.labels[1];
    }
    refresh();
  }
  function move(x, y, w = view.w, h = view.h) {
    chosen = "";
    view = camera(world, Math.round(x), Math.round(y), w, h);
    refresh();
  }
  function zoom(direction) {
    const scale = direction > 0 ? 0.5 : 2;
    const w = Math.min(
      world.w,
      Math.max(43, Math.round((view.w * scale) / 43) * 43),
    );
    const h = (w / 43) * 18;
    const centre = anchor(view, pin, canvas.width, canvas.height)
      ? pin
      : { x: view.x + view.w / 2, y: view.y + view.h / 2 };
    move(centre.x - w / 2, centre.y - h / 2, w, h);
  }
  scene.onchange = () => {
    world = worlds[scene.value];
    custom = false;
    el("error").textContent = "";
    el("tick").value = frame;
    change("active");
  };
  for (const button of el("presets").children)
    button.onclick = () => change(button.value);
  el("minus").onclick = () => zoom(-1);
  el("plus").onclick = () => zoom(1);
  el("focus").onclick = () => move(pin.x - view.w / 2, pin.y - view.h / 2);
  el("play").onclick = () => {
    if (playing) {
      draw(performance.now());
      playing = false;
      el("tick").value = frame;
    } else {
      playing = true;
      base = frame;
      origin = performance.now();
    }
    refresh();
  };
  el("seek").onsubmit = (event) => {
    event.preventDefault();
    const text = el("tick").value.trim();
    seek(/^\d+$/.test(text) ? Number(text) : NaN);
  };
  el("scrub").oninput = (event) => seek(Number(event.target.value));
  canvas.onkeydown = (event) => {
    const d = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    if (d) {
      event.preventDefault();
      move(
        view.x + d[0] * (event.shiftKey ? 1 : view.w * 0.1),
        view.y + d[1] * (event.shiftKey ? 1 : view.h * 0.1),
      );
    } else if (["+", "=", "-"].includes(event.key))
      zoom(event.key === "-" ? -1 : 1);
  };
  let drag = null;
  canvas.onpointerdown = (event) => {
    if (!event.isPrimary) return;
    canvas.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      view,
      pan: false,
    };
  };
  canvas.onpointermove = (event) => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!drag.pan && Math.hypot(dx, dy) < 3) return;
    drag.pan = true;
    move(
      drag.view.x - (dx * view.w) / canvas.clientWidth,
      drag.view.y - (dy * view.h) / canvas.clientHeight,
    );
  };
  canvas.onpointerup = (event) => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.pan) {
      const box = canvas.getBoundingClientRect();
      const column = Math.max(
        0,
        Math.min(
          canvas.width - 1,
          Math.floor(((event.clientX - box.left) * canvas.width) / box.width),
        ),
      );
      const row = Math.max(
        0,
        Math.min(
          canvas.height - 1,
          Math.floor(((event.clientY - box.top) * canvas.height) / box.height),
        ),
      );
      pin = {
        text: "My pin",
        x: view.x + sample(column, view.w, canvas.width),
        y: view.y + sample(row, view.h, canvas.height),
      };
      custom = true;
      positionPin();
    }
    drag = null;
  };
  canvas.onpointercancel = () => (drag = null);
  new ResizeObserver(positionPin).observe(canvas);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancel();
    else refresh();
  });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    cancel();
    playing = false;
    el("warning").hidden = false;
    el("warning").textContent = "Graphics context lost. Waiting for recovery.";
  });
  canvas.addEventListener("webglcontextrestored", () => {
    renderer = createRenderer(canvas, source);
    el("warning").hidden = true;
    refresh();
  });
  scene.value = world.id;
  change(chosen);
  el("warning").hidden = true;
}
openStudy().catch((error) => {
  el("warning").hidden = false;
  el("warning").textContent = "Unable to render. " + error.message;
});
