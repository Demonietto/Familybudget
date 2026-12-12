// Monthly balance between p1 and p2 (amounts in cents). The odd cent of a 50/50
// split always goes to p2, in both paid and owed, so card + comune nets to 0.
import { formatEUR } from './money.js';

const half = (x) => Math.floor(x / 2);

export function computeMonthlyBalance(expenses, users = []) {
  const nameOf = (id) => (users.find((u) => u.id === id) || {}).nome || id;
  let total = 0;
  let paidP1 = 0;
  let paidP2 = 0;
  let paidCard = 0;
  let directP1 = 0;
  let directP2 = 0;
  let shareP1 = 0;
  let shareP2 = 0;

  for (const e of expenses) {
    if (e.eliminato) continue;
    const x = e.importo;
    total += x;
    if (e.metodo_pagamento === 'p1') {
      paidP1 += x;
      directP1 += x;
    } else if (e.metodo_pagamento === 'p2') {
      paidP2 += x;
      directP2 += x;
    }
    else if (e.metodo_pagamento === 'carta') {
      paidCard += x;
      paidP1 += half(x);
      paidP2 += x - half(x);
    }
    if (e.ripartizione === 'p1') shareP1 += x;
    else if (e.ripartizione === 'p2') shareP2 += x;
    else if (e.ripartizione === 'comune') {
      shareP1 += half(x);
      shareP2 += x - half(x);
    }
  }

  const net = paidP1 - shareP1;
  let debtor = null;
  let creditor = null;
  if (net > 0) {
    debtor = 'p2';
    creditor = 'p1';
  } else if (net < 0) {
    debtor = 'p1';
    creditor = 'p2';
  }
  const amount = Math.abs(net);
  const message = debtor
    ? `${nameOf(debtor)} deve ${formatEUR(amount)} a ${nameOf(creditor)}`
    : 'Siete in pari';

  return { total, paidP1, paidP2, paidCard, directP1, directP2, shareP1, shareP2, net, debtor, creditor, amount, message };
}
