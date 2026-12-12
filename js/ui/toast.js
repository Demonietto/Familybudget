// One toast at a time, above the bottom nav, with an optional action ("Annulla").
import { h } from './dom.js';

let host = null;
let current = null;

function dismiss() {
  if (!current) return;
  clearTimeout(current.timer);
  current.el.remove();
  current = null;
}

/** showToast('Spesa eliminata', {action: {label: 'Annulla', onClick}, duration: 5000}) */
export function showToast(message, { action = null, duration = 3000 } = {}) {
  if (!host) {
    host = h('div', { class: 'toast-host', role: 'status', 'aria-live': 'polite' });
    document.body.append(host);
  }
  dismiss();
  const el = h('div', { class: 'toast' },
    h('span', null, message),
    action ? h('button', {
      type: 'button',
      onClick: () => {
        dismiss();
        action.onClick();
      },
    }, action.label) : null);
  host.append(el);
  current = { el, timer: setTimeout(dismiss, duration) };
}
