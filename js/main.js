// Bootstrap: local DB, state, hash router, sync triggers, recurring generation and
// service worker registration with the "Nuova versione disponibile" banner.
import { openDb } from './db.js';
import { createRepo } from './repo.js';
import { createApi } from './api.js';
import { SyncEngine } from './sync.js';
import { store, userName } from './store.js';
import { trySilentSignIn } from './auth.js';
import { showToast } from './ui/toast.js';
import { monthKey, todayLocal } from './domain/dates.js';
import { h, clear } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { renderHome } from './ui/home.js';
import { renderList } from './ui/list.js';
import { renderBalances } from './ui/balances.js';
import { renderBudget } from './ui/budget.js';
import { renderRecurring } from './ui/recurring.js';
import { renderSettings, syncLabel } from './ui/settings.js';
import { renderSummary } from './ui/summary.js';
import { renderOnboarding } from './ui/onboarding.js';

const SYNC_DEBOUNCE_MS = 3000;
const SYNC_INTERVAL_MS = 5 * 60 * 1000;
const DB_FATAL = 'Archivio locale non disponibile (modalità in incognito?)';

const NAV = [
  { route: 'home', label: 'Home', icon: 'home' },
  { route: 'movimenti', label: 'Movimenti', icon: 'list' },
  { route: 'saldi', label: 'Saldi', icon: 'scale' },
  { route: 'budget', label: 'Budget', icon: 'chart' },
  { route: 'altro', label: 'Altro', icon: 'more' },
];

function renderMore(app) {
  const link = (route, label, name) => h('button', { type: 'button', class: 'menu-link', onClick: () => app.navigate(`#/${route}`) },
    icon(name), label);
  return h('section', null,
    h('h2', { class: 'screen-title' }, 'Altro'),
    link('riepilogo', 'Riepilogo', 'bars'),
    link('ricorrenti', 'Ricorrenti', 'repeat'),
    link('impostazioni', 'Impostazioni', 'sync'));
}

const ROUTES = {
  home: renderHome,
  movimenti: renderList,
  saldi: renderBalances,
  budget: renderBudget,
  altro: renderMore,
  riepilogo: renderSummary,
  ricorrenti: renderRecurring,
  impostazioni: renderSettings,
};

const currentRoute = () => {
  const r = (window.location.hash || '').replace(/^#\/?/, '');
  return ROUTES[r] ? r : 'home';
};

function fatal(message) {
  const root = document.getElementById('app');
  clear(root).append(h('div', { class: 'fatal' }, message));
}

async function boot() {
  // Registered first: the offline shell does not depend on the local database.
  const updateBanner = h('div');
  registerServiceWorker(updateBanner);
  let db;
  try {
    db = await openDb();
  } catch (err) {
    console.error('IndexedDB non disponibile', err);
    fatal(DB_FATAL);
    return;
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // Phone clocks decide sync conflicts: rows are stamped with the server's "now" (offset learnt at each sync).
  let clockSkew = 0;
  const loadSkew = async () => { clockSkew = Number(await db.getMeta('clockSkew')) || 0; };
  const repo = createRepo(db, { clock: () => new Date(Date.now() + clockSkew) });
  const api = createApi({ getUrl: () => db.getMeta('scriptUrl') });
  const engine = new SyncEngine({ db, api, onStatus: (st) => store.set({ syncStatus: st }) });

  // --- Shell -----------------------------------------------------------------
  const chip = h('button', { type: 'button', class: 'sync-chip', onClick: () => app.navigate('#/impostazioni') }, 'Solo locale');
  const header = h('header', { class: 'app-header' }, h('h1', { class: 'app-title' }, 'Spese Famiglia'), chip);
  const banners = h('div', { class: 'banners' });
  const yearBanners = h('div');
  const outdatedBanner = h('div');
  banners.append(updateBanner, outdatedBanner, yearBanners);
  const view = h('main', { class: 'view' });
  const navLinks = NAV.map((n) => h('a', { href: `#/${n.route}`, dataset: { route: n.route } }, icon(n.icon), h('span', null, n.label)));
  const nav = h('nav', { class: 'bottom-nav' }, navLinks);
  clear(document.getElementById('app')).append(h('div', { class: 'shell' }, header, banners, view, nav));

  function updateChrome(st) {
    chip.textContent = syncLabel(st);
    chip.className = `sync-chip ${st ? st.state : 'local'}`;
    outdatedBanner.replaceChildren(...(st && st.serverOutdated ? [h('button', {
      type: 'button',
      class: 'banner',
      onClick: () => app.navigate('#/impostazioni'),
    }, 'Aggiorna lo script su Google (Code.gs): sottocategorie e nomi non vengono sincronizzati')] : []));
    yearBanners.replaceChildren(...((st && st.unsyncedYears) || []).map((anno) => h('button', {
      type: 'button',
      class: 'banner',
      onClick: () => app.navigate('#/impostazioni'),
    }, `Spese ${anno} non sincronizzate: collega un foglio in Impostazioni`)));
  }

  // --- Rendering -------------------------------------------------------------
  let renderSeq = 0;
  let viewSubs = [];

  async function render() {
    const seq = ++renderSeq;
    for (const unsub of viewSubs) unsub();
    viewSubs = [];
    const route = currentRoute();
    const firstRun = !(await db.getMeta('firstRunDone'));
    const screen = firstRun && route !== 'impostazioni' ? renderOnboarding : ROUTES[route];
    let el;
    try {
      el = await screen(app);
    } catch (err) {
      console.error('Errore di visualizzazione', err);
      el = h('div', { class: 'empty' }, 'Si è verificato un errore. Riprova.');
    }
    if (seq !== renderSeq) return;
    view.replaceChildren(el);
    nav.classList.toggle('hidden', firstRun);
    view.classList.toggle('no-nav', firstRun);
    const active = ['riepilogo', 'ricorrenti', 'impostazioni'].includes(route) ? 'altro' : route;
    for (const a of navLinks) a.classList.toggle('active', a.dataset.route === active);
  }

  async function reload() {
    const [users, categories, years, currentUserId, names, subcategories, lastPayer] = await Promise.all([
      repo.users(), repo.categories(), repo.years(), db.getMeta('currentUserId'),
      repo.names(), repo.subcategories(), db.getMeta('lastPayer'),
    ]);
    store.set({
      users, categories, years, currentUserId: currentUserId || null, names, subcategories, lastPayer: lastPayer || null,
    });
  }

  // --- Sync triggers ---------------------------------------------------------
  let debounce = null;
  function scheduleSync() {
    clearTimeout(debounce);
    debounce = setTimeout(syncNow, SYNC_DEBOUNCE_MS);
  }

  async function syncNow() {
    clearTimeout(debounce);
    const before = store.state.syncStatus && store.state.syncStatus.lastSync;
    const st = await engine.run();
    await loadSkew();
    if (st.lastSync && st.lastSync !== before) {
      await reload();
      // Settings keeps its inputs; it refreshes its status block through viewSubscribe.
      if (currentRoute() !== 'impostazioni') await render();
    }
    return st;
  }

  async function generateRecurring() {
    try {
      const n = await repo.generateRecurring(todayLocal());
      if (n > 0) scheduleSync();
      return n;
    } catch (err) {
      console.error('Generazione spese ricorrenti non riuscita', err);
      return 0;
    }
  }

  /** Configured but without a token: sign in with the Google account active in Chrome. */
  async function silentSignIn() {
    const [scriptUrl, clientId, token, signedOut] = await Promise.all([
      db.getMeta('scriptUrl'), db.getMeta('clientId'), db.getMeta('token'), db.getMeta('signedOut'),
    ]);
    if (!scriptUrl || !clientId || token || signedOut || !navigator.onLine) return;
    trySilentSignIn({
      clientId,
      engine,
      onDone: async (user) => {
        await reload();
        showToast(`Accesso effettuato: ${userName(user.id)}`);
        await app.afterConfig();
      },
      onError: (message) => showToast(message),
    });
  }

  const app = {
    db,
    repo,
    api,
    engine,
    store,
    render,
    reload,
    syncNow,
    navigate(route) {
      if (window.location.hash === route) render();
      else window.location.hash = route;
    },
    async setMonth(month) {
      store.set({ month });
      const n = await generateRecurring();
      if (n > 0) await reload();
      await render();
    },
    /** After any local write: refresh lists, re-render, sync 3 s later. */
    async changed() {
      await reload();
      await render();
      scheduleSync();
    },
    /** After login / linkYear / createYear: new config is stored, sync right away. */
    async afterConfig() {
      await reload();
      await render();
      engine.resetBackoff();
      await syncNow();
    },
    viewSubscribe(fn) {
      viewSubs.push(store.subscribe(fn));
    },
  };

  store.subscribe((state, keys) => {
    if (keys.includes('syncStatus')) updateChrome(state.syncStatus);
  });

  store.set({ month: monthKey(new Date()) });
  await loadSkew();
  await reload();
  window.addEventListener('hashchange', render);
  await generateRecurring();
  await render();
  syncNow();
  silentSignIn();

  window.addEventListener('online', () => {
    engine.resetBackoff();
    syncNow();
  });
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    if (await generateRecurring()) await app.changed();
    syncNow();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') syncNow();
  }, SYNC_INTERVAL_MS);
}

function registerServiceWorker(slot) {
  if (!('serviceWorker' in navigator)) return;
  let updateRequested = false;
  const offer = (worker) => {
    // Apply the new version at once, unless a spesa is being entered: then ask (the banner).
    if (!document.querySelector('.screen-overlay')) {
      updateRequested = true;
      worker.postMessage({ type: 'SKIP_WAITING' });
      return;
    }
    slot.replaceChildren(h('div', { class: 'banner info' },
      h('span', null, 'Nuova versione disponibile'),
      h('button', {
        type: 'button',
        onClick: () => {
          updateRequested = true;
          worker.postMessage({ type: 'SKIP_WAITING' });
        },
      }, 'Aggiorna')));
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updateRequested) return;
    updateRequested = false;
    window.location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    // Look for a new version every time the app is brought back to the foreground.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
      });
    });
  }).catch((err) => console.warn('Service worker non registrato', err));
}

boot();
