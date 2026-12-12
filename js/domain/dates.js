// Local calendar dates as 'YYYY-MM-DD' strings and months as 'YYYY-MM'.

const MONTHS = [
  'GENNAIO', 'FEBBRAIO', 'MARZO', 'APRILE', 'MAGGIO', 'GIUGNO',
  'LUGLIO', 'AGOSTO', 'SETTEMBRE', 'OTTOBRE', 'NOVEMBRE', 'DICEMBRE',
];

const pad = (n, w = 2) => String(n).padStart(w, '0');

// Date (local time) or 'YYYY-MM-DD' -> 'YYYY-MM'
export function monthKey(d) {
  if (typeof d === 'string') return d.slice(0, 7);
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}`;
}

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${pad(Math.floor(idx / 12), 4)}-${pad((idx % 12) + 1)}`;
}

// '2026-12' -> 'DICEMBRE 2026'
export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

// m is 1-based
export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function todayLocal(now = new Date()) {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const SHORT_MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const RELATIVE = { '-1': 'Ieri', 0: 'Oggi', 1: 'Domani' };

// '2026-12-12' with today '2026-12-12' -> 'Oggi, 12 dic 2026'; also 'Ieri, …', 'Domani, …', else '10 dic 2026'.
export function dateLabel(date, today = todayLocal()) {
  const [y, m, d] = date.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const base = `${d} ${SHORT_MONTHS[m - 1]} ${y}`;
  const diff = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
  return RELATIVE[diff] ? `${RELATIVE[diff]}, ${base}` : base;
}

// Real calendar date with year 2000-2100.
export function isValidDate(s) {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12) return false;
  return d >= 1 && d <= daysInMonth(y, mo);
}
