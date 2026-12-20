// #/saldi: who paid what and who owes whom, for a month or a whole year (domain/balance.js).
import { h } from './dom.js';
import { icon } from './icons.js';
import { attachSwipe, monthBar } from './home.js';
import { segmented } from './expense-form.js';
import { formatEUR } from '../domain/money.js';
import { computeMonthlyBalance } from '../domain/balance.js';
import { addMonths } from '../domain/dates.js';
import { userName, usersOrDefault } from '../store.js';

const SHORT_MONTHS = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

const kv = (label, value) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, label), h('strong', null, value));

function periodToggle(app, period) {
  return segmented([{ value: 'mese', label: 'Mese' }, { value: 'anno', label: 'Anno' }], period, async (v) => {
    app.store.set({ saldiPeriod: v });
    await app.render();
  }).el;
}

function yearBar(app, year) {
  const { month } = app.store.state;
  return h('div', { class: 'month-bar' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Anno precedente', onClick: () => app.setMonth(addMonths(month, -12)) },
      icon('chevron-left')),
    h('div', { class: 'month-label' }, year),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Anno successivo', onClick: () => app.setMonth(addMonths(month, 12)) },
      icon('chevron-right')));
}

function summaryCards(b, totalLabel) {
  return [
    h('div', { class: 'card balance-result' }, b.message),
    h('div', { class: 'card' },
      kv(totalLabel, formatEUR(b.total)),
      kv(`Pagato da ${userName('p1')}`, formatEUR(b.directP1)),
      kv(`Pagato da ${userName('p2')}`, formatEUR(b.directP2)),
      kv(`Pagato con ${userName('carta')}`, formatEUR(b.paidCard))),
    h('div', { class: 'card' },
      h('h3', null, 'Quote'),
      kv(`Quota di ${userName('p1')}`, formatEUR(b.shareP1)),
      kv(`Quota di ${userName('p2')}`, formatEUR(b.shareP2))),
  ];
}

const footnote = () => h('p', { class: 'muted small' },
  `Le spese pagate con ${userName('carta')} contano come pagate a met\u00e0; le spese comuni sono divise a met\u00e0.`);

async function renderYear(app, toggle) {
  const { state } = app.store;
  const year = state.month.slice(0, 4);
  const users = usersOrDefault(state);
  const rows = (await app.repo.allExpenses()).filter((r) => typeof r.data === 'string' && r.data.slice(0, 4) === year);
  const b = computeMonthlyBalance(rows, users);
  const byMonth = new Map();
  for (const r of rows) {
    const m = r.data.slice(5, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push(r);
  }
  const lines = [...byMonth.keys()].sort().map((m) => {
    const mb = computeMonthlyBalance(byMonth.get(m), users);
    return h('div', { class: 'kv' },
      h('span', { class: 'muted' }, `${SHORT_MONTHS[Number(m) - 1]} \u00b7 ${formatEUR(mb.total)}`),
      h('strong', null, mb.message));
  });
  const mb = computeMonthlyBalance(byMonth.get(state.month.slice(5, 7)) || [], users);
  const [first, ...others] = summaryCards(b, "Totale dell'anno");
  return h('section', null,
    yearBar(app, year),
    h('h2', { class: 'screen-title' }, 'Saldi'),
    toggle,
    h('div', { class: 'card' },
      h('div', { class: 'muted small' }, `Anno ${year}`),
      h('div', { class: 'balance-result' }, b.message),
      h('div', { class: 'muted small' }, `${SHORT_MONTHS[Number(state.month.slice(5, 7)) - 1]} ${year}`),
      h('div', { class: 'balance-result' }, mb.message)),
    ...others,
    h('div', { class: 'card' },
      h('h3', null, 'Mese per mese'),
      ...(lines.length ? lines : [h('p', { class: 'muted small' }, 'Nessuna spesa in questo anno')])),
    h('p', { class: 'muted small' }, "Il saldo dell'anno \u00e8 la somma dei saldi dei singoli mesi."),
    footnote());
}

export async function renderBalances(app) {
  const { state } = app.store;
  const toggle = periodToggle(app, state.saldiPeriod || 'mese');
  if (state.saldiPeriod === 'anno') return renderYear(app, toggle);
  const rows = await app.repo.listMonth(state.month);
  const users = usersOrDefault(state);
  const b = computeMonthlyBalance(rows, users);
  const year = state.month.slice(0, 4);
  const yearRows = (await app.repo.allExpenses()).filter((r) => typeof r.data === 'string' && r.data.slice(0, 4) === year);
  const yb = computeMonthlyBalance(yearRows, users);
  const [first, ...others] = summaryCards(b, 'Totale del mese');
  return attachSwipe(h('section', null,
    monthBar(app),
    h('h2', { class: 'screen-title' }, 'Saldi'),
    toggle,
    h('div', { class: 'card' },
      h('div', { class: 'muted small' }, 'Questo mese'),
      h('div', { class: 'balance-result' }, b.message),
      h('div', { class: 'muted small' }, `Da inizio ${year}`),
      h('div', { class: 'balance-result' }, yb.message)),
    ...others,
    footnote()), app);
}
