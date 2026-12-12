// Deterministic generation of recurring expense occurrences.
import { addMonths, daysInMonth } from './dates.js';

const pad = (n) => String(n).padStart(2, '0');

export function occurrenceId(ruleId, date) {
  return `r-${ruleId}-${date.replaceAll('-', '')}`;
}

// Dates 'YYYY-MM-DD' of the occurrences of `rule` up to `today` (inclusive).
export function occurrencesFor(rule, today) {
  const end = rule.data_fine && rule.data_fine < today ? rule.data_fine : today;
  const out = [];
  const step = rule.intervallo_mesi;
  if (!(step > 0)) return out;
  let month = rule.data_inizio.slice(0, 7);
  while (`${month}-01` <= end) {
    const [y, m] = month.split('-').map(Number);
    const date = `${month}-${pad(Math.min(rule.giorno, daysInMonth(y, m)))}`;
    if (date >= rule.data_inizio && date <= end) out.push(date);
    month = addMonths(month, step);
  }
  return out;
}

export function buildOccurrence(rule, date) {
  return {
    id: occurrenceId(rule.id, date),
    data: date,
    importo: rule.importo,
    categoria: rule.categoria,
    sottocategoria: '',
    nota: rule.descrizione,
    utente: rule.utente,
    metodo_pagamento: rule.metodo_pagamento,
    ripartizione: rule.ripartizione,
    ricorrenza_id: rule.id,
    updated_at: `${date}T00:00:00.000Z`,
    eliminato: false,
    modificato_da: '',
    _dirty: 1,
    _syncError: null,
    _mese: date.slice(0, 7),
  };
}

/** 'ruleId|YYYY-MM': a rule produces at most one occurrence per month, whatever its day was. */
export function occurrenceMonthKey(ruleId, date) {
  return `${ruleId}|${date.slice(0, 7)}`;
}

// New occurrence rows whose id is not in existingIds and whose month has no occurrence yet
// (existingMonths holds occurrenceMonthKey values; live or tombstoned rows count). The month
// check keeps an edited day (or start date) from creating a second expense in months already generated.
export function generateMissing(rules, existingIds, today, existingMonths = new Set()) {
  const seen = new Set(existingIds);
  const months = new Set(existingMonths);
  const out = [];
  for (const rule of rules) {
    if (rule.eliminato || rule.attiva === false) continue;
    for (const date of occurrencesFor(rule, today)) {
      const id = occurrenceId(rule.id, date);
      const monthKey = occurrenceMonthKey(rule.id, date);
      if (seen.has(id) || months.has(monthKey)) continue;
      seen.add(id);
      months.add(monthKey);
      out.push(buildOccurrence(rule, date));
    }
  }
  return out;
}
