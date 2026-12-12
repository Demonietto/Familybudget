// Amounts are integer cents in client logic. This is the only module that converts
// from user strings or sheet numbers.
import { MAX_AMOUNT_EUR } from '../config.js';

const MAX_CENTS = MAX_AMOUNT_EUR * 100;
const AMOUNT_RE = /^(\d+)(?:[.,](\d{1,2}))?$/;

// '12' | '12,5' | '12.50' | '12,50' -> cents; anything else (thousands separators,
// >2 decimals, <= 0, > 1,000,000 EUR, non-numeric) -> null.
export function parseAmount(str) {
  if (typeof str !== 'string' && typeof str !== 'number') return null;
  const m = AMOUNT_RE.exec(String(str).trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_CENTS) return null;
  return cents;
}

// 123450 -> '€ 1.234,50'
export function formatEUR(cents) {
  const n = Math.round(Number(cents) || 0);
  const abs = Math.abs(n);
  const euros = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = String(abs % 100).padStart(2, '0');
  return `${n < 0 ? '-' : ''}€ ${euros},${dec}`;
}

// 123450 -> '€ 1.235' (half up to whole euros; Riepilogo bar labels)
export function formatEURWhole(cents) {
  const n = Math.round(Number(cents) || 0);
  const euros = Math.floor((Math.abs(n) + 50) / 100);
  return `${n < 0 && euros > 0 ? '-' : ''}€ ${String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

// --- Keypad expressions -------------------------------------------------------
// Internal form: ASCII over 0-9 . + - * / (no leading operator, at most 2 decimals per number).

export const EXPRESSION_MAX = 32;
const OPS = '+-*/';
const NUMBER_RE = /^\d+(?:\.\d{1,2})?$/;

export const EXPRESSION_MESSAGES = {
  EMPTY: 'Inserisci un importo',
  SYNTAX: 'Espressione non valida',
  DIV_ZERO: 'Divisione per zero',
  RANGE: 'Importo non valido (maggiore di 0, massimo 1.000.000 €)',
};

const isOp = (c) => c !== '' && OPS.includes(c);

/** New expression after a key: a digit, '.', '+', '-', '*', '/' or 'back'. Invalid keys are ignored. */
export function appendKey(expr, key) {
  const e = typeof expr === 'string' ? expr : '';
  if (key === 'back') return e.slice(0, -1);
  const last = e.slice(-1);
  const current = e.split(/[+\-*/]/).pop();
  let next = e;
  if (isOp(key) && key.length === 1) {
    if (e === '') return e;
    next = isOp(last) ? e.slice(0, -1) + key : e.replace(/\.$/, '') + key;
  } else if (key === '.') {
    if (current.includes('.')) return e;
    next = e + (current === '' ? '0.' : '.');
  } else if (/^\d$/.test(key)) {
    if (/\.\d\d$/.test(current)) return e;
    next = current === '0' ? e.slice(0, -1) + key : e + key;
  } else {
    return e;
  }
  return next.length > EXPRESSION_MAX ? e : next;
}

const toCents = (num) => {
  const [int, dec = ''] = num.split('.');
  return BigInt(int) * 100n + BigInt(dec.padEnd(2, '0'));
};

// a / b rounded half away from zero (b != 0).
function roundDiv(a, b) {
  const neg = (a < 0n) !== (b < 0n);
  const x = a < 0n ? -a : a;
  const y = b < 0n ? -b : b;
  const q = (2n * x + y) / (2n * y);
  return neg ? -q : q;
}

/** Evaluates with × ÷ before + −, in exact cents. {ok:true, cents} or {ok:false, code}. */
export function evaluateExpression(expr) {
  const e = (typeof expr === 'string' ? expr.trim() : '').replace(/[+\-*/]$/, '').replace(/\.$/, '');
  if (e === '') return { ok: false, code: 'EMPTY' };
  const parts = e.split(/([+\-*/])/);
  for (let i = 0; i < parts.length; i += 2) {
    if (!NUMBER_RE.test(parts[i])) return { ok: false, code: 'SYNTAX' };
  }
  let sum = 0n;
  let sign = 1n;
  let term = toCents(parts[0]);
  for (let i = 1; i < parts.length; i += 2) {
    const op = parts[i];
    const n = toCents(parts[i + 1]);
    if (op === '*') term = roundDiv(term * n, 100n);
    else if (op === '/') {
      if (n === 0n) return { ok: false, code: 'DIV_ZERO' };
      term = roundDiv(term * 100n, n);
    } else {
      sum += sign * term;
      sign = op === '+' ? 1n : -1n;
      term = n;
    }
  }
  sum += sign * term;
  if (sum < 1n || sum > BigInt(MAX_CENTS)) return { ok: false, code: 'RANGE' };
  return { ok: true, cents: Number(sum) };
}

const DISPLAY_OPS = { '+': '+', '-': '−', '*': '×', '/': '÷' };

/** '12.5+3' -> '€ 12,5 + 3'; '' -> '€ 0'. */
export function formatExpression(expr) {
  const e = typeof expr === 'string' ? expr : '';
  if (e === '') return '€ 0';
  const shown = e.replace(/[+\-*/]/g, (op) => ` ${DISPLAY_OPS[op]} `).replace(/\./g, ',').trimEnd();
  return `€ ${shown}`;
}

/** 1250 -> '12.5', 1200 -> '12', 1205 -> '12.05' (edit prefill and the '€' key). */
export function centsToExpr(cents) {
  if (!Number.isInteger(cents) || cents <= 0) return '';
  const rest = cents % 100;
  if (!rest) return String(cents / 100);
  return `${Math.floor(cents / 100)}.${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}

export function centsToSheet(c) {
  return c / 100;
}

export function sheetToCents(x) {
  return Math.round(Number(x) * 100);
}
