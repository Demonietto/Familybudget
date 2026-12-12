// Budgets per category for month M (decision D1 = option C). Amounts in cents.
// Manual budget wins; otherwise an estimate (4-month average rounded up to whole euros)
// exists only when the category had spend in >= 3 of the 4 reference months.
import { addMonths } from './dates.js';

const mese = (e) => e._mese || String(e.data).slice(0, 7);

function colorFor(ratio) {
  if (ratio === null) return null;
  if (ratio < 0.8) return 'green';
  if (ratio <= 1) return 'amber';
  return 'red';
}

const ordOf = (s) => (typeof s.ordine === 'number' && Number.isFinite(s.ordine) ? s.ordine : Infinity);

/**
 * Per-subcategory totals of the live rows of `categoria` (amount > 0 only): known
 * subcategories by ordine, then unknown ids (labelled by id), then "Senza sottocategoria".
 */
export function subcategoryTotals(rows, categoria, subcategories) {
  const sums = new Map();
  for (const r of rows) {
    if (r.eliminato || r.categoria !== categoria) continue;
    const id = r.sottocategoria || '';
    sums.set(id, (sums.get(id) || 0) + r.importo);
  }
  const byId = new Map(subcategories.map((s) => [s.id, s]));
  const known = [];
  const unknown = [];
  let none = null;
  for (const [id, amount] of sums) {
    if (!(amount > 0)) continue;
    if (id === '') none = { id: '', nome: 'Senza sottocategoria', amount };
    else if (byId.has(id)) known.push({ id, nome: byId.get(id).nome, amount, ord: ordOf(byId.get(id)) });
    else unknown.push({ id, nome: id, amount });
  }
  known.sort((a, b) => (a.ord - b.ord) || a.nome.localeCompare(b.nome));
  unknown.sort((a, b) => a.id.localeCompare(b.id));
  const out = [...known.map(({ id, nome, amount }) => ({ id, nome, amount })), ...unknown];
  if (none) out.push(none);
  return out;
}

export function computeBudgets(expenses, budgets, categories, month) {
  const live = expenses.filter((e) => !e.eliminato);
  const known = new Set(categories.map((c) => c.id));
  const hasAltro = known.has('altro');
  const catOf = (id) => (known.has(id) || !hasAltro ? id : 'altro');

  const refMonths = [4, 3, 2, 1].map((k) => addMonths(month, -k));
  let firstMonth = null;
  for (const e of live) {
    const m = mese(e);
    if (firstMonth === null || m < firstMonth) firstMonth = m;
  }
  const available = firstMonth === null ? [] : refMonths.filter((m) => m >= firstMonth);
  const n = available.length;

  // spend[cat][month]
  const spend = new Map();
  for (const e of live) {
    const c = catOf(e.categoria);
    if (!spend.has(c)) spend.set(c, new Map());
    const byMonth = spend.get(c);
    const m = mese(e);
    byMonth.set(m, (byMonth.get(m) || 0) + e.importo);
  }

  const manualOf = new Map();
  for (const b of budgets) {
    if (!b.eliminato && b.importo_mensile > 0) manualOf.set(b.categoria, b.importo_mensile);
  }

  let totalSpent = 0;
  let totalBudget = 0;
  const rows = categories.map((c) => {
    const byMonth = spend.get(c.id) || new Map();
    const spent = byMonth.get(month) || 0;
    const avg = n ? Math.round(available.reduce((s, m) => s + (byMonth.get(m) || 0), 0) / n) : null;
    const monthsWithSpend = available.filter((m) => (byMonth.get(m) || 0) > 0).length;
    const manual = manualOf.get(c.id);
    let effective = null;
    if (manual) effective = { amount: manual, kind: 'manuale' };
    else if (monthsWithSpend >= 3) effective = { amount: Math.ceil(avg / 100) * 100, kind: 'stimato' };
    const ratio = effective ? spent / effective.amount : null;
    if (effective) {
      totalSpent += spent;
      totalBudget += effective.amount;
    }
    return { categoria: c.id, spent, avg, monthsWithSpend, effective, ratio, color: colorFor(ratio) };
  });

  return { rows, totalSpent, totalBudget };
}
