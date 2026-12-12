// #/budget: per-category spend vs effective budget (manual or "stimato"), bar, 4-month average.
import { h, openSheet } from './dom.js';
import { attachSwipe, monthBar } from './home.js';
import { amountToInput, categoryDot, errorSlots, field, guardedWrite, showError } from './expense-form.js';
import { formatEUR, parseAmount } from '../domain/money.js';
import { computeBudgets } from '../domain/budget.js';
import { activeCategories } from '../store.js';

function openBudgetForm(app, cat, row, manual) {
  const errors = errorSlots(['importo_mensile', '_general']);
  const input = h('input', {
    type: 'text', class: 'amount', inputmode: 'decimal', autocomplete: 'off', autofocus: true,
    placeholder: '0,00', value: manual ? amountToInput(manual.importo_mensile) : '',
  });
  openSheet(`Budget: ${cat.nome}`, (close) => {
    const save = async () => {
      const res = await guardedWrite(() => app.repo.saveBudget(cat.id, parseAmount(input.value)));
      if (!res) return;
      if (!res.ok) {
        showError(errors, res.error);
        return;
      }
      close();
      await app.changed();
    };
    const remove = manual
      ? h('button', {
        type: 'button',
        class: 'danger',
        onClick: async () => {
          const res = await guardedWrite(() => app.repo.removeBudget(cat.id));
          if (!res) return;
          close();
          await app.changed();
        },
      }, 'Rimuovi budget')
      : null;
    const hint = row.avg === null
      ? 'Nessuna media disponibile'
      : `Media ultimi 4 mesi: ${formatEUR(row.avg)}${!manual && row.effective ? ` (budget stimato ${formatEUR(row.effective.amount)})` : ''}`;
    return h('form', { onSubmit: (e) => { e.preventDefault(); save(); } },
      field('Budget mensile (€)', input, errors.importo_mensile),
      h('p', { class: 'muted small' }, hint),
      errors._general,
      h('div', { class: 'actions' }, remove, h('button', { type: 'submit', class: 'primary' }, 'Salva')));
  });
  requestAnimationFrame(() => input.focus());
}

export async function renderBudget(app) {
  const { state } = app.store;
  const [expenses, budgets] = await Promise.all([app.repo.allExpenses(), app.repo.listBudgets()]);
  const cats = activeCategories(state);
  const result = computeBudgets(expenses, budgets, cats, state.month);
  const manualOf = new Map(budgets.map((b) => [b.categoria, b]));

  const items = result.rows.map((row, i) => {
    const cat = cats[i];
    const eff = row.effective;
    const pct = eff ? Math.min(100, Math.round(row.ratio * 100)) : 0;
    return h('button', { type: 'button', class: 'item', style: { display: 'block' }, onClick: () => openBudgetForm(app, cat, row, manualOf.get(cat.id)) },
      h('div', { class: 'row' },
        categoryDot(cat, { lit: row.spent > 0, cls: 'cat-circle small' }),
        h('div', { class: 'item-main' },
          h('div', { class: 'item-title' }, cat.nome, eff && eff.kind === 'stimato' ? h('span', { class: 'tag' }, 'stimato') : null),
          h('div', { class: 'item-sub' }, row.avg === null ? 'Media 4 mesi: —' : `Media 4 mesi: ${formatEUR(row.avg)}`)),
        h('div', { class: 'item-amount' }, eff ? `${formatEUR(row.spent)} / ${formatEUR(eff.amount)}` : formatEUR(row.spent))),
      eff ? h('div', { class: 'bar' }, h('div', { class: ['bar-fill', row.color], style: { width: `${pct}%` } })) : null);
  });

  const header = result.totalBudget > 0
    ? `${formatEUR(result.totalSpent)} su ${formatEUR(result.totalBudget)}`
    : 'Nessun budget per questo mese';
  return attachSwipe(h('section', null,
    monthBar(app),
    h('h2', { class: 'screen-title' }, 'Budget'),
    h('div', { class: 'card' },
      h('div', { class: 'muted small' }, 'Speso nelle categorie con budget'),
      h('div', { style: { fontSize: '20px', fontWeight: '700', marginTop: '4px' } }, header)),
    h('p', { class: 'muted small' }, 'Tocca una categoria per impostare un budget manuale. Senza budget manuale viene stimato dalla media degli ultimi 4 mesi (se ci sono spese in almeno 3).'),
    items), app);
}
