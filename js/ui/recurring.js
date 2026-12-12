// #/ricorrenti: recurring rules list and form (every 1/2/3/6/12 months, day, start/end,
// pause/resume, delete) with the "Verranno create N spese passate" preview.
import { h, openSheet } from './dom.js';
import { icon } from './icons.js';
import { showToast } from './toast.js';
import {
  amountToInput, categoryChips, categoryDot, errorSlots, field, guardedWrite, paymentOptions, segmented, showError, splitOptions,
} from './expense-form.js';
import { INTERVALS } from '../config.js';
import { formatEUR, parseAmount } from '../domain/money.js';
import { isValidDate, todayLocal } from '../domain/dates.js';
import { occurrenceId, occurrencesFor } from '../domain/recurring.js';
import { activeCategories, categoryOf, userName } from '../store.js';

const intervalLabel = (n) => (n === 1 ? '1 mese' : `${n} mesi`);

export function scheduleLabel(rule) {
  const every = rule.intervallo_mesi === 1 ? 'Ogni mese' : `Ogni ${rule.intervallo_mesi} mesi`;
  return `${every}, giorno ${rule.giorno}`;
}

function previewText(n) {
  if (n <= 0) return '';
  return n === 1 ? 'Verrà creata 1 spesa passata' : `Verranno create ${n} spese passate`;
}

async function openRuleForm(app, rule = null) {
  const { state } = app.store;
  const today = todayLocal();
  const editing = Boolean(rule);
  const existing = editing ? (await app.db.getAll('movimenti')).filter((r) => r.ricorrenza_id === rule.id) : [];
  const existingIds = new Set(existing.map((r) => r.id));
  const existingMonths = new Set(existing.map((r) => String(r.data).slice(0, 7)));
  let cats = activeCategories(state);
  if (editing && !cats.some((c) => c.id === rule.categoria)) {
    cats = [...cats, categoryOf(rule.categoria) || { id: rule.categoria, nome: rule.categoria, icona: 'dots', colore: '#9E9E9E' }];
  }
  const errors = errorSlots(['descrizione', 'importo', 'categoria', 'metodo_pagamento', 'ripartizione', 'intervallo_mesi',
    'giorno', 'data_inizio', 'data_fine', '_general']);
  const preview = h('p', { class: 'muted small' });

  const descr = h('input', { type: 'text', maxlength: '80', placeholder: 'Es. Affitto', value: editing ? rule.descrizione : '' });
  const amount = h('input', {
    type: 'text', class: 'amount', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00',
    value: editing ? amountToInput(rule.importo) : '',
  });
  const chips = categoryChips(cats, editing ? rule.categoria : null);
  const paid = segmented(paymentOptions(), editing ? rule.metodo_pagamento : (state.currentUserId || 'p1'));
  const split = segmented(splitOptions(), editing ? rule.ripartizione : 'comune');
  const giorno = h('input', {
    type: 'number', min: '1', max: '31', inputmode: 'numeric', value: String(editing ? rule.giorno : Number(today.slice(8, 10))),
  });
  const start = h('input', { type: 'date', value: editing ? rule.data_inizio : today });
  const end = h('input', { type: 'date', value: editing ? rule.data_fine || '' : '' });

  const draft = () => ({
    id: editing ? rule.id : undefined,
    descrizione: descr.value.trim(),
    importo: parseAmount(amount.value),
    categoria: chips.value() || undefined,
    metodo_pagamento: paid.value(),
    ripartizione: split.value(),
    intervallo_mesi: interval.value(),
    giorno: Number(giorno.value),
    data_inizio: start.value,
    data_fine: end.value || '',
  });

  const updatePreview = () => {
    const d = draft();
    if (!isValidDate(d.data_inizio) || d.data_inizio > today || !(d.giorno >= 1 && d.giorno <= 31)) {
      preview.textContent = '';
      return;
    }
    const dates = occurrencesFor(d, today);
    const n = editing ? dates.filter((x) => !existingIds.has(occurrenceId(rule.id, x)) && !existingMonths.has(x.slice(0, 7))).length : dates.length;
    preview.textContent = previewText(n);
  };
  const interval = segmented(INTERVALS.map((n) => ({ value: n, label: intervalLabel(n) })),
    editing ? rule.intervallo_mesi : 1, updatePreview);
  for (const el of [giorno, start, end]) el.addEventListener('input', updatePreview);
  updatePreview();

  openSheet(editing ? 'Modifica ricorrenza' : 'Nuova ricorrenza', (close) => {
    const save = async () => {
      const res = await guardedWrite(() => app.repo.saveRule(draft(), state.currentUserId || 'p1'));
      if (!res) return;
      if (!res.ok) {
        showError(errors, res.error);
        return;
      }
      close();
      await guardedWrite(() => app.repo.generateRecurring(today));
      await app.changed();
    };
    return h('form', { onSubmit: (e) => { e.preventDefault(); save(); } },
      field('Descrizione', descr, errors.descrizione),
      field('Importo (€)', amount, errors.importo),
      field('Categoria', chips.el, errors.categoria),
      field('Pagato da', paid.el, errors.metodo_pagamento),
      field('Di chi è', split.el, errors.ripartizione),
      field('Ogni', interval.el, errors.intervallo_mesi),
      field('Giorno del mese (1-31)', giorno, errors.giorno),
      field('Data di inizio', start, errors.data_inizio),
      field('Data di fine (facoltativa)', end, errors.data_fine),
      preview,
      errors._general,
      h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'primary' }, 'Salva')));
  });
}

function ruleItem(app, rule) {
  const cat = categoryOf(rule.categoria) || { id: rule.categoria, nome: rule.categoria, icona: 'dots', colore: '#9E9E9E' };
  const active = rule.attiva !== false;
  const sub = [scheduleLabel(rule), `pagato da ${userName(rule.metodo_pagamento)}`];
  if (rule.data_fine) sub.push(`fino al ${rule.data_fine.split('-').reverse().join('/')}`);
  return h('div', { class: 'card' },
    h('div', { class: 'row' },
      categoryDot(cat, { lit: active, cls: 'cat-circle small' }),
      h('div', { class: 'item-main' },
        h('div', { class: 'item-title' }, rule.descrizione, active ? null : h('span', { class: 'tag' }, 'in pausa')),
        h('div', { class: 'item-sub' }, sub.join(' · '))),
      h('div', { class: 'item-amount' }, formatEUR(rule.importo))),
    h('div', { class: 'actions' },
      h('button', { type: 'button', onClick: () => openRuleForm(app, rule) }, 'Modifica'),
      h('button', {
        type: 'button',
        onClick: async () => {
          const res = await guardedWrite(() => app.repo.setRuleActive(rule.id, !active, todayLocal()));
          if (!res) return;
          if (!res.ok) {
            showToast(res.error.message);
            return;
          }
          if (!active) await guardedWrite(() => app.repo.generateRecurring(todayLocal()));
          await app.changed();
        },
      }, active ? 'Pausa' : 'Riprendi'),
      h('button', {
        type: 'button',
        class: 'danger',
        onClick: async () => {
          if (!window.confirm(`Eliminare la ricorrenza "${rule.descrizione}"? Le spese già create restano.`)) return;
          const res = await guardedWrite(() => app.repo.deleteRule(rule.id));
          if (res) await app.changed();
        },
      }, 'Elimina')));
}

export async function renderRecurring(app) {
  const rules = (await app.repo.listRules()).sort((a, b) => a.descrizione.localeCompare(b.descrizione, 'it'));
  return h('section', null,
    h('div', { class: 'row between' },
      h('h2', { class: 'screen-title' }, 'Spese ricorrenti'),
      h('button', { type: 'button', class: 'primary row', onClick: () => openRuleForm(app) }, icon('plus', '#fff'), 'Nuova')),
    rules.length
      ? rules.map((r) => ruleItem(app, r))
      : h('div', { class: 'empty' }, 'Nessuna spesa ricorrente. Aggiungi affitto, bollette o abbonamenti.'),
    h('p', { class: 'muted small' }, 'Le spese vengono create automaticamente nel giorno indicato. Una ricorrenza ripresa dopo una pausa riparte da oggi.'));
}
