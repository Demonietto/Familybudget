// DOM helpers. Text is only ever set through text nodes / textContent, so user data
// (notes, category names from the sheet) can never be parsed as markup.
const SVG_NS = 'http://www.w3.org/2000/svg';

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

function applyProps(el, props, isSvg) {
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key === 'text') el.textContent = String(value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (!isSvg && (key === 'value' || key === 'checked' || key === 'disabled')) el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
}

/** h('div', {class:'x', onClick: fn}, 'text', child) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  applyProps(el, props, false);
  append(el, children);
  return el;
}

/** SVG element: s('circle', {cx: 50, ...}) */
export function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  applyProps(el, attrs, true);
  append(el, children);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

let openSheets = 0;

/**
 * Bottom sheet. content may be an element or a function (close) => element.
 * Returns {close, el}. Tapping the backdrop or pressing Escape closes it.
 */
export function openSheet(title, content, { onClose } = {}) {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    openSheets -= 1;
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (onClose) onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const body = typeof content === 'function' ? content(close) : content;
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-handle' }),
    title ? h('h2', { class: 'sheet-title' }, title) : null,
    body);
  const backdrop = h('div', { class: 'sheet-backdrop', onClick: (e) => { if (e.target === backdrop) close(); } }, sheet);
  document.addEventListener('keydown', onKey);
  document.body.append(backdrop);
  openSheets += 1;
  return { close, el: sheet };
}

export const isSheetOpen = () => openSheets > 0;

let screenSeq = 0;

/**
 * Full-screen overlay above the nav. Pushes a history entry so the Android back button
 * (popstate) closes it; Escape closes it too, unless a sheet is open on top of it.
 * content may be an element or a function (close) => element. Returns {close, el}.
 */
export function openScreen(content, { onClose, label } = {}) {
  const token = `screen-${++screenSeq}`;
  let closed = false;
  const finish = (fromHistory) => {
    if (closed) return;
    closed = true;
    window.removeEventListener('popstate', onPop);
    document.removeEventListener('keydown', onKey);
    el.remove();
    // Our entry is still current: drop it. The resulting popstate finds no listener.
    if (!fromHistory && history.state && history.state.overlay === token) history.back();
    if (onClose) onClose();
  };
  const close = () => finish(false);
  const onPop = () => finish(true);
  const onKey = (e) => { if (e.key === 'Escape' && !isSheetOpen()) close(); };
  const body = typeof content === 'function' ? content(close) : content;
  const el = h('div', { class: 'screen-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': label || null }, body);
  history.pushState({ overlay: token }, '');
  window.addEventListener('popstate', onPop);
  document.addEventListener('keydown', onKey);
  document.body.append(el);
  return { close, el };
}
