// Local data access on top of db.js. Amounts are integer cents. Every write marks the
// row dirty (_dirty=1) with a fresh updated_at so SyncEngine pushes it.
import {
  DEFAULT_CATEGORIES, DEFAULT_USERS, DEFAULT_SUBCATEGORIES, DEFAULT_NAMES, SETTING_KEYS, CAT_ACTIVE_PREFIX, CAT_NEW_PREFIX,
} from './config.js';
import { todayLocal } from './domain/dates.js';
import { validateMovimento, validateRicorrenza, validateBudget, validateImpostazione, parseNewCategory } from './domain/validate.js';
import { generateMissing, occurrenceMonthKey } from './domain/recurring.js';
import { request } from './db.js';

const SYNCED_STORES = ['movimenti', 'ricorrenze', 'budget', 'impostazioni'];
const ALL_STORES = ['movimenti', 'ricorrenze', 'budget', 'categorie', 'utenti', 'anni', 'meta', 'sottocategorie', 'impostazioni'];
const NAME_IDS = ['p1', 'p2', 'carta'];
const ord = (c) => (typeof c.ordine === 'number' && Number.isFinite(c.ordine) ? c.ordine : Infinity);
const filled = (v) => typeof v === 'string' && v.trim() !== '';

export function createRepo(db, { clock = () => new Date(), uuid = () => globalThis.crypto.randomUUID() } = {}) {
  // updated_at must grow on every local write of a row, even within the same millisecond,
  // so SyncEngine can tell a re-edit from the version it pushed.
  const stamp = (prev) => {
    let ts = clock().toISOString();
    if (prev && prev.updated_at && ts <= prev.updated_at) {
      ts = new Date(Date.parse(prev.updated_at) + 1).toISOString();
    }
    return ts;
  };
  const today = () => todayLocal(clock());
  const dirty = (row, prev) => ({ ...row, updated_at: stamp(prev), _dirty: 1, _syncError: null });
  const live = (rows) => rows.filter((r) => !r.eliminato);

  async function save(store, row, validator) {
    const error = validator(row);
    if (error) return { ok: false, error };
    await db.put(store, row);
    return { ok: true, row };
  }

  async function tombstone(store, key, eliminato) {
    const prev = await db.get(store, key);
    if (!prev) return { ok: false, error: { field: 'id', code: 'NOT_FOUND', message: 'Elemento non trovato' } };
    const row = dirty({ ...prev, eliminato }, prev);
    await db.put(store, row);
    return { ok: true, row };
  }

  /** Display names {p1, p2, carta}: live setting, else Utenti nome (p1/p2), else the defaults. */
  async function names() {
    const [settings, users] = await Promise.all([db.getAll('impostazioni'), db.getAll('utenti')]);
    const byKey = new Map(settings.filter((r) => !r.eliminato).map((r) => [r.chiave, r.valore]));
    const userNome = new Map(users.map((u) => [u.id, u.nome]));
    const out = {};
    for (const id of NAME_IDS) {
      const setting = byKey.get(SETTING_KEYS[id]);
      const nome = userNome.get(id);
      if (filled(setting)) out[id] = setting.trim();
      else if (id !== 'carta' && filled(nome)) out[id] = nome.trim();
      else out[id] = DEFAULT_NAMES[id];
    }
    return out;
  }

  /**
   * Effective categories: the Categorie sheet copy, plus the ones added from the app
   * (settings cat_nuova_<id>), with the on/off switches (cat_attiva_<id>) applied on top.
   */
  async function categories() {
    const [base, settings] = await Promise.all([db.getAll('categorie'), db.getAll('impostazioni')]);
    const onOff = new Map();
    const added = [];
    for (const r of settings) {
      if (r.eliminato || typeof r.chiave !== 'string') continue;
      if (r.chiave.startsWith(CAT_ACTIVE_PREFIX)) onOff.set(r.chiave.slice(CAT_ACTIVE_PREFIX.length), r.valore === 'si');
      else if (r.chiave.startsWith(CAT_NEW_PREFIX)) added.push(r);
    }
    const out = base.map((c) => ({ ...c }));
    const known = new Set(out.map((c) => c.id));
    let next = out.reduce((m, c) => (typeof c.ordine === 'number' && Number.isFinite(c.ordine) ? Math.max(m, c.ordine) : m), 0);
    added.sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)) || a.chiave.localeCompare(b.chiave));
    for (const r of added) {
      const id = r.chiave.slice(CAT_NEW_PREFIX.length);
      const parsed = parseNewCategory(r.valore);
      if (!parsed || known.has(id)) continue;
      known.add(id);
      next += 1;
      out.push({ id, ...parsed, ordine: next, attiva: true });
    }
    for (const c of out) if (onOff.has(c.id)) c.attiva = onOff.get(c.id);
    return out.sort((a, b) => (ord(a) - ord(b)) || 0);
  }

  return {
    async saveExpense(input, currentUserId) {
      const prev = input.id ? await db.get('movimenti', input.id) : undefined;
      const base = prev || {
        id: input.id || uuid(), sottocategoria: '', nota: '', utente: currentUserId, ricorrenza_id: '', eliminato: false, modificato_da: '',
      };
      const row = dirty({ ...base, ...input, id: base.id }, prev);
      row.sottocategoria = row.sottocategoria ?? '';
      row.nota = row.nota ?? '';
      row.ricorrenza_id = row.ricorrenza_id ?? '';
      row._mese = typeof row.data === 'string' ? row.data.slice(0, 7) : '';
      return save('movimenti', row, validateMovimento);
    },

    deleteExpense: (id) => tombstone('movimenti', id, true),
    undoDelete: (id) => tombstone('movimenti', id, false),

    async listMonth(month) {
      const rows = live(await db.byIndex('movimenti', 'mese', month));
      return rows.sort((a, b) => (b.data.localeCompare(a.data) || b.updated_at.localeCompare(a.updated_at)));
    },

    async allExpenses() {
      return live(await db.getAll('movimenti'));
    },

    async saveRule(input, currentUserId) {
      const prev = input.id ? await db.get('ricorrenze', input.id) : undefined;
      const base = prev || {
        id: input.id || uuid(), utente: currentUserId, data_fine: '', attiva: true, eliminato: false, modificato_da: '',
      };
      const row = dirty({ ...base, ...input, id: base.id }, prev);
      row.data_fine = row.data_fine ?? '';
      if (prev && prev.attiva === false && row.attiva === true && row.data_inizio < today()) row.data_inizio = today();
      return save('ricorrenze', row, validateRicorrenza);
    },

    deleteRule: (id) => tombstone('ricorrenze', id, true),

    /** Resuming a paused rule restarts it from today, so the paused period is not backfilled. */
    async setRuleActive(id, active, todayStr = today()) {
      const prev = await db.get('ricorrenze', id);
      if (!prev) return { ok: false, error: { field: 'id', code: 'NOT_FOUND', message: 'Elemento non trovato' } };
      const row = dirty({ ...prev, attiva: active }, prev);
      if (active && prev.attiva === false && row.data_inizio < todayStr) row.data_inizio = todayStr;
      return save('ricorrenze', row, validateRicorrenza);
    },

    async listRules() {
      return live(await db.getAll('ricorrenze'));
    },

    async saveBudget(categoria, cents) {
      const prev = await db.get('budget', categoria);
      const row = dirty({ modificato_da: '', ...prev, categoria, importo_mensile: cents, eliminato: false }, prev);
      return save('budget', row, validateBudget);
    },

    /** Tombstone keeps the last amount: the server requires importo_mensile > 0. */
    removeBudget: (categoria) => tombstone('budget', categoria, true),

    async listBudgets() {
      return live(await db.getAll('budget'));
    },

    categories,

    /** Switches a category on or off (synced as setting cat_attiva_<id>). At least one stays active. */
    async setCategoryActive(id, active) {
      const cats = await categories();
      const cat = cats.find((c) => c.id === id);
      if (!cat) return { ok: false, error: { field: 'id', code: 'NOT_FOUND', message: 'Categoria non trovata' } };
      if (!active && cats.filter((c) => c.attiva !== false && c.id !== id).length === 0) {
        return { ok: false, error: { field: 'id', code: 'LAST_CATEGORY', message: 'Deve restare almeno una categoria attiva' } };
      }
      const chiave = CAT_ACTIVE_PREFIX + id;
      const prev = await db.get('impostazioni', chiave);
      const row = dirty({ modificato_da: '', ...prev, chiave, valore: active ? 'si' : 'no', eliminato: false }, prev);
      return save('impostazioni', row, validateImpostazione);
    },

    /** Adds a category {nome, icona, colore} (synced as setting cat_nuova_<id>). Returns {ok, id} or {ok:false, error}. */
    async addCategory(input) {
      const nome = input && typeof input.nome === 'string' ? input.nome.trim() : (input && input.nome);
      if (nome === '') return { ok: false, error: { field: 'nome', code: 'INVALID_TEXT', message: 'Inserisci il nome della categoria' } };
      const valore = `${nome}|${input && input.icona}|${input && input.colore}`;
      const probe = { chiave: `${CAT_NEW_PREFIX}x`, valore, updated_at: stamp(), eliminato: false };
      const bad = validateImpostazione(probe);
      if (bad) return { ok: false, error: { ...bad, field: 'nome' } };
      const cats = await categories();
      if (cats.some((c) => String(c.nome).trim().toLowerCase() === nome.toLowerCase())) {
        return { ok: false, error: { field: 'nome', code: 'DUPLICATE', message: 'Esiste già una categoria con questo nome' } };
      }
      const slug = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'cat';
      const taken = new Set(cats.map((c) => c.id));
      let id = '';
      for (let i = 0; i < 20 && (!id || taken.has(id)); i += 1) {
        id = `${slug}-${uuid().replace(/-/g, '').slice(0, 4 + Math.floor(i / 5))}`;
      }
      if (taken.has(id)) return { ok: false, error: { field: 'nome', code: 'DUPLICATE', message: 'Riprova' } };
      const row = dirty({ modificato_da: '', chiave: CAT_NEW_PREFIX + id, valore, eliminato: false }, undefined);
      const res = await save('impostazioni', row, validateImpostazione);
      return res.ok ? { ok: true, id, row } : res;
    },

    /** All subcategories (also inactive), by categoria, then ordine (blank last), then nome. */
    async subcategories() {
      return (await db.getAll('sottocategorie')).sort((a, b) => String(a.categoria).localeCompare(String(b.categoria))
        || (ord(a) - ord(b)) || String(a.nome).localeCompare(String(b.nome)));
    },

    names,

    /**
     * Validates all three names first (nothing is written if one fails), then writes in one
     * transaction only the keys whose value differs from names(). Returns {ok, changed} or {ok:false, error}.
     */
    async saveNames(input) {
      const [current, prevRows] = await Promise.all([names(), db.getAll('impostazioni')]);
      const prevOf = new Map(prevRows.map((r) => [r.chiave, r]));
      const rows = [];
      for (const id of NAME_IDS) {
        const chiave = SETTING_KEYS[id];
        const raw = input ? input[id] : undefined;
        const valore = typeof raw === 'string' ? raw.trim() : raw;
        const prev = prevOf.get(chiave);
        const row = dirty({ modificato_da: '', ...prev, chiave, valore, eliminato: false }, prev);
        const error = validateImpostazione(row);
        if (error) return { ok: false, error: { ...error, field: chiave } };
        if (valore !== current[id]) rows.push(row);
      }
      if (rows.length) {
        await db.tx(['impostazioni'], 'readwrite', (s) => {
          for (const row of rows) s.impostazioni.put(row);
        });
      }
      return { ok: true, changed: rows.length };
    },

    async users() {
      return (await db.getAll('utenti')).sort((a, b) => a.id.localeCompare(b.id));
    },

    async years() {
      return (await db.getAll('anni')).sort((a, b) => a.anno - b.anno);
    },

    async pendingCount() {
      const counts = await Promise.all(SYNCED_STORES.map((s) => db.byIndex(s, 'dirty', 1)));
      return counts.reduce((n, rows) => n + rows.length, 0);
    },

    /** Inserts missing recurring occurrences; ids already present (live or tombstoned) are skipped. */
    generateRecurring(todayStr = today()) {
      return db.tx(['ricorrenze', 'movimenti'], 'readwrite', async (s) => {
        const [rules, movs] = await Promise.all([request(s.ricorrenze.getAll()), request(s.movimenti.getAll())]);
        const months = new Set(movs.filter((r) => r.ricorrenza_id).map((r) => occurrenceMonthKey(r.ricorrenza_id, String(r.data))));
        const rows = generateMissing(rules, new Set(movs.map((r) => r.id)), todayStr, months);
        for (const row of rows) s.movimenti.put(row);
        return rows.length;
      });
    },

    /** First run in "solo locale": default categories and users when empty, plus the chosen user. */
    async seedLocal(currentUserId) {
      if ((await db.getAll('categorie')).length === 0) await db.putMany('categorie', DEFAULT_CATEGORIES);
      if ((await db.getAll('utenti')).length === 0) await db.putMany('utenti', DEFAULT_USERS);
      if ((await db.getAll('sottocategorie')).length === 0) await db.putMany('sottocategorie', DEFAULT_SUBCATEGORIES);
      await db.setMeta('currentUserId', currentUserId);
      await db.setMeta('firstRunDone', true);
    },

    clearAll() {
      return db.tx(ALL_STORES, 'readwrite', (s) => {
        for (const n of ALL_STORES) s[n].clear();
      });
    },
  };
}
