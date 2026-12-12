// #/riepilogo: totals by month, quarter or year as a stacked bar chart by category.
// Reads only IndexedDB (no network), so it works offline and in "solo locale".
import { h, s } from './dom.js';
import { icon } from './icons.js';
import { segmented } from './expense-form.js';
import { formatEUR, formatEURWhole } from '../domain/money.js';
import { buildSummary, expenseYears, yearCoverage } from '../domain/summary.js';

const YEAR_MIN = 2000;
const YEAR_MAX = 2100;
const SLOT = 40;
const BAR_W = 24;
const CHART_H = 220;
const BAR_AREA = 170;
const BASELINE = 194;

const PERIOD_OPTIONS = [
  { value: 'mese', label: 'Mese' },
  { value: 'trimestre', label: 'Trimestre' },
  { value: 'anno', label: 'Anno' },
];
const PERIOD_ARIA = { mese: 'mesi', trimestre: 'trimestri', anno: 'anni' };

function currentKey(period, now) {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (period === 'mese') return `${y}-${String(m).padStart(2, '0')}`;
  if (period === 'trimestre') return `${y}-T${Math.ceil(m / 3)}`;
  return String(y);
}

/** Selected bar: the one the user tapped, else the current period if shown, else the last bar with spend. */
function selectedBar(bars, selected, period, now) {
  const pick = (key) => bars.find((b) => b.key === key) || null;
  return (selected && pick(selected)) || pick(currentKey(period, now))
    || [...bars].reverse().find((b) => b.total > 0) || null;
}

const dot = (colore) => h('span', { class: 'legend-dot', style: { background: colore } });

function chart(summary, period, sel, onSelect) {
  const { bars, maxTotal, total } = summary;
  const groups = bars.map((bar, i) => {
    const x = i * SLOT + (SLOT - BAR_W) / 2;
    let y = BASELINE;
    const rects = bar.segments.map((sgm) => {
      const height = (sgm.amount / maxTotal) * BAR_AREA;
      y -= height;
      return s('rect', { x, y, width: BAR_W, height, fill: sgm.colore });
    });
    const dimmed = sel && sel.key !== bar.key;
    return s('g', {
      class: 'summary-bar',
      opacity: dimmed ? '0.45' : null,
      onClick: () => onSelect(bar.key),
    },
    s('rect', { x: i * SLOT, y: 0, width: SLOT, height: CHART_H, fill: 'transparent' }),
    rects,
    bar.total > 0 ? s('text', {
      x: i * SLOT + SLOT / 2, y: y - 4, 'text-anchor': 'middle', 'font-size': 9, class: 'summary-bar-total',
    }, formatEURWhole(bar.total)) : null,
    s('text', {
      x: i * SLOT + SLOT / 2, y: BASELINE + 16, 'text-anchor': 'middle', 'font-size': 11, class: 'summary-bar-label',
    }, bar.label));
  });
  return s('svg', {
    class: 'summary-chart',
    viewBox: `0 0 ${bars.length * SLOT} ${CHART_H}`,
    role: 'img',
    'aria-label': `Spese per ${PERIOD_ARIA[period]}: totale ${formatEUR(total)}`,
  },
  s('line', { x1: 0, y1: BASELINE, x2: bars.length * SLOT, y2: BASELINE, class: 'summary-axis' }),
  groups);
}

function detail(bar, title) {
  const lines = bar.segments.map((sgm) => h('div', { class: 'kv' },
    h('span', { class: 'row' }, dot(sgm.colore), sgm.nome),
    h('span', null, formatEUR(sgm.amount),
      h('span', { class: 'muted small' }, ` ${Math.round((sgm.amount / bar.total) * 100)}%`))));
  return h('div', { class: 'card summary-detail' },
    h('div', { class: 'row between' }, h('strong', null, title), h('strong', null, formatEUR(bar.total))),
    lines.length ? lines : h('div', { class: 'muted small' }, 'Nessuna spesa'));
}

export async function renderSummary(app) {
  const { state } = app.store;
  const [expenses, cursors, token] = await Promise.all([
    app.repo.allExpenses(), app.db.getMeta('cursors'), app.db.getMeta('token'),
  ]);
  const now = new Date();
  if (!state.summary) {
    const y = Number(String(state.month || '').slice(0, 4)) || now.getFullYear();
    state.summary = { period: 'mese', year: y, selected: null };
  }
  const withData = expenseYears(expenses);
  const body = h('div');

  const update = (patch) => {
    app.store.set({ summary: { ...app.store.state.summary, ...patch } });
    draw();
  };

  function yearBar(year) {
    return h('div', { class: 'month-bar' },
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': 'Anno precedente', disabled: year <= YEAR_MIN,
        onClick: () => update({ year: year - 1, selected: null }),
      }, icon('chevron-left')),
      h('div', { class: 'month-label' }, String(year)),
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': 'Anno successivo', disabled: year >= YEAR_MAX,
        onClick: () => update({ year: year + 1, selected: null }),
      }, icon('chevron-right')));
  }

  function draw() {
    const { period, year, selected } = app.store.state.summary;
    const summary = buildSummary(expenses, state.categories, { period, year, currentYear: now.getFullYear() });
    const { bars } = summary;
    const shownYears = period === 'anno' ? bars.map((b) => Number(b.key)) : [year];
    const notes = yearCoverage({
      years: shownYears, anni: state.years, cursors: cursors || {}, syncConfigured: Boolean(token), expenseYears: withData,
    });
    const range = period === 'anno'
      ? (bars.length > 1 ? `${bars[0].label}-${bars[bars.length - 1].label}` : bars[0].label)
      : String(year);
    const content = [];
    if (period !== 'anno') content.push(yearBar(year));
    if (summary.total === 0) {
      content.push(h('div', { class: 'empty' }, 'Nessuna spesa nel periodo'));
    } else {
      const sel = selectedBar(bars, selected, period, now);
      content.push(h('div', { class: 'card summary-chart-card' }, chart(summary, period, sel, (key) => update({ selected: key }))));
      if (sel) content.push(detail(sel, period === 'anno' ? sel.label : `${sel.label} ${year}`));
      content.push(h('div', { class: 'summary-legend' }, summary.legend.map((l) => h('div', { class: 'legend-item' },
        dot(l.colore), h('span', null, l.nome), h('span', { class: 'muted' }, formatEUR(l.amount))))));
      content.push(h('div', { class: 'card row between summary-total' },
        h('span', null, `Totale ${range}:`), h('strong', null, formatEUR(summary.total))));
    }
    if (notes.length) content.push(h('div', { class: 'summary-notes muted small' }, notes.map((n) => h('div', null, n.message))));
    body.replaceChildren(...content);
  }

  const toggle = segmented(PERIOD_OPTIONS, state.summary.period, (period) => update({ period, selected: null }));
  draw();
  return h('section', null,
    h('h2', { class: 'screen-title' }, 'Riepilogo'),
    toggle.el,
    body);
}
