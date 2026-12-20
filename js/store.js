// In-memory app state shared by the screens, with a tiny subscribe/notify.
import { DEFAULT_NAMES, DEFAULT_USERS } from './config.js';

const listeners = new Set();
const NAME_IDS = ['p1', 'p2', 'carta'];

export const store = {
  state: {
    month: '',
    currentUserId: null,
    users: [],
    categories: [],
    subcategories: [],
    years: [],
    syncStatus: null,
    // Display names of p1, p2 and the card (repo.names()); ids in rows never change.
    names: { ...DEFAULT_NAMES },
    // Last "Pagato da" saved on this phone (meta.lastPayer, not synced).
    lastPayer: null,
    // Movimenti filters; they survive month changes.
    listCategory: null,
    listPayer: null,
    // Saldi: 'mese' or 'anno' (the year of state.month); kept across month changes.
    saldiPeriod: 'mese',
    // Riepilogo {period:'mese'|'trimestre'|'anno', year, selected}; set on first open, kept across re-renders.
    summary: null,
  },

  set(patch) {
    Object.assign(this.state, patch);
    this.notify(Object.keys(patch));
  },

  /** fn(state, changedKeys); returns the unsubscribe function. */
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  notify(keys = []) {
    for (const fn of [...listeners]) {
      try {
        fn(this.state, keys);
      } catch (err) {
        console.error('store: listener error', err);
      }
    }
  },
};

const displayName = (id, state) => (state.names && state.names[id]) || '';

/** Users for labels (stored ones, or the defaults before the first seed/login), with the display names. */
export function usersOrDefault(state = store.state) {
  const base = state.users && state.users.length ? state.users : DEFAULT_USERS;
  return base.map((u) => (displayName(u.id, state) ? { ...u, nome: displayName(u.id, state) } : u));
}

/** Label for p1 / p2 / carta (display names); any other id is returned as is. */
export function userName(id, state = store.state) {
  if (NAME_IDS.includes(id)) {
    const name = displayName(id, state);
    if (name) return name;
    if (id === 'carta') return DEFAULT_NAMES.carta;
  }
  const base = state.users && state.users.length ? state.users : DEFAULT_USERS;
  const u = base.find((x) => x.id === id);
  return (u && u.nome) || id || '';
}

export function activeCategories(state = store.state) {
  return state.categories.filter((c) => c.attiva !== false);
}

export function categoryOf(id, state = store.state) {
  return state.categories.find((c) => c.id === id) || null;
}

export function subcategoryOf(id, state = store.state) {
  if (!id) return null;
  return (state.subcategories || []).find((s) => s.id === id) || null;
}

/** Active subcategories of a category, in repo order (ordine, then nome). */
export function subcategoriesOf(categoria, state = store.state) {
  if (!categoria) return [];
  return (state.subcategories || []).filter((s) => s.categoria === categoria && s.attiva !== false);
}
