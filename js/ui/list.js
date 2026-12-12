// #/movimenti: the month's expenses grouped by day, with category and "Pagato da" filters
// and, for one category, the per-subcategory breakdown. Tap -> edit, ✕ -> delete with undo.
import { h } from './dom.js';
import { attachSwipe, monthBar } from './home.js';
import { categoryChips, categoryDot, deleteWithUndo, openExpenseForm, paymentOptions, segmented } from './expense-form.js';
import { formatEUR } from '../domain/money.js';
import { subcategoryTotals } from '../domain/budget.js';
import { categoryOf, subcategoryOf, userName } from '../store.js';

const WEEKDAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const ALL = { id: '', nome: 'Tutte', icona: 'list', colore: '#6b7280' };

/** '2026-12-11' -> 'venerdì 11 dicembre' */
export function dayLabel(date) {
  const [y, m, d] = date.split('-').map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  return `${WEEKDAYS[wd]} ${d} ${MONTHS[m - 1]}`;
}

const catOrUnknown = (id) => categoryOf(id) || { id, nome: id, icona: 'dots', colore: '#9E9E9E' };

function splitLabel(row) {
  return row.ripartizione === 'comune' ? 'comune' : `di ${userName(row.ripartizione)}`;
}

/** 'Casa › Affitto' when the row has a subcategory (unknown ids shown as the id). */
function categoryLabel(row, cat) {
  if (!row.sottocategoria) return cat.nome;
  const s = subcategoryOf(row.sottocategoria);
  return `${cat.nome} › ${s ? s.nome : row.sottocategoria}`;
}

function itemRow(app, row) {
  const cat = catOrUnknown(row.categoria);
  const label = categoryLabel(row, cat);
  const sub = [`${userName(row.metodo_pagamento)} · ${splitLabel(row)}`];
  if (row._syncError) sub.push(`errore: ${row._syncError}`);
  else if (row._dirty) sub.push('in attesa');
  return h('div', { class: 'item' },
    h('button', {
      type: 'button',
      class: 'row',
      style: { flex: '1', minWidth: '0', background: 'transparent', padding: '0', textAlign: 'left' },
      onClick: () => openExpenseForm(app, { row }),
    },
    categoryDot(cat, { cls: 'cat-circle small' }),
    h('div', { class: 'item-main' },
      h('div', { class: 'item-title' }, row.nota || label),
      h('div', { class: 'item-sub' }, `${row.nota ? `${label} · ` : ''}${sub.join(' · ')}`)),
    h('div', { class: 'item-amount' }, formatEUR(row.importo))),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Elimina', onClick: () => deleteWithUndo(app, row.id) }, '✕'));
}

/** Category chips: "Tutte" + the categories with spend in the month (+ the selected one), in home order. */
function categoryFilter(app, rows, selected) {
  const { state } = app.store;
  const ids = new Set(rows.map((r) => r.categoria));
  if (selected) ids.add(selected);
  const known = state.categories.filter((c) => ids.has(c.id));
  const unknown = [...ids].filter((id) => !state.categories.some((c) => c.id === id)).map(catOrUnknown);
  return categoryChips([ALL, ...known, ...unknown], selected || '', async (id) => {
    app.store.set({ listCategory: id || null });
    await app.render();
  });
}

function payerFilter(app, selected) {
  return segmented([{ value: '', label: 'Tutti' }, ...paymentOptions()], selected || '', async (v) => {
    app.store.set({ listPayer: v || null });
    await app.render();
  });
}

function breakdownCard(app, rows, categoria) {
  const cat = catOrUnknown(categoria);
  const total = rows.reduce((n, r) => n + r.importo, 0);
  const lines = subcategoryTotals(rows, categoria, app.store.state.subcategories || []);
  return h('div', { class: 'card breakdown' },
    h('div', { class: 'row between' },
      h('div', { class: 'row' }, categoryDot(cat, { cls: 'cat-circle small' }), h('strong', null, cat.nome)),
      h('strong', null, formatEUR(total))),
    lines.map((l) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, l.nome), h('span', null, formatEUR(l.amount)))));
}

export async function renderList(app) {
  const { state } = app.store;
  const all = await app.repo.listMonth(state.month);
  const { listCategory, listPayer } = state;
  const rows = all.filter((r) => (!listCategory || r.categoria === listCategory)
    && (!listPayer || r.metodo_pagamento === listPayer));
  const body = [];
  if (rows.length === 0) {
    body.push(h('div', { class: 'empty' }, all.length ? 'Nessuna spesa con questi filtri' : 'Nessuna spesa in questo mese'));
  } else {
    let day = null;
    for (const row of rows) {
      if (row.data !== day) {
        day = row.data;
        const dayTotal = rows.filter((r) => r.data === day).reduce((n, r) => n + r.importo, 0);
        body.push(h('div', { class: 'day-title row between' }, h('span', null, dayLabel(day)), h('span', null, formatEUR(dayTotal))));
      }
      body.push(itemRow(app, row));
    }
  }
  const total = rows.reduce((n, r) => n + r.importo, 0);
  const filters = h('div', { class: 'list-filters' }, categoryFilter(app, all, listCategory).el, payerFilter(app, listPayer).el);
  // Scrolling the chips must not trigger the month swipe of the section.
  for (const type of ['touchstart', 'touchend']) filters.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  return attachSwipe(h('section', null,
    monthBar(app),
    h('div', { class: 'row between' }, h('h2', { class: 'screen-title' }, 'Movimenti'), h('strong', null, formatEUR(total))),
    filters,
    listCategory && rows.length ? breakdownCard(app, rows, listCategory) : null,
    body), app);
}
