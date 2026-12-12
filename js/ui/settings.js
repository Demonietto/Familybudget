// #/impostazioni: script URL + Verifica, Google sign-in, sync status and log, yearly
// sheets (Collega foglio / Crea foglio), Sincronizza ora, Esci, Cancella dati locali.
import { h, openSheet } from './dom.js';
import { icon } from './icons.js';
import { showToast } from './toast.js';
import { CHROME_HINT, disableAutoSelect, mountSignIn } from '../auth.js';
import { categoryDot, errorSlots, field, guardedWrite, showError } from './expense-form.js';
import {
  APP_VERSION, CATEGORY_COLORS, CATEGORY_ICONS, CATEGORY_NAME_MAX, NAME_MAX,
} from '../config.js';
import { validateScriptUrl } from '../domain/validate.js';
import { userName } from '../store.js';

/** Text of the header sync chip for a SyncEngine status. */
export function syncLabel(st) {
  if (!st) return 'Solo locale';
  switch (st.state) {
    case 'synced': return '✓ sincronizzato';
    case 'pending': return `↻ ${st.pending} in attesa`;
    case 'error': return '⚠ errore';
    case 'auth': return '⚠ Accedi di nuovo';
    default: return 'Solo locale';
  }
}

export function formatDateTime(iso) {
  if (!iso) return 'mai';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'mai';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const kv = (label, value) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, label), h('span', null, value));

function statusBlock(st, log) {
  const s = st || { state: 'local', pending: 0, lastSync: null, lastError: null };
  return h('div', null,
    kv('Stato', syncLabel(s)),
    kv('Ultima sincronizzazione', formatDateTime(s.lastSync)),
    kv('Modifiche in attesa', String(s.pending)),
    s.lastError ? kv('Ultimo errore', s.lastError.message || s.lastError.code) : null,
    log.length
      ? h('details', null, h('summary', { class: 'muted small' }, 'Registro recente'),
        h('div', { class: 'log' }, log.slice(-10).reverse().map((e) => h('div', null, `${formatDateTime(e.time)} ${e.code} ${e.message}`))))
      : null);
}

export async function renderSettings(app) {
  const { db, engine } = app;
  const [scriptUrl, clientId, token, log] = await Promise.all([
    db.getMeta('scriptUrl'), db.getMeta('clientId'), db.getMeta('token'), db.getMeta('syncLog'),
  ]);
  const { state } = app.store;

  // --- Nomi (also in "solo locale") ------------------------------------------
  const names = state.names || {};
  const nameErrors = errorSlots(['nome_p1', 'nome_p2', 'nome_carta', '_general']);
  const nameInput = (id) => h('input', { type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', value: names[id] || '' });
  const nameInputs = { p1: nameInput('p1'), p2: nameInput('p2'), carta: nameInput('carta') };
  const saveNamesBtn = h('button', {
    type: 'button',
    class: 'primary',
    onClick: async () => {
      saveNamesBtn.disabled = true;
      const res = await guardedWrite(() => app.repo.saveNames({
        p1: nameInputs.p1.value, p2: nameInputs.p2.value, carta: nameInputs.carta.value,
      }));
      saveNamesBtn.disabled = false;
      if (!res) return;
      if (!res.ok) {
        showError(nameErrors, res.error);
        return;
      }
      showError(nameErrors, null);
      showToast('Nomi salvati');
      await app.changed();
    },
  }, 'Salva nomi');

  // --- Categorie (also in "solo locale") -------------------------------------
  const catList = h('div', { class: 'cat-manage' });
  const catMsg = h('div', { class: 'field-error' });

  function drawCategories() {
    const cats = app.store.state.categories || [];
    catList.replaceChildren(...cats.map((c) => {
      const on = c.attiva !== false;
      return h('div', { class: 'cat-manage-row' },
        categoryDot(c, { lit: on, cls: 'cat-circle small' }),
        h('span', { class: on ? 'cat-manage-name' : 'cat-manage-name off' }, c.nome),
        h('button', {
          type: 'button',
          class: 'switch',
          role: 'switch',
          'aria-checked': String(on),
          'aria-label': `${c.nome}: ${on ? 'attiva' : 'disattivata'}`,
          onClick: async () => {
            catMsg.textContent = '';
            const res = await guardedWrite(() => app.repo.setCategoryActive(c.id, !on));
            if (!res) return;
            if (!res.ok) {
              catMsg.textContent = res.error.message;
              return;
            }
            await app.reload();
            drawCategories();
            app.syncNow();
          },
        }));
    }));
  }
  drawCategories();

  function openAddCategory() {
    let color = CATEGORY_COLORS[0];
    let iconName = CATEGORY_ICONS[0];
    const nameInputEl = h('input', { type: 'text', maxlength: String(CATEGORY_NAME_MAX), autocomplete: 'off', placeholder: 'Per esempio Palestra' });
    const err = h('div', { class: 'field-error' });
    const swatches = CATEGORY_COLORS.map((col) => h('button', {
      type: 'button',
      class: 'swatch',
      style: { background: col },
      'aria-label': `Colore ${col}`,
      'aria-pressed': String(col === color),
      onClick: () => { color = col; paint(); },
    }));
    const iconBtns = CATEGORY_ICONS.map((name) => h('button', {
      type: 'button',
      class: 'icon-opt',
      'aria-label': `Icona ${name}`,
      'aria-pressed': String(name === iconName),
      onClick: () => { iconName = name; paint(); },
    }, icon(name)));
    const preview = h('div', { class: 'cat-preview' });
    function paint() {
      swatches.forEach((b, i) => b.setAttribute('aria-pressed', String(CATEGORY_COLORS[i] === color)));
      iconBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(CATEGORY_ICONS[i] === iconName)));
      preview.replaceChildren(
        categoryDot({ icona: iconName, colore: color }, { cls: 'cat-circle small' }),
        h('span', null, nameInputEl.value.trim() || 'Nuova categoria'));
    }
    nameInputEl.addEventListener('input', paint);
    openSheet('Nuova categoria', (close) => {
      const save = h('button', {
        type: 'button',
        class: 'primary',
        onClick: async () => {
          save.disabled = true;
          const res = await guardedWrite(() => app.repo.addCategory({ nome: nameInputEl.value, icona: iconName, colore: color }));
          save.disabled = false;
          if (!res) return;
          if (!res.ok) {
            err.textContent = res.error.message;
            return;
          }
          close();
          await app.reload();
          drawCategories();
          showToast('Categoria aggiunta');
          app.syncNow();
        },
      }, 'Aggiungi');
      paint();
      return h('div', null,
        field('Nome', nameInputEl, err),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Colore'), h('div', { class: 'swatches' }, swatches)),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Icona'), h('div', { class: 'icon-pick' }, iconBtns)),
        preview,
        h('div', { class: 'actions' }, save));
    });
  }

  // --- Sincronizzazione ----------------------------------------------------
  const urlInput = h('input', {
    type: 'url', inputmode: 'url', autocomplete: 'off', spellcheck: 'false',
    placeholder: 'https://script.google.com/macros/s/…/exec', value: scriptUrl || '',
  });
  const urlMsg = h('div', { class: 'field-error' });
  const verify = h('button', {
    type: 'button',
    onClick: async () => {
      const url = urlInput.value.trim();
      const invalid = validateScriptUrl(url);
      if (invalid) {
        urlMsg.textContent = invalid.message;
        return;
      }
      urlMsg.textContent = '';
      verify.disabled = true;
      verify.textContent = 'Verifica in corso…';
      try {
        const health = await app.api.health(url);
        await db.setMeta('scriptUrl', url);
        await db.setMeta('clientId', health.clientId || '');
        showToast('Connessione riuscita');
        await app.render();
      } catch (err) {
        urlMsg.textContent = (err && err.message) || 'Verifica non riuscita';
        verify.disabled = false;
        verify.textContent = 'Verifica';
      }
    },
  }, 'Verifica');

  const account = h('div', { class: 'stack' });
  if (token) {
    account.append(
      h('div', null, `Accesso effettuato come ${userName(state.currentUserId)}`),
      h('button', {
        type: 'button',
        class: 'danger',
        onClick: async () => {
          if (!window.confirm('Uscire da questo telefono? I dati locali restano, la sincronizzazione si ferma.')) return;
          await engine.logout();
          await db.setMeta('signedOut', true);
          disableAutoSelect();
          await app.reload();
          await app.render();
        },
      }, 'Esci'));
  } else if (scriptUrl && clientId) {
    const button = h('div');
    const msg = h('div', { class: 'field-error' });
    const hint = h('p', { class: 'muted small' });
    account.append(h('div', { class: 'muted small' }, 'Accedi con Google per sincronizzare:'), button, msg, hint);
    mountSignIn(button, {
      clientId,
      engine,
      onDone: async (user) => {
        await db.deleteMeta('signedOut');
        await app.reload();
        showToast(`Accesso effettuato: ${userName(user.id)}`);
        await app.afterConfig();
      },
      onError: (message) => { msg.textContent = message; },
      onSlow: () => { hint.textContent = CHROME_HINT; },
    });
  } else if (scriptUrl) {
    account.append(h('div', { class: 'field-error' }, 'Client ID mancante: imposta GOOGLE_CLIENT_ID nelle proprietà dello script e premi di nuovo Verifica.'));
  } else {
    account.append(h('p', { class: 'muted small' }, 'Incolla l\'URL della web app di Apps Script e premi Verifica.'));
  }

  // --- Stato ----------------------------------------------------------------
  const status = h('div', null, statusBlock(state.syncStatus, log || []));
  app.viewSubscribe(async (st, keys) => {
    if (!keys.includes('syncStatus')) return;
    const fresh = (await db.getMeta('syncLog')) || [];
    status.replaceChildren(statusBlock(st.syncStatus, fresh));
  });
  const syncBtn = h('button', {
    type: 'button',
    class: 'primary',
    disabled: !token,
    onClick: async () => {
      syncBtn.disabled = true;
      engine.resetBackoff();
      await app.syncNow();
      syncBtn.disabled = false;
    },
  }, 'Sincronizza ora');

  // --- Anni ----------------------------------------------------------------
  const years = state.years || [];
  const yearInput = h('input', { type: 'number', inputmode: 'numeric', min: '2000', max: '2100', value: state.month.slice(0, 4) });
  const sheetInput = h('input', { type: 'url', autocomplete: 'off', placeholder: 'URL del foglio Google esistente' });
  const yearMsg = h('div', { class: 'field-error' });
  const yearAction = async (fn, okText) => {
    const anno = Number(yearInput.value);
    if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) {
      yearMsg.textContent = 'Anno non valido';
      return;
    }
    yearMsg.textContent = '';
    try {
      await fn(anno);
      showToast(okText);
      await app.afterConfig();
    } catch (err) {
      yearMsg.textContent = (err && err.message) || 'Operazione non riuscita';
    }
  };
  const linkBtn = h('button', {
    type: 'button',
    disabled: !token,
    onClick: () => {
      const url = sheetInput.value.trim();
      if (!url) {
        yearMsg.textContent = 'Incolla l\'URL del foglio';
        return;
      }
      yearAction((anno) => engine.linkYear(anno, url), 'Foglio collegato');
    },
  }, 'Collega foglio');
  const createBtn = h('button', {
    type: 'button',
    disabled: !token,
    onClick: () => yearAction((anno) => engine.createYear(anno), 'Foglio creato'),
  }, 'Crea foglio');

  return h('section', null,
    h('h2', { class: 'screen-title' }, 'Impostazioni'),
    h('div', { class: 'card' },
      h('h3', null, 'Nomi'),
      field('Persona 1', nameInputs.p1, nameErrors.nome_p1),
      field('Persona 2', nameInputs.p2, nameErrors.nome_p2),
      field('Carta comune', nameInputs.carta, nameErrors.nome_carta),
      nameErrors._general,
      h('div', { class: 'actions' }, saveNamesBtn)),
    h('div', { class: 'card' },
      h('h3', null, 'Categorie'),
      h('p', { class: 'muted small' }, 'Attiva o disattiva le categorie. Quelle disattivate non si possono più scegliere, ma le spese già inserite restano.'),
      catList,
      catMsg,
      h('div', { class: 'actions' }, h('button', { type: 'button', onClick: openAddCategory }, 'Aggiungi categoria'))),
    h('div', { class: 'card' },
      h('h3', null, 'Sincronizzazione con Google Sheets'),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'URL della web app'), urlInput, urlMsg),
      h('div', { class: 'actions' }, verify),
      h('div', { style: { marginTop: '14px' } }, account)),
    h('div', { class: 'card' },
      h('h3', null, 'Stato'),
      status,
      h('div', { class: 'actions' }, syncBtn)),
    h('div', { class: 'card' },
      h('h3', null, 'Fogli per anno'),
      years.length
        ? years.map((y) => kv(String(y.anno), y.error
          ? h('span', { class: 'field-error' }, 'Foglio non accessibile')
          : (y.url ? h('a', { href: y.url, target: '_blank', rel: 'noopener noreferrer' }, 'Apri foglio') : 'collegato')))
        : h('p', { class: 'muted small' }, token ? 'Nessun anno configurato.' : 'Accedi per vedere i fogli.'),
      h('div', { class: 'field', style: { marginTop: '10px' } }, h('span', { class: 'field-label' }, 'Anno'), yearInput),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Foglio esistente (facoltativo)'), sheetInput, yearMsg),
      h('div', { class: 'actions' }, linkBtn, createBtn)),
    h('div', { class: 'card' },
      h('h3', null, 'Questo telefono'),
      kv('Utente', userName(state.currentUserId) || '—'),
      kv('Versione', APP_VERSION),
      h('div', { class: 'actions' }, h('button', {
        type: 'button',
        class: 'danger',
        onClick: async () => {
          if (!window.confirm('Cancellare tutti i dati su questo telefono? Le modifiche non sincronizzate andranno perse.')) return;
          await app.repo.clearAll();
          window.location.hash = '#/home';
          window.location.reload();
        },
      }, 'Cancella dati locali'))));
}
