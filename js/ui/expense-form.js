// Full-screen calculator entry screen for adding/editing an expense, plus the small form
// widgets shared with the other screens.
import { h, openScreen, openSheet } from './dom.js';
import { icon } from './icons.js';
import { showToast } from './toast.js';
import {
  appendKey, centsToExpr, evaluateExpression, EXPRESSION_MESSAGES, formatEUR, formatExpression,
} from '../domain/money.js';
import { dateLabel, isValidDate, monthKey, todayLocal } from '../domain/dates.js';
import {
  activeCategories, categoryOf, subcategoriesOf, subcategoryOf, userName,
} from '../store.js';

export const QUOTA_MESSAGE = 'Spazio esaurito, impossibile salvare';

/** 1250 -> '12,50', 1200 -> '12' (the format parseAmount accepts back). */
export function amountToInput(cents) {
  if (!Number.isInteger(cents) || cents <= 0) return '';
  const rest = cents % 100;
  return rest ? `${Math.floor(cents / 100)},${String(rest).padStart(2, '0')}` : String(cents / 100);
}

/**
 * Runs a local write. A failed transaction is retried once; QuotaExceeded is not retried.
 * On failure shows the "Spazio esaurito" toast and resolves null.
 */
export async function guardedWrite(fn) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fn();
    } catch (err) {
      console.error('Scrittura locale non riuscita', err);
      if (err && err.name === 'QuotaExceededError') break;
    }
  }
  showToast(QUOTA_MESSAGE);
  return null;
}

/** Segmented control: options [{value, label}]. Returns {el, value()}. */
export function segmented(options, initial, onChange = () => {}) {
  let current = initial;
  const buttons = options.map((o) => h('button', {
    type: 'button',
    'aria-pressed': String(o.value === current),
    onClick: () => {
      current = o.value;
      for (const [i, b] of buttons.entries()) b.setAttribute('aria-pressed', String(options[i].value === current));
      onChange(current);
    },
  }, o.label));
  return { el: h('div', { class: 'segmented', role: 'group' }, buttons), value: () => current };
}

export function paymentOptions() {
  return [
    { value: 'p1', label: userName('p1') },
    { value: 'p2', label: userName('p2') },
    { value: 'carta', label: userName('carta') },
  ];
}

export function splitOptions() {
  return [
    { value: 'comune', label: 'Comune' },
    { value: 'p1', label: userName('p1') },
    { value: 'p2', label: userName('p2') },
  ];
}

/** Category circle: coloured when active (spend > 0 or selected), dimmed otherwise. */
export function categoryDot(cat, { lit = true, cls = 'cat-circle' } = {}) {
  const color = (cat && cat.colore) || '#9E9E9E';
  return h('span', { class: cls, style: lit ? { background: color, color: '#fff' } : null },
    icon(cat ? cat.icona : 'dots', lit ? '#fff' : '#6b7280'));
}

/** Horizontally scrolling category chips. Returns {el, value()}. */
export function categoryChips(categories, initial, onChange = () => {}) {
  let current = initial;
  const chips = categories.map((c) => h('button', {
    type: 'button',
    class: 'chip',
    'aria-pressed': String(c.id === current),
    onClick: () => {
      current = c.id;
      for (const [i, b] of chips.entries()) b.setAttribute('aria-pressed', String(categories[i].id === current));
      onChange(current);
    },
  }, categoryDot(c, { cls: 'dot' }), c.nome));
  const el = h('div', { class: 'chips' }, chips);
  requestAnimationFrame(() => {
    const sel = chips.find((b) => b.getAttribute('aria-pressed') === 'true');
    if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
  return { el, value: () => current };
}

/** Field wrapper with label and an inline error slot. */
export function field(label, control, errorEl) {
  return h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), control, errorEl);
}

export function errorSlots(names) {
  return Object.fromEntries(names.map((n) => [n, h('div', { class: 'field-error' })]));
}

export function showError(slots, error) {
  for (const el of Object.values(slots)) el.textContent = '';
  if (!error) return;
  const slot = slots[error.field] || slots._general;
  if (slot) slot.textContent = error.message;
}

/** Tombstones the expense, then offers "Annulla" for 5 s. */
export async function deleteWithUndo(app, id) {
  const res = await guardedWrite(() => app.repo.deleteExpense(id));
  if (!res || !res.ok) return false;
  await app.changed();
  showToast('Spesa eliminata', {
    duration: 5000,
    action: {
      label: 'Annulla',
      onClick: async () => {
        const back = await guardedWrite(() => app.repo.undoDelete(id));
        if (back && back.ok) await app.changed();
      },
    },
  });
  return true;
}


const PAYERS = ['p1', 'p2', 'carta'];
const UNKNOWN_COLOR = '#9E9E9E';
const OPERATOR_RE = /[+\-*/]/;

const fallbackCategory = (id) => categoryOf(id) || { id, nome: id, icona: 'dots', colore: UNKNOWN_COLOR };

/** Picker sheet: one button per option, the current one aria-pressed. Returns the sheet. */
function pickerSheet(title, options, current, onPick) {
  return openSheet(title, (close) => h('div', { class: 'picker-list' }, options.map((o) => h('button', {
    type: 'button',
    class: 'picker-option',
    'aria-pressed': String(o.value === current),
    onClick: () => {
      close();
      onPick(o.value);
    },
  }, o.label))));
}

// Keypad cells in grid order (5 columns); 'ok' spans rows 3-4 of column 5.
const KEYS = [
  { key: '/', label: '÷', cls: 'op' }, { key: '7' }, { key: '8' }, { key: '9' },
  { key: 'back', icon: 'backspace', aria: 'Cancella', cls: 'fn' },
  { key: '*', label: '×', cls: 'op' }, { key: '4' }, { key: '5' }, { key: '6' },
  { key: 'date', icon: 'calendar', aria: 'Data', cls: 'fn' },
  { key: '-', label: '−', cls: 'op' }, { key: '1' }, { key: '2' }, { key: '3' },
  { key: 'ok', icon: 'check', aria: 'Salva', cls: 'ok' },
  { key: '+', label: '+', cls: 'op' }, { key: '.', label: '.', aria: 'Decimali' }, { key: '0' },
  { key: 'eur', label: '€', aria: 'Calcola', cls: 'fn' },
];

/**
 * Opens the calculator entry screen: add (no row) or edit. categoria preselects a
 * category for a new expense. Returns {close, el}.
 */
export function openExpenseForm(app, { row = null, categoria = null } = {}) {
  const { state } = app.store;
  const today = todayLocal();
  const editing = Boolean(row);
  const year = editing ? row.data.slice(0, 4) : null;

  let expr = editing ? centsToExpr(row.importo) : '';
  let payer = editing ? row.metodo_pagamento
    : (PAYERS.includes(state.lastPayer) ? state.lastPayer : (state.currentUserId || 'p1'));
  let split = editing ? row.ripartizione : 'comune';
  let cat = editing ? row.categoria : (categoria || null);
  let sub = editing ? (row.sottocategoria || '') : '';
  let date = editing ? row.data : (monthKey(today) === state.month ? today : `${state.month}-01`);
  let busy = false;
  let picker = null;

  // --- Elements --------------------------------------------------------------
  // Payer tile: one segment per name (person 1 | person 2 | card), one tap each.
  const payerTile = h('div', { class: 'entry-tile payer' });
  // Category tile: left = category (tap to change), right = its subcategories, one tap each.
  const catTile = h('div', { class: 'entry-tile category' });
  const tiles = h('div', { class: 'entry-tiles' }, payerTile, catTile);
  const splitChip = h('button', { type: 'button', class: 'entry-chip', onClick: () => openSplitPicker() });
  const exprEl = h('div', { class: 'entry-amount-value', 'aria-live': 'polite' });
  const previewEl = h('div', { class: 'entry-amount-preview' });
  const errorEl = h('div', { class: 'entry-error', role: 'alert' });
  const nota = h('input', {
    type: 'text', class: 'entry-note', maxlength: '200', placeholder: 'Note...', 'aria-label': 'Note',
    value: editing ? row.nota || '' : '',
  });
  const dateInput = h('input', {
    type: 'date',
    class: 'entry-date-input',
    tabindex: '-1',
    'aria-hidden': 'true',
    value: date,
    min: year ? `${year}-01-01` : null,
    max: year ? `${year}-12-31` : null,
    onChange: () => {
      const v = dateInput.value;
      if (!v || !isValidDate(v) || (year && v.slice(0, 4) !== year)) {
        dateInput.value = date;
        return;
      }
      date = v;
      refresh();
    },
  });
  const dateBtn = h('button', { type: 'button', class: 'entry-date', onClick: () => openDatePicker() });

  const setError = (message) => { errorEl.textContent = message || ''; };

  function refreshCategory() {
    const c = cat ? fallbackCategory(cat) : null;
    const main = h('button', { type: 'button', class: 'entry-cat-main', onClick: () => openCategoryPicker() },
      h('span', { class: 'entry-tile-caption' }, 'Alla categoria'),
      icon(c ? c.icona : 'dots', '#fff'),
      h('span', { class: 'entry-tile-value' }, c ? c.nome : 'Scegli'));
    // Active subcategories, plus the stored one when it was deactivated since.
    const subs = subcategoriesOf(cat).map((s) => ({ id: s.id, nome: s.nome }));
    if (sub && !subs.some((s) => s.id === sub)) {
      const s = subcategoryOf(sub);
      subs.push({ id: sub, nome: s ? s.nome : sub });
    }
    const kids = [main];
    if (subs.length > 0) {
      kids.push(h('div', { class: 'entry-subs', role: 'group', 'aria-label': 'Sottocategoria' }, subs.map((s) => h('button', {
        type: 'button',
        class: 'entry-sub',
        'aria-pressed': String(s.id === sub),
        onClick: () => {
          sub = s.id === sub ? '' : s.id;
          refresh();
        },
      }, s.nome))));
    }
    catTile.replaceChildren(...kids);
    catTile.style.background = c ? (c.colore || UNKNOWN_COLOR) : '';
    catTile.classList.toggle('empty', !c);
    tiles.classList.toggle('has-subs', subs.length > 0);
  }

  function refreshPayer() {
    payerTile.replaceChildren(
      h('span', { class: 'entry-tile-caption' }, icon('wallet', '#fff'), 'Pagato da'),
      h('div', { class: 'entry-payers', role: 'group', 'aria-label': 'Pagato da' }, paymentOptions().map((o) => h('button', {
        type: 'button',
        class: 'entry-payer',
        'aria-pressed': String(o.value === payer),
        onClick: () => {
          payer = o.value;
          refresh();
        },
      }, o.label))));
  }

  function refresh() {
    refreshPayer();
    refreshCategory();
    splitChip.textContent = `Di chi è: ${split === 'comune' ? 'Comune' : userName(split)}`;
    exprEl.textContent = formatExpression(expr);
    const ev = OPERATOR_RE.test(expr) ? evaluateExpression(expr) : null;
    previewEl.textContent = ev && ev.ok ? `= ${formatEUR(ev.cents)}` : '';
    dateBtn.textContent = dateLabel(date, today);
  }

  // --- Pickers ---------------------------------------------------------------
  function openSplitPicker() {
    picker = pickerSheet('Di chi è', splitOptions(), split, (v) => { split = v; refresh(); });
  }

  function openCategoryPicker() {
    let cats = activeCategories(state);
    const keep = editing ? row.categoria : cat;
    // Editing a row of a deactivated/unknown category keeps it selectable.
    if (keep && !cats.some((c) => c.id === keep)) cats = [...cats, fallbackCategory(keep)];
    picker = openSheet('Categoria', (close) => h('div', { class: 'entry-cat-grid' }, cats.map((c) => h('button', {
      type: 'button',
      class: 'entry-cat',
      'aria-pressed': String(c.id === cat),
      onClick: () => {
        close();
        if (c.id !== cat) sub = '';
        cat = c.id;
        setError('');
        refresh();
      },
    }, categoryDot(c), h('span', { class: 'entry-cat-name' }, c.nome)))));
  }

  function openDatePicker() {
    try {
      dateInput.showPicker();
    } catch {
      dateInput.focus();
      dateInput.click();
    }
  }

  // --- Keypad and save -------------------------------------------------------
  async function save() {
    if (busy) return;
    const ev = evaluateExpression(expr);
    if (!ev.ok) {
      setError(EXPRESSION_MESSAGES[ev.code]);
      return;
    }
    if (!cat) {
      openCategoryPicker();
      return;
    }
    busy = true;
    const input = {
      id: editing ? row.id : undefined,
      data: date,
      importo: ev.cents,
      categoria: cat,
      sottocategoria: sub,
      metodo_pagamento: payer,
      ripartizione: split,
      nota: nota.value.trim(),
    };
    const res = await guardedWrite(() => app.repo.saveExpense(input, state.currentUserId || 'p1'));
    if (!res || !res.ok) {
      busy = false;
      if (res) setError(res.error.message);
      return;
    }
    // busy stays true after a successful save: the screen is closing and a second tap must not save again.
    try {
      await app.db.setMeta('lastPayer', payer);
    } catch (err) {
      console.error('lastPayer non salvato', err);
    }
    app.store.set({ lastPayer: payer });
    screen.close();
    await app.changed();
  }

  function press(key) {
    if (key === 'ok') {
      save();
      return;
    }
    if (key === 'date') {
      openDatePicker();
      return;
    }
    setError('');
    if (key === 'eur') {
      const ev = evaluateExpression(expr);
      if (ev.ok) expr = centsToExpr(ev.cents);
      else setError(EXPRESSION_MESSAGES[ev.code]);
    } else {
      expr = appendKey(expr, key);
    }
    refresh();
  }

  const keypad = h('div', { class: 'entry-keypad' }, KEYS.map((k) => h('button', {
    type: 'button',
    class: ['key', k.cls],
    'aria-label': k.aria || null,
    onClick: () => press(k.key),
  }, k.icon ? icon(k.icon, k.cls === 'ok' ? '#fff' : 'currentColor') : (k.label || k.key))));

  const screen = openScreen((close) => h('div', { class: 'entry' },
    h('div', { class: 'entry-top' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Chiudi', onClick: close }, '✕'),
      h('h2', { class: 'entry-title' }, editing ? 'Modifica spesa' : 'Nuova spesa'),
      editing
        ? h('button', {
          type: 'button',
          class: 'icon-btn',
          'aria-label': 'Elimina',
          onClick: async () => {
            close();
            await deleteWithUndo(app, row.id);
          },
        }, icon('trash'))
        : h('span', { class: 'icon-btn' })),
    tiles,
    h('div', { class: 'entry-chips' }, splitChip),
    h('div', { class: 'entry-amount' }, h('div', { class: 'entry-amount-caption' }, 'Spesa'), exprEl, previewEl, errorEl),
    nota,
    keypad,
    h('div', { class: 'entry-bottom' }, dateBtn, dateInput)), {
    label: editing ? 'Modifica spesa' : 'Nuova spesa',
    onClose: () => { if (picker) picker.close(); },
  });
  refresh();
  return screen;
}