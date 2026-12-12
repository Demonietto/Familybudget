// SVG donut: radius 42% of the box, stroke 14%, one circle per category with spend,
// in grid order, starting at 12 o'clock. Grey when the month has no expenses.
import { h, s } from './dom.js';
import { formatEUR } from '../domain/money.js';

const R = 42;
const STROKE = 14;
const C = 2 * Math.PI * R;

/** segments: [{color, value}] (cents); total: cents; balance: text or '' */
export function renderRing({ segments, total, balance = '' }) {
  const sum = segments.reduce((n, x) => n + x.value, 0);
  const circles = [];
  if (sum <= 0) {
    circles.push(s('circle', { cx: 50, cy: 50, r: R, fill: 'none', stroke: '#2a2e37', 'stroke-width': STROKE }));
  } else {
    let acc = 0;
    for (const seg of segments) {
      if (seg.value <= 0) continue;
      const len = (seg.value / sum) * C;
      circles.push(s('circle', {
        cx: 50,
        cy: 50,
        r: R,
        fill: 'none',
        stroke: seg.color,
        'stroke-width': STROKE,
        'stroke-dasharray': `${len} ${C - len}`,
        'stroke-dashoffset': String(-acc),
      }));
      acc += len;
    }
  }
  const svg = s('svg', { viewBox: '0 0 100 100', role: 'img', 'aria-label': `Spese ${formatEUR(total)}` },
    s('g', { transform: 'rotate(-90 50 50)' }, circles));
  return h('div', { class: 'ring-wrap' },
    svg,
    h('div', { class: 'ring-center' },
      h('div', { class: 'ring-caption' }, 'Spese'),
      h('div', { class: 'ring-total' }, formatEUR(total)),
      balance ? h('div', { class: 'ring-balance' }, balance) : null));
}
