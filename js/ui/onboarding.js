// First run (no firstRunDone): configure sync now, or use the app locally and pick who you are.
import { h, clear } from './dom.js';
import { guardedWrite } from './expense-form.js';
import { DEFAULT_USERS } from '../config.js';

export function renderOnboarding(app) {
  const root = h('section', { class: 'onboarding' });

  const welcome = () => {
    clear(root).append(
      h('img', { src: 'icons/icon-192.png', alt: '' }),
      h('h2', null, 'Spese Famiglia'),
      h('p', null, 'Tieni traccia delle spese di casa in due, anche senza connessione. I dati si sincronizzano su Google Sheets.'),
      h('div', { class: 'choices' },
        h('button', { type: 'button', class: 'primary', onClick: () => app.navigate('#/impostazioni') }, 'Configura sincronizzazione'),
        h('button', { type: 'button', onClick: whoAreYou }, 'Usa solo sul telefono per ora')));
  };

  const choose = async (id) => {
    const done = await guardedWrite(() => app.repo.seedLocal(id));
    if (done === null) return;
    await app.reload();
    app.navigate('#/home');
  };

  function whoAreYou() {
    clear(root).append(
      h('h2', null, 'Chi sei?'),
      h('p', null, 'Potrai cambiare i nomi in Impostazioni.'),
      h('div', { class: 'choices' },
        DEFAULT_USERS.map((u) => h('button', { type: 'button', class: 'primary', onClick: () => choose(u.id) }, u.nome)),
        h('button', { type: 'button', class: 'link', onClick: welcome }, 'Indietro')));
  }

  welcome();
  return root;
}
