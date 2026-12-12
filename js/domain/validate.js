// Client-side validation of LOCAL rows (amounts in integer cents). Mirrors the server
// rules in Code.gs for immediate feedback. Each function returns null or {field, code, message}.
import { MAX_AMOUNT_EUR, NOTE_MAX, DESC_MAX, CATEGORY_MAX, INTERVALS, SETTING_KEYS, NAME_MAX } from '../config.js';
import { isValidDate } from './dates.js';

const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const SUBCATEGORY_RE = /^[A-Za-z0-9-]{1,40}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const KEYS = Object.values(SETTING_KEYS);
// cat_attiva_<id> = si|no, cat_nuova_<id> = nome|icona|#RRGGBB (same rules in Code.gs).
const CAT_KEY_RE = /^cat_(attiva|nuova)_([A-Za-z0-9-]{1,40})$/;
const CAT_NEW_RE = /^([^|\u0000-\u001f\u007f]{1,30})\|([a-z0-9-]{1,20})\|(#[0-9A-Fa-f]{6})$/;
const NAME_START_RE = /^[\p{L}\p{N}]/u;

/** Parses a cat_nuova_ value into {nome, icona, colore}, or null when it is not valid. */
export function parseNewCategory(valore) {
  const m = typeof valore === 'string' ? CAT_NEW_RE.exec(valore) : null;
  if (!m || m[1].trim() !== m[1] || !NAME_START_RE.test(m[1])) return null;
  return { nome: m[1], icona: m[2], colore: m[3] };
}
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const MAX_CENTS = MAX_AMOUNT_EUR * 100;

const err = (field, code, message) => ({ field, code, message });
const isOptStr = (v) => v === undefined || v === null || v === '';

function checkId(v, field = 'id') {
  return typeof v === 'string' && ID_RE.test(v) ? null : err(field, 'INVALID_ID', 'Identificativo non valido');
}
function checkDate(v, field) {
  return isValidDate(v) ? null : err(field, 'INVALID_DATE', 'Data non valida');
}
function checkAmount(v, field) {
  return Number.isInteger(v) && v >= 1 && v <= MAX_CENTS
    ? null
    : err(field, 'INVALID_AMOUNT', 'Importo non valido (maggiore di 0, massimo 1.000.000 €, al più 2 decimali)');
}
function checkCategory(v) {
  return typeof v === 'string' && v.length >= 1 && v.length <= CATEGORY_MAX
    ? null
    : err('categoria', 'INVALID_CATEGORY', 'Scegli una categoria');
}
function checkUser(v, field = 'utente') {
  return v === 'p1' || v === 'p2' ? null : err(field, 'INVALID_USER', 'Utente non valido');
}
function checkPayment(v) {
  return ['p1', 'p2', 'carta'].includes(v) ? null : err('metodo_pagamento', 'INVALID_PAYMENT', 'Indica chi ha pagato');
}
function checkSplit(v) {
  return ['comune', 'p1', 'p2'].includes(v) ? null : err('ripartizione', 'INVALID_SPLIT', 'Indica di chi è la spesa');
}
function checkTimestamp(v) {
  return typeof v === 'string' && TS_RE.test(v) ? null : err('updated_at', 'INVALID_TIMESTAMP', 'Data di modifica non valida');
}
function checkFlag(v, field) {
  return typeof v === 'boolean' ? null : err(field, 'INVALID_FLAG', 'Valore non valido');
}

const first = (...checks) => {
  for (const c of checks) {
    const r = c();
    if (r) return r;
  }
  return null;
};

export function validateMovimento(row) {
  return first(
    () => checkId(row.id),
    () => checkDate(row.data, 'data'),
    () => checkAmount(row.importo, 'importo'),
    () => checkCategory(row.categoria),
    () => (isOptStr(row.sottocategoria) || (typeof row.sottocategoria === 'string' && SUBCATEGORY_RE.test(row.sottocategoria))
      ? null
      : err('sottocategoria', 'INVALID_SUBCATEGORY', 'Sottocategoria non valida')),
    () => (isOptStr(row.nota) || (typeof row.nota === 'string' && row.nota.length <= NOTE_MAX)
      ? null
      : err('nota', 'INVALID_TEXT', `La nota può avere al massimo ${NOTE_MAX} caratteri`)),
    () => checkUser(row.utente),
    () => checkPayment(row.metodo_pagamento),
    () => checkSplit(row.ripartizione),
    () => (isOptStr(row.ricorrenza_id) ? null : checkId(row.ricorrenza_id, 'ricorrenza_id')),
    () => checkTimestamp(row.updated_at),
    () => checkFlag(row.eliminato, 'eliminato'),
  );
}

export function validateRicorrenza(row) {
  return first(
    () => checkId(row.id),
    () => (typeof row.descrizione === 'string' && row.descrizione.trim().length >= 1 && row.descrizione.length <= DESC_MAX
      ? null
      : err('descrizione', 'INVALID_TEXT', `Inserisci una descrizione (massimo ${DESC_MAX} caratteri)`)),
    () => checkAmount(row.importo, 'importo'),
    () => checkCategory(row.categoria),
    () => checkPayment(row.metodo_pagamento),
    () => checkSplit(row.ripartizione),
    () => checkUser(row.utente),
    () => (INTERVALS.includes(row.intervallo_mesi) ? null : err('intervallo_mesi', 'INVALID_INTERVAL', 'Frequenza non valida')),
    () => (Number.isInteger(row.giorno) && row.giorno >= 1 && row.giorno <= 31
      ? null
      : err('giorno', 'INVALID_DAY', 'Il giorno deve essere tra 1 e 31')),
    () => checkDate(row.data_inizio, 'data_inizio'),
    () => (isOptStr(row.data_fine)
      ? null
      : checkDate(row.data_fine, 'data_fine')
        || (row.data_fine >= row.data_inizio ? null : err('data_fine', 'INVALID_DATE', 'La data di fine deve essere successiva all\'inizio'))),
    () => checkFlag(row.attiva, 'attiva'),
    () => checkTimestamp(row.updated_at),
    () => checkFlag(row.eliminato, 'eliminato'),
  );
}

export function validateBudget(row) {
  return first(
    () => checkCategory(row.categoria),
    () => checkAmount(row.importo_mensile, 'importo_mensile'),
    () => checkTimestamp(row.updated_at),
    () => checkFlag(row.eliminato, 'eliminato'),
  );
}

/** Setting: display name (nome_p1 / nome_p2 / nome_carta) or category switch / new category. */
export function validateImpostazione(row) {
  const cat = typeof row.chiave === 'string' ? CAT_KEY_RE.exec(row.chiave) : null;
  return first(
    () => (KEYS.includes(row.chiave) || cat ? null : err('chiave', 'INVALID_KEY', 'Impostazione non valida')),
    () => {
      if (cat && cat[1] === 'attiva') {
        return row.valore === 'si' || row.valore === 'no' ? null : err('valore', 'INVALID_TEXT', 'Valore non valido');
      }
      if (cat) {
        return parseNewCategory(row.valore)
          ? null
          : err('valore', 'INVALID_TEXT', 'Categoria non valida: il nome ha da 1 a 30 caratteri, inizia con una lettera o un numero e non contiene il simbolo |');
      }
      return typeof row.valore === 'string' && row.valore.trim().length >= 1 && row.valore.trim().length <= NAME_MAX
        && !CONTROL_RE.test(row.valore)
        ? null
        : err('valore', 'INVALID_TEXT', `Il nome deve avere da 1 a ${NAME_MAX} caratteri`);
    },
    () => checkTimestamp(row.updated_at),
    () => checkFlag(row.eliminato, 'eliminato'),
  );
}

export function validateScriptUrl(url) {
  return typeof url === 'string'
    && url.startsWith('https://script.google.com/macros/s/')
    && url.endsWith('/exec')
    ? null
    : err('scriptUrl', 'INVALID_URL', 'L\'URL deve iniziare con https://script.google.com/macros/s/ e finire con /exec');
}
