// #/saldi: who paid what in the selected month and who owes whom (domain/balance.js).
import { h } from './dom.js';
import { attachSwipe, monthBar } from './home.js';
import { formatEUR } from '../domain/money.js';
import { computeMonthlyBalance } from '../domain/balance.js';
import { userName, usersOrDefault } from '../store.js';

const kv = (label, value) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, label), h('strong', null, value));

export async function renderBalances(app) {
  const { state } = app.store;
  const rows = await app.repo.listMonth(state.month);
  const b = computeMonthlyBalance(rows, usersOrDefault(state));
  return attachSwipe(h('section', null,
    monthBar(app),
    h('h2', { class: 'screen-title' }, 'Saldi'),
    h('div', { class: 'card balance-result' }, b.message),
    h('div', { class: 'card' },
      kv('Totale del mese', formatEUR(b.total)),
      kv(`Pagato da ${userName('p1')}`, formatEUR(b.directP1)),
      kv(`Pagato da ${userName('p2')}`, formatEUR(b.directP2)),
      kv(`Pagato con ${userName('carta')}`, formatEUR(b.paidCard))),
    h('div', { class: 'card' },
      h('h3', null, 'Quote'),
      kv(`Quota di ${userName('p1')}`, formatEUR(b.shareP1)),
      kv(`Quota di ${userName('p2')}`, formatEUR(b.shareP2))),
    h('p', { class: 'muted small' }, `Le spese pagate con ${userName('carta')} contano come pagate a metà; le spese comuni sono divise a metà.`)), app);
}
