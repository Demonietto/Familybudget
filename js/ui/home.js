// Home: month header, 5x5 grid with the ring in the centre 3x3 and the categories on
// the 16 perimeter cells (clockwise from the top-left), floating "+" button.
import { h, openSheet } from './dom.js';
import { icon } from './icons.js';
import { renderRing } from './ring.js';
import { categoryDot, openExpenseForm } from './expense-form.js';
import { formatEUR } from '../domain/money.js';
import { addMonths, monthLabel } from '../domain/dates.js';
import { computeMonthlyBalance } from '../domain/balance.js';
import { computeBudgets } from '../domain/budget.js';
import { usersOrDefault } from '../store.js';

const PERIMETER = 16;
const OTHERS = { id: '__altre', nome: 'Altre', icona: 'dots', colore: '#9E9E9E' };

// [row, col] of the perimeter cells, clockwise from the top-left corner.
const CELLS = [
  [1, 1], [1, 2], [1, 3], [1, 4], [1, 5],
  [2, 5], [3, 5], [4, 5], [5, 5],
  [5, 4], [5, 3], [5, 2], [5, 1],
  [4, 1], [3, 1], [2, 1],
];

/** Month header "DICEMBRE 2026" with ‹ › buttons. */
export function monthBar(app) {
  const { month } = app.store.state;
  return h('div', { class: 'month-bar' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Mese precedente', onClick: () => app.setMonth(addMonths(month, -1)) },
      icon('chevron-left')),
    h('div', { class: 'month-label' }, monthLabel(month)),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Mese successivo', onClick: () => app.setMonth(addMonths(month, 1)) },
      icon('chevron-right')));
}

/** Horizontal swipe (dx > 60 px, |dy| < 40 px) changes the month. */
export function attachSwipe(el, app) {
  let start = null;
  el.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    start = { x: t.clientX, y: t.clientY };
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 40) app.setMonth(addMonths(app.store.state.month, dx < 0 ? 1 : -1));
  }, { passive: true });
  return el;
}

/**
 * Cells for the grid: the first 16 active categories (or 15 + "Altre"), each with the
 * month's amount. Spend of inactive/unknown categories goes to "altro" (or the last cell).
 */
export function buildCells(categories, rows) {
  const active = categories.filter((c) => c.attiva !== false);
  const shown = active.length > PERIMETER ? active.slice(0, PERIMETER - 1) : active;
  const overflow = active.length > PERIMETER ? active.slice(PERIMETER - 1) : [];
  const amount = new Map(active.map((c) => [c.id, 0]));
  let leftover = 0;
  for (const r of rows) {
    if (amount.has(r.categoria)) amount.set(r.categoria, amount.get(r.categoria) + r.importo);
    else leftover += r.importo;
  }
  if (leftover && amount.has('altro')) amount.set('altro', amount.get('altro') + leftover);
  const cells = shown.map((c) => ({ cat: c, amount: amount.get(c.id) }));
  if (overflow.length) {
    cells.push({
      cat: OTHERS,
      amount: overflow.reduce((n, c) => n + amount.get(c.id), 0),
      overflow: overflow.map((c) => ({ cat: c, amount: amount.get(c.id) })),
    });
  }
  if (leftover && !amount.has('altro') && cells.length) cells[cells.length - 1].amount += leftover;
  return cells;
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE = 10;

/**
 * Long press (500 ms without moving more than 10 px) with pointer events. consume()
 * returns true once after a long press, so the click that follows it is suppressed.
 */
function longPress(onLong) {
  let timer = null;
  let start = null;
  let fired = false;
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
    start = null;
  };
  return {
    attach(el) {
      el.addEventListener('pointerdown', (e) => {
        cancel();
        fired = false;
        start = { x: e.clientX, y: e.clientY };
        timer = setTimeout(() => {
          timer = null;
          fired = true;
          onLong();
        }, LONG_PRESS_MS);
      });
      el.addEventListener('pointermove', (e) => {
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > LONG_PRESS_MOVE) cancel();
      });
      for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(type, cancel);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    },
    consume() {
      const was = fired;
      fired = false;
      return was;
    },
  };
}

function openOthers(app, cell) {
  openSheet('Altre categorie', (close) => h('div', null, cell.overflow.map((o) => h('button', {
    type: 'button',
    class: 'item',
    onClick: () => {
      close();
      openExpenseForm(app, { categoria: o.cat.id });
    },
  },
  categoryDot(o.cat, { lit: o.amount > 0, cls: 'cat-circle small' }),
  h('div', { class: 'item-main' }, h('div', { class: 'item-title' }, o.cat.nome)),
  h('div', { class: 'item-amount' }, formatEUR(o.amount))))));
}

export async function renderHome(app) {
  const { state } = app.store;
  const rows = await app.repo.listMonth(state.month);
  const total = rows.reduce((n, r) => n + r.importo, 0);
  const cells = buildCells(state.categories, rows);
  const balance = computeMonthlyBalance(rows, usersOrDefault(state));
  // Same budgets as the Budget page (manual, otherwise estimated), shown in whole euros.
  const budgets = computeBudgets(await app.repo.allExpenses(), await app.repo.listBudgets(), state.categories, state.month);
  const budgetOf = new Map(budgets.rows.filter((r) => r.effective).map((r) => [r.categoria, r.effective.amount]));

  const grid = h('div', { class: 'home-grid' });
  cells.forEach((cell, i) => {
    const [row, col] = CELLS[i];
    const lit = cell.amount > 0;
    const budget = budgetOf.get(cell.cat.id);
    const budgetText = budget ? Math.round(budget / 100).toLocaleString('it-IT') : null;
    const press = cell.overflow ? null : longPress(() => {
      app.store.set({ listCategory: cell.cat.id });
      app.navigate('#/movimenti');
    });
    const el = h('button', {
      type: 'button',
      class: ['cat-cell', lit ? null : 'dimmed'],
      style: { gridRow: String(row), gridColumn: String(col) },
      'aria-label': `${cell.cat.nome} ${formatEUR(cell.amount)}${budget ? `, budget ${formatEUR(budget)}` : ''}`,
      onClick: () => {
        if (press && press.consume()) return;
        if (cell.overflow) openOthers(app, cell);
        else openExpenseForm(app, { categoria: cell.cat.id });
      },
    },
    categoryDot(cell.cat, { lit }),
    h('span', { class: 'cat-label' }, cell.cat.nome),
    h('span', { class: 'cat-figures' },
      h('span', { class: 'cat-amount', style: lit ? { color: cell.cat.colore } : { color: '#6b7280' } }, formatEUR(cell.amount)),
      budgetText ? h('span', { class: 'cat-budget' }, `/ ${budgetText}`) : null));
    if (press) press.attach(el);
    grid.append(el);
  });
  grid.append(renderRing({
    segments: cells.map((c) => ({ color: c.cat.colore, value: c.amount })),
    total,
    balance: balance.debtor ? balance.message : '',
  }));

  const fab = h('button', { type: 'button', class: 'fab', 'aria-label': 'Aggiungi spesa', onClick: () => openExpenseForm(app) },
    icon('plus', '#fff'));

  return attachSwipe(h('section', { class: 'home' }, monthBar(app), grid, fab), app);
}
