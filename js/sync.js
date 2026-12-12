// SyncEngine: pushes dirty rows and pulls changes (by server_rev cursor) in one `sync`
// round trip. db, api, clock and scheduler are injected; nothing here touches the DOM.
// Local rows hold cents; the wire (and the sheet) holds euros: conversion only in toWire/fromWire.
import { APP_VERSION, MAX_PUSH_ROWS, SYNC_LOOP_MAX, SYNC_LOG_MAX, SERVER_SCHEMA } from './config.js';
import { FIELDS, isNewer } from './domain/merge.js';
import { centsToSheet, sheetToCents } from './domain/money.js';
import { todayLocal } from './domain/dates.js';
import { request } from './db.js';
import { createRepo } from './repo.js';
import { ApiError } from './api.js';

export const BACKOFF_MS = [30000, 60000, 120000, 240000, 480000, 900000];

// Also the push order.
const ENTITIES = ['movimenti', 'ricorrenze', 'budget', 'impostazioni'];
const KEY = { movimenti: 'id', ricorrenze: 'id', budget: 'categoria', impostazioni: 'chiave' };
// Amount field converted cents <-> euros; null = no amount.
const AMOUNT = { movimenti: 'importo', ricorrenze: 'importo', budget: 'importo_mensile', impostazioni: null };
const OPTIONAL = {
  movimenti: ['sottocategoria', 'nota', 'ricorrenza_id', 'modificato_da'],
  ricorrenze: ['data_fine', 'modificato_da'],
  budget: ['modificato_da'],
  impostazioni: ['modificato_da'],
};
const AUTH_CODES = new Set(['AUTH_REQUIRED', 'AUTH_REVOKED']);
const ALL_STORES = ['movimenti', 'ricorrenze', 'budget', 'categorie', 'utenti', 'anni', 'meta', 'sottocategorie', 'impostazioni'];

const blank = (v) => v === undefined || v === null;
const yearOf = (row) => Number(String(row.data).slice(0, 4));
const syncableYears = (anni) => new Set(anni.filter((a) => !a.error).map((a) => Number(a.anno)));

/** Local row (cents) -> wire row (euros, business fields only). */
export function toWire(store, row) {
  const out = {};
  for (const f of FIELDS[store]) out[f] = row[f];
  if (AMOUNT[store]) out[AMOUNT[store]] = centsToSheet(row[AMOUNT[store]]);
  for (const f of OPTIONAL[store]) if (f in out && blank(out[f])) out[f] = '';
  return out;
}

/** Wire/sheet row (euros) -> clean local row (cents). */
export function fromWire(store, row) {
  const out = { ...row, _dirty: 0, _syncError: null };
  if (AMOUNT[store]) out[AMOUNT[store]] = sheetToCents(row[AMOUNT[store]]);
  for (const f of OPTIONAL[store]) if (blank(out[f])) out[f] = '';
  if (store === 'movimenti') out._mese = String(out.data).slice(0, 7);
  return out;
}

function storeOfSource(src) {
  if (src === 'ricorrenze' || src === 'budget' || src === 'impostazioni') return src;
  return /^mov:\d{4}$/.test(src) ? 'movimenti' : null;
}

export class SyncEngine {
  constructor({
    db,
    api,
    clock = () => new Date(),
    scheduler = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) },
    onStatus = () => {},
  }) {
    this.db = db;
    this.api = api;
    this.clock = clock;
    this.scheduler = scheduler;
    this.onStatus = onStatus;
    this.repo = createRepo(db, { clock });
    this.nextRetryMs = null;
    this._backoffStep = 0;
    this._timer = null;
    this._inflight = null;
    this._pendingRerun = false;
    this._lastError = null;
    this._authLost = false;
  }

  /** Never throws. A call while a sync is in flight returns the same promise and queues one rerun. */
  run() {
    if (this._inflight) {
      this._pendingRerun = true;
      return this._inflight;
    }
    this._inflight = (async () => {
      let st;
      do {
        this._pendingRerun = false;
        st = await this._runOnce();
      } while (this._pendingRerun);
      return st;
    })().finally(() => { this._inflight = null; });
    return this._inflight;
  }

  resetBackoff() {
    this._backoffStep = 0;
    this.nextRetryMs = null;
    this._clearTimer();
  }

  async status() {
    const [scriptUrl, token, lastSync, serverSchema, anni, ...dirty] = await Promise.all([
      this.db.getMeta('scriptUrl'), this.db.getMeta('token'), this.db.getMeta('lastSync'), this.db.getMeta('serverSchema'),
      this.db.getAll('anni'), ...ENTITIES.map((s) => this.db.byIndex(s, 'dirty', 1)),
    ]);
    const pending = dirty.reduce((n, rows) => n + rows.length, 0);
    // Only a real answer from an old script (schema 1), not "unknown yet", shows the warning.
    const serverOutdated = serverSchema === 1;
    const base = { pending, lastSync: lastSync ?? null, lastError: this._lastError, serverOutdated };
    if (!scriptUrl || !token) {
      return { ...base, state: this._authLost && scriptUrl ? 'auth' : 'local', unsyncedYears: [] };
    }
    const years = syncableYears(anni);
    const unsyncedYears = [...new Set(dirty[0].map(yearOf).filter((y) => !years.has(y)))].sort((a, b) => a - b);
    let state = 'synced';
    if (this._lastError) state = 'error';
    else if (pending > 0) state = 'pending';
    return { ...base, state, unsyncedYears };
  }

  async login(idToken, deviceName = '') {
    const resp = await this.api.call('login', { idToken, deviceName });
    await this._storeConfig(resp.config, { token: resp.token, currentUserId: resp.user.id, firstRunDone: true });
    this._authLost = false;
    this._lastError = null;
    this.resetBackoff();
    await this._emit();
    return resp.user;
  }

  /** Revokes this device on the server when possible; the local token is deleted in any case. */
  async logout() {
    const token = await this.db.getMeta('token');
    if (token) {
      try {
        await this.api.call('logout', { token });
      } catch (err) {
        console.warn('logout: revoca sul server non riuscita', err && err.code);
      }
    }
    await this.db.deleteMeta('token');
    this._authLost = false;
    this._lastError = null;
    this.resetBackoff();
    return this._emit();
  }

  linkYear(anno, sheetUrl) {
    return this._configCall('linkYear', { anno, sheetUrl });
  }

  createYear(anno) {
    return this._configCall('createYear', { anno });
  }

  // -------------------------------------------------------------------------

  async _runOnce() {
    try {
      const [scriptUrl, token] = await Promise.all([this.db.getMeta('scriptUrl'), this.db.getMeta('token')]);
      if (!scriptUrl || !token) return this._emit();
      this._clearTimer();
      const skip = new Set();
      let more = false;
      for (let i = 0; i < SYNC_LOOP_MAX; i++) {
        // Re-collected every iteration: rows of years learnt from the previous config get pushed now.
        const batch = await this._collect(skip);
        if (i > 0 && !more && batch.total === 0) break;
        const cursors = (await this.db.getMeta('cursors')) || {};
        const resp = await this.api.call('sync', { token, clientVersion: APP_VERSION, push: batch.push, cursors });
        more = await this._apply(resp, batch, skip);
      }
      this._lastError = null;
      this._backoffStep = 0;
      this.nextRetryMs = null;
      const inserted = await this.repo.generateRecurring(todayLocal(this.clock()));
      if (inserted > 0) this._pendingRerun = true;
    } catch (err) {
      await this._fail(err);
    }
    return this._emit();
  }

  async _collect(skip) {
    const [anni, serverSchema, ...dirty] = await Promise.all([
      this.db.getAll('anni'), this.db.getMeta('serverSchema'), ...ENTITIES.map((s) => this.db.byIndex(s, 'dirty', 1)),
    ]);
    const years = syncableYears(anni);
    // An older (or not yet known) script would drop names and subcategories: keep them pending.
    const schemaOk = serverSchema >= SERVER_SCHEMA;
    const allowed = (store, r) => schemaOk || (store !== 'impostazioni' && !(store === 'movimenti' && r.sottocategoria));
    const push = {};
    const sent = {};
    let room = MAX_PUSH_ROWS;
    let total = 0;
    ENTITIES.forEach((store, i) => {
      const rows = dirty[i]
        .filter((r) => !r._syncError && !skip.has(`${store}:${r[KEY[store]]}`))
        .filter((r) => store !== 'movimenti' || years.has(yearOf(r)))
        .filter((r) => allowed(store, r))
        .slice(0, room);
      room -= rows.length;
      total += rows.length;
      push[store] = rows.map((r) => toWire(store, r));
      sent[store] = new Map(rows.map((r) => [r[KEY[store]], r.updated_at]));
    });
    return { push, sent, total };
  }

  /** Results, changes, config, cursors and lastSync in one readwrite transaction. Returns `more`. */
  _apply(resp, batch, skip) {
    const results = resp.results || {};
    const changes = resp.changes || {};
    return this.db.tx(ALL_STORES, 'readwrite', async (s) => {
      const cur = Object.fromEntries(ENTITIES.map((e) => [e, new Map()]));
      const reads = [];
      const want = (store, key) => {
        if (blank(key) || cur[store].has(key)) return;
        cur[store].set(key, undefined);
        reads.push(request(s[store].get(key)).then((v) => cur[store].set(key, v)));
      };
      for (const e of ENTITIES) for (const r of results[e] || []) if (r) want(e, r.id);
      for (const [src, page] of Object.entries(changes)) {
        const e = storeOfSource(src);
        if (e && page) for (const row of page.rows || []) want(e, row[KEY[e]]);
      }
      const [, cursorsRow, anni] = await Promise.all([
        Promise.all(reads), request(s.meta.get('cursors')), request(s.anni.getAll()),
      ]);

      const put = (e, row) => {
        s[e].put(row);
        cur[e].set(row[KEY[e]], row);
      };

      for (const e of ENTITIES) {
        for (const r of results[e] || []) {
          if (!r) continue;
          const local = cur[e].get(r.id);
          const sentTs = batch.sent[e].get(r.id);
          if (!local || sentTs === undefined) continue;
          const unchanged = local.updated_at === sentTs;
          if (r.status === 'applied') {
            if (unchanged) put(e, { ...local, _dirty: 0, _syncError: null });
          } else if (r.status === 'ignored') {
            if (r.row && !isNewer(toWire(e, local), r.row, FIELDS[e])) put(e, fromWire(e, r.row));
          } else if (r.status === 'rejected') {
            if (r.reason === 'YEAR_NOT_CONFIGURED') skip.add(`${e}:${r.id}`);
            else if (unchanged) put(e, { ...local, _dirty: 0, _syncError: r.reason || 'REJECTED' });
          }
        }
      }

      let more = false;
      for (const [src, page] of Object.entries(changes)) {
        const e = storeOfSource(src);
        if (!e || !page) continue;
        if (page.more) more = true;
        for (const remote of page.rows || []) {
          const local = cur[e].get(remote[KEY[e]]);
          if (local && local._dirty && isNewer(toWire(e, local), remote, FIELDS[e])) continue;
          put(e, fromWire(e, remote));
        }
      }

      const cursors = { ...(cursorsRow ? cursorsRow.value : {}), ...(resp.cursors || {}) };
      if (resp.config) await this._writeConfig(s, resp.config, anni, cursors);
      s.meta.put({ key: 'cursors', value: cursors });
      s.meta.put({ key: 'lastSync', value: this.clock().toISOString() });
      if (resp.now) {
        // How far this phone's clock is from the server's (ignored below 2 s: that is network delay).
        const skew = Date.parse(resp.now) - this.clock().getTime();
        if (Number.isFinite(skew)) s.meta.put({ key: 'clockSkew', value: Math.abs(skew) < 2000 ? 0 : skew });
      }
      return more;
    });
  }

  /**
   * Replaces categorie/utenti/anni (and sottocategorie, when the script sends them) with the server
   * copy and records the server schema. A year whose sheetId changed gets
   * its cursor reset and all its local movimenti re-dirtied, so they are pushed to the new sheet.
   */
  async _writeConfig(s, config, localAnni, cursors) {
    const before = new Map(localAnni.map((a) => [Number(a.anno), a.sheetId]));
    const years = config.years || [];
    const remapped = new Set(years
      .filter((y) => before.has(Number(y.anno)) && before.get(Number(y.anno)) !== y.sheetId)
      .map((y) => Number(y.anno)));
    s.categorie.clear();
    for (const c of config.categories || []) s.categorie.put(c);
    s.utenti.clear();
    for (const u of config.users || []) s.utenti.put({ attivo: true, ...u });
    // A v1.0 script sends no subcategories: keep the local copy.
    if (Array.isArray(config.subcategories)) {
      s.sottocategorie.clear();
      for (const c of config.subcategories) s.sottocategorie.put(c);
    }
    s.meta.put({ key: 'serverSchema', value: config.schema || 1 });
    s.anni.clear();
    for (const y of years) s.anni.put(y);
    if (config.clientId) s.meta.put({ key: 'clientId', value: config.clientId });
    if (remapped.size === 0) return;
    for (const y of remapped) cursors[`mov:${y}`] = 0;
    const all = await request(s.movimenti.getAll());
    for (const r of all) {
      if (remapped.has(yearOf(r)) && !r._dirty && !r._syncError) s.movimenti.put({ ...r, _dirty: 1 });
    }
  }

  _storeConfig(config, meta = {}) {
    return this.db.tx(ALL_STORES, 'readwrite', async (s) => {
      const [cursorsRow, anni] = await Promise.all([request(s.meta.get('cursors')), request(s.anni.getAll())]);
      const cursors = { ...(cursorsRow ? cursorsRow.value : {}) };
      if (config) await this._writeConfig(s, config, anni, cursors);
      s.meta.put({ key: 'cursors', value: cursors });
      for (const [key, value] of Object.entries(meta)) s.meta.put({ key, value });
    });
  }

  async _configCall(action, payload) {
    const token = await this.db.getMeta('token');
    if (!token) throw new ApiError('AUTH_REQUIRED', 'Accesso richiesto', false);
    try {
      const resp = await this.api.call(action, { token, ...payload });
      await this._storeConfig(resp.config);
      await this._emit();
      return resp.config;
    } catch (err) {
      if (err && AUTH_CODES.has(err.code)) {
        await this._authFailed(err.code);
        await this._emit();
      }
      throw err;
    }
  }

  async _authFailed(code) {
    this._authLost = true;
    await this.db.deleteMeta('token');
    // A revoked phone must not sign itself back in at the next start: only a tap on "Accedi con Google" does.
    if (code === 'AUTH_REVOKED') await this.db.setMeta('signedOut', true);
  }

  async _fail(err) {
    const code = (err && err.code) || 'CLIENT_ERROR';
    const message = (err && err.message) || String(err);
    this._lastError = { code, message };
    console.warn(`sync: ${code} ${message}`);
    try {
      const log = (await this.db.getMeta('syncLog')) || [];
      log.push({ time: this.clock().toISOString(), code, message });
      await this.db.setMeta('syncLog', log.slice(-SYNC_LOG_MAX));
      if (AUTH_CODES.has(code)) await this._authFailed(code);
    } catch (dbErr) {
      console.error('sync: impossibile registrare l\'errore', dbErr);
    }
    if (err && err.retryable === true) this._scheduleRetry();
  }

  _scheduleRetry() {
    const delay = BACKOFF_MS[Math.min(this._backoffStep, BACKOFF_MS.length - 1)];
    this._backoffStep += 1;
    this.nextRetryMs = delay;
    this._clearTimer();
    this._timer = this.scheduler.setTimeout(() => {
      this._timer = null;
      this.run();
    }, delay);
  }

  _clearTimer() {
    if (this._timer !== null) {
      this.scheduler.clearTimeout(this._timer);
      this._timer = null;
    }
  }

  async _emit() {
    let st;
    try {
      st = await this.status();
    } catch (err) {
      st = { state: 'error', pending: 0, lastSync: null, unsyncedYears: [], serverOutdated: false, lastError: { code: 'CLIENT_ERROR', message: String(err) } };
    }
    try {
      this.onStatus(st);
    } catch (err) {
      console.error('sync: onStatus ha generato un errore', err);
    }
    return st;
  }
}
