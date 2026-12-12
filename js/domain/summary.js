// Riepilogo: totals by month, quarter or year, stacked by category. Pure: no DOM, no I/O.
// The local movimenti store already holds every synced year sheet, so one pass over
// repo.allExpenses() covers the one-spreadsheet-per-year layout.

export const PERIODS = ['mese', 'trimestre', 'anno'];
export const MONTH_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
export const FALLBACK_ALTRO = { id: '__altro', nome: 'Altro', colore: '#9E9E9E' };

const DATE_RE = /^(\d{4})-(\d{2})/;

const ordOf = (c) => {
  const n = Number(c.ordine);
  return c.ordine === '' || c.ordine === null || c.ordine === undefined || !Number.isFinite(n) ? Infinity : n;
};

/**
 * Category order like the home grid (ordine, blank last), and a resolver: a known id
 * (active or not) keeps its own name and colour, an unknown id goes to "altro" when it
 * exists, else to a synthetic "Altro" placed last.
 */
function categoryIndex(categories) {
  const sorted = (categories || []).map((c, i) => ({ c, i }))
    .sort((a, b) => (ordOf(a.c) - ordOf(b.c)) || (a.i - b.i))
    .map(({ c }) => c);
  const byId = new Map();
  sorted.forEach((c, idx) => byId.set(c.id, {
    categoria: c.id, nome: c.nome || c.id, colore: c.colore || FALLBACK_ALTRO.colore, idx,
  }));
  const fallback = byId.get('altro') || {
    categoria: FALLBACK_ALTRO.id, nome: FALLBACK_ALTRO.nome, colore: FALLBACK_ALTRO.colore, idx: sorted.length,
  };
  return (id) => byId.get(id) || fallback;
}

function bucketsFor(period, year, yearsWithData, currentYear, maxYears) {
  if (period === 'mese') {
    return MONTH_SHORT.map((label, i) => ({ key: `${year}-${String(i + 1).padStart(2, '0')}`, label }));
  }
  if (period === 'trimestre') {
    return [1, 2, 3, 4].map((q) => ({ key: `${year}-T${q}`, label: `T${q}` }));
  }
  const known = [...yearsWithData];
  const first = known.length ? Math.min(...known) : currentYear;
  const last = Math.max(currentYear, ...known);
  const from = Math.max(first, last - maxYears + 1);
  const out = [];
  for (let y = from; y <= last; y += 1) out.push({ key: String(y), label: String(y) });
  return out;
}

const keyOf = (period, y, m) => {
  if (period === 'mese') return `${y}-${String(m).padStart(2, '0')}`;
  if (period === 'trimestre') return `${y}-T${Math.ceil(m / 3)}`;
  return String(y);
};

/**
 * buildSummary(expenses, categories, {period, year, currentYear, maxYears = 8})
 * -> {bars:[{key, label, total, segments:[{categoria, nome, colore, amount}]}], legend, total, maxTotal}
 * Amounts in cents. Deleted rows are skipped; segments and legend only for amounts > 0.
 */
export function buildSummary(expenses, categories, { period = 'mese', year, currentYear, maxYears = 8 } = {}) {
  const resolve = categoryIndex(categories);
  const now = Number(currentYear) || new Date().getFullYear();
  const sel = Number(year) || now;
  // key -> Map(categoria -> {info, amount}); one pass over the expenses (NFR7).
  const acc = new Map();
  const yearsWithData = new Set();
  for (const r of expenses || []) {
    if (!r || r.eliminato) continue;
    const m = DATE_RE.exec(String(r.data || ''));
    if (!m) continue;
    const amount = Number(r.importo) || 0;
    if (amount <= 0) continue;
    const y = Number(m[1]);
    if (period !== 'anno' && y !== sel) continue;
    yearsWithData.add(y);
    const key = keyOf(period, y, Number(m[2]));
    let cats = acc.get(key);
    if (!cats) acc.set(key, (cats = new Map()));
    const info = resolve(r.categoria);
    const slot = cats.get(info.categoria);
    if (slot) slot.amount += amount;
    else cats.set(info.categoria, { info, amount });
  }

  const legendMap = new Map();
  const bars = bucketsFor(period, sel, yearsWithData, now, maxYears).map(({ key, label }) => {
    const cats = acc.get(key);
    const segments = cats ? [...cats.values()].sort((a, b) => a.info.idx - b.info.idx).map(({ info, amount }) => {
      const l = legendMap.get(info.categoria);
      if (l) l.amount += amount;
      else legendMap.set(info.categoria, { info, amount });
      return { categoria: info.categoria, nome: info.nome, colore: info.colore, amount };
    }) : [];
    return { key, label, total: segments.reduce((n, sgm) => n + sgm.amount, 0), segments };
  });
  const legend = [...legendMap.values()].sort((a, b) => a.info.idx - b.info.idx)
    .map(({ info, amount }) => ({ categoria: info.categoria, nome: info.nome, colore: info.colore, amount }));
  const total = bars.reduce((n, b) => n + b.total, 0);
  const maxTotal = Math.max(1, ...bars.map((b) => b.total));
  return { bars, legend, total, maxTotal };
}

/** Years (numbers) that have at least one live expense. */
export function expenseYears(expenses) {
  const out = new Set();
  for (const r of expenses || []) {
    if (!r || r.eliminato) continue;
    const m = DATE_RE.exec(String(r.data || ''));
    if (m) out.add(Number(m[1]));
  }
  return out;
}

/**
 * Notes for the shown years whose local copy may be partial:
 * inaccessible sheet, configured year never pulled, or expenses with no sheet at all.
 * No notes in "solo locale" (syncConfigured false): local data is complete by definition.
 */
export function yearCoverage({ years = [], anni = [], cursors = {}, syncConfigured = false, expenseYears: withData = [] } = {}) {
  if (!syncConfigured) return [];
  const byYear = new Map((anni || []).map((a) => [Number(a.anno), a]));
  const has = new Set([...withData].map(Number));
  const c = cursors || {};
  const notes = [];
  for (const anno of [...new Set(years.map(Number))].sort((a, b) => a - b)) {
    const a = byYear.get(anno);
    if (a && a.error) {
      notes.push({ anno, kind: 'inaccessible', message: `${anno}: foglio non accessibile, totali forse incompleti` });
    } else if (a && c[`mov:${anno}`] === undefined) {
      notes.push({ anno, kind: 'not-downloaded', message: `${anno}: dati non ancora scaricati` });
    } else if (!a && has.has(anno)) {
      notes.push({ anno, kind: 'local-only', message: `${anno}: spese solo su questo telefono (nessun foglio collegato)` });
    }
  }
  return notes;
}
