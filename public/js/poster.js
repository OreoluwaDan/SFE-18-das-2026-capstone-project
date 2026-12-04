// Event "posters". The API has no images, so each event gets a drawn poster.
// The picture is chosen from the event id, so an event always keeps the same one.
import { svg } from './ui.js';

// [background, light shape, dark shape]
const PALETTES = [
  ['#1F4FE0', '#F5C84B', '#0B1B5A'],
  ['#C2410C', '#FDBA74', '#431407'],
  ['#0F766E', '#99F6E4', '#042F2E'],
  ['#7C2D12', '#FED7AA', '#431407'],
  ['#BE185D', '#FBCFE8', '#500724'],
  ['#334155', '#CBD5E1', '#0F172A'],
];

// Shapes are drawn on a 200 x 120 canvas. b = light colour, c = dark colour.
const SHAPES = [
  (b, c) => [
    svg('circle', { cx: 140, cy: 66, r: 46, fill: b }),
    svg('circle', { cx: 140, cy: 66, r: 24, fill: c }),
  ],
  (b, c) => [
    svg('rect', { x: 24, y: 22, width: 92, height: 78, rx: 46, fill: b }),
    svg('rect', { x: 84, y: 36, width: 92, height: 62, rx: 31, fill: c, opacity: 0.85 }),
  ],
  (b, c) => [
    svg('path', { d: 'M-10 100 Q30 24 70 80 T140 48 T210 70 V120 H-10Z', fill: b }),
    svg('circle', { cx: 50, cy: 36, r: 18, fill: c }),
  ],
  (b, c) => [
    svg('rect', { x: 20, y: 66, width: 28, height: 70, fill: b }),
    svg('rect', { x: 56, y: 42, width: 28, height: 90, fill: b }),
    svg('rect', { x: 92, y: 58, width: 28, height: 80, fill: b }),
    svg('rect', { x: 128, y: 30, width: 28, height: 110, fill: b }),
    svg('circle', { cx: 168, cy: 26, r: 14, fill: c }),
  ],
  (b, c) => [
    svg('circle', { cx: 70, cy: 72, r: 46, fill: b }),
    svg('circle', { cx: 124, cy: 54, r: 34, fill: c }),
  ],
  (b, c) => [
    svg('rect', { x: 28, y: 24, width: 100, height: 72, fill: b }),
    svg('rect', { x: 80, y: 43, width: 92, height: 55, fill: c }),
  ],
];

export function posterIndex(id) {
  let sum = 0;
  for (const character of String(id)) sum += character.charCodeAt(0);
  return sum % PALETTES.length;
}

// A decorative picture: screen readers skip it.
export function poster(event) {
  const index = posterIndex(event.id);
  const [background, light, dark] = PALETTES[index];
  return svg(
    'svg',
    {
      class: 'poster',
      viewBox: '0 0 200 120',
      preserveAspectRatio: 'xMidYMid slice',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    [svg('rect', { width: 200, height: 120, fill: background }), ...SHAPES[index](light, dark)],
  );
}