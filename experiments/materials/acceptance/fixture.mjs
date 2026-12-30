// The literal closing tag is intentionally ordinary drawing text. It must
// survive JSON, HTML packaging, file playback and SVG foreignObject labels.
export const text = {
  title: "Yöposti Turussa",
  inbox: "Saapuneet",
  worker: "Käsittely",
  delivered: "Perillä",
  shelf: "Viive",
  folio: "ÅBO · script · </script> & <b>työjono</b> · “yö”",
};
export const waiting = { signal: "waiting", type: "u32", unit: "messages" };

export function drawingForEditor(example) {
  const drawing = structuredClone(example);
  drawing.title = text.title;
  drawing.revision++;
  const all = [...drawing.items, ...drawing.cues.flatMap((cue) => cue.items)];
  for (const id of ["inbox", "worker", "delivered", "shelf", "folio"]) {
    const object = all.find((item) => item.id === id);
    if (!object) throw Error("Missing example object " + id);
    object.lang = "fi";
    // Rename the two linked endpoints via Studio's controls in the browser.
    if (id !== "inbox" && id !== "worker") object.text = text[id];
    if (id === "folio") object.locked = true;
    if (id === "inbox") {
      object.size = 22;
      object.binding = { ...waiting };
    }
  }
  return drawing;
}

// Expected counts at authored pins, independent of the model, trace decoder
// and curated manifest. In particular a genuine zero must not look missing.
export const pins = {
  headroom: { at: 10000, waiting: 0, drawing: "normal" },
  saturation: { at: 10000, waiting: 199, drawing: "normal" },
  "bad-data": { at: 10000, waiting: 0, drawing: "drain" },
  retries: { at: 10000, waiting: 57, drawing: "retry" },
  "one-try": { at: 10000, waiting: 0, drawing: "drain" },
  interruption: { at: 10000, waiting: 57, drawing: "retry" },
  outage: { at: 14000, waiting: 0, drawing: "retry" },
  classify: { at: 14000, waiting: 0, drawing: "drain" },
};
