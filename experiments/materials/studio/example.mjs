// The same three named objects appear in every view. Only the detours,
// annotations and headings depend on the chosen cue.
const label = (id, x, y, w, h, text, size, tone = 'pine') =>
  ({ id, type: 'text', x, y, w, h, text, size, tone, align: 'start', lang: 'en' });
const box = (id, x, y, w, text, tone) =>
  ({ ...label(id, x, y, w, 94, text, 27, tone), type: 'box', align: 'center' });
const route = (id, from, to, tone, period = 1600) =>
  ({ id, type: 'link', from, to, tone, period, reverse: false, route: 'straight' });

export const example = {
  format: 'phasepaint.drawing/1', id: 'mail', revision: 1, title: 'A letter in transit',
  items: [
    { ...box('inbox', 65, 214, 200, 'Inbox', 'pine'),
      binding: { signal: 'waiting', type: 'u32', unit: 'messages' } },
    box('worker', 380, 214, 200, 'Worker', 'ocean'),
    box('delivered', 695, 214, 200, 'Delivered', 'pine'),
    route('take', 'inbox', 'worker', 'pine'),
    route('deliver', 'worker', 'delivered', 'pine', 1200),
    label('folio', 65, 39, 815, 30, 'THE SORTING OFFICE     /     ROUTE STUDY', 18, 'ocean'),
  ],
  cues: [
    {
      id: 'normal', title: 'Delivery', caption: 'The worker reads an address and delivers the letter.',
      items: [
        label('heading-1', 65, 77, 840, 78, 'One trip through the sorting office', 43),
        label('note-1', 65, 372, 825, 86, 'Follow the green marks. Each arrow describes a route that a letter can take.', 26, 'ocean'),
        { id: 'line-1', type: 'ink', points: [[66,465],[134,461],[212,462],[295,466]], tone:'amber', width:5 },
      ],
    },
    {
      id: 'retry', title: 'Try again', caption: 'When the directory is offline, put the letter back into circulation.',
      items: [
        label('heading-2', 65, 77, 840, 78, 'What if the directory is offline?', 43),
        { ...box('shelf', 380, 392, 200, 'Wait', 'amber'), type: 'ellipse' },
        route('hold', 'worker', 'shelf', 'amber', 900),
        { ...route('rejoin', 'shelf', 'inbox', 'amber', 2600), route: 'elbow' },
        label('note-2', 633, 380, 272, 115, 'Try again when the directory is back.', 24, 'amber'),
      ],
    },
    {
      id: 'drain', title: 'Review', caption: 'Give letters with incomplete addresses to a person.',
      items: [
        label('heading-3', 65, 77, 840, 78, 'What if the street is missing?', 43),
        box('review', 380, 392, 200, 'Review', 'rust'),
        route('send-review', 'worker', 'review', 'rust', 900),
        label('note-3', 633, 380, 272, 115, 'Waiting cannot supply a missing address.', 24, 'rust'),
      ],
    },
  ],
};
