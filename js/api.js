// Apps Script client. Every call is a CORS "simple" request (text/plain POST, no custom
// headers) so no preflight is needed. fetch is injected for tests.
export class ApiError extends Error {
  constructor(code, message, retryable = false) {
    super(message || code);
    this.name = 'ApiError';
    this.code = code;
    this.retryable = retryable;
  }
}

const SERVER_RETRYABLE = new Set(['BUSY', 'SERVER_ERROR']);

export const MESSAGES = {
  NETWORK: 'Connessione non disponibile',
  TIMEOUT: 'Il server non risponde (timeout)',
  BAD_RESPONSE: 'Risposta non valida: controlla URL e che il deploy sia \'Chiunque\'',
  DEPLOY_ACCESS: 'Il deploy richiede login: imposta \'Chi può accedere: Chiunque\'',
  NO_URL: 'Sincronizzazione non configurata',
};

const clientError = (code, retryable) => new ApiError(code, MESSAGES[code], retryable);

function isGoogleLogin(url) {
  try {
    return new URL(url).hostname === 'accounts.google.com';
  } catch {
    return false;
  }
}

export function createApi({ fetch = (...args) => globalThis.fetch(...args), getUrl, timeoutMs = 30000 } = {}) {
  async function send(url, init) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    let text;
    try {
      const res = await fetch(url, {
        ...init, redirect: 'follow', credentials: 'omit', cache: 'no-store', signal: controller.signal,
      });
      if (isGoogleLogin(res.url)) throw clientError('DEPLOY_ACCESS', false);
      text = await res.text();
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw clientError(timedOut ? 'TIMEOUT' : 'NETWORK', true);
    } finally {
      clearTimeout(timer);
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw clientError('BAD_RESPONSE', true);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw clientError('BAD_RESPONSE', true);
    if (body.ok === false) {
      const code = (body.error && body.error.code) || 'SERVER_ERROR';
      throw new ApiError(code, (body.error && body.error.message) || code, SERVER_RETRYABLE.has(code));
    }
    if (body.ok !== true) throw clientError('BAD_RESPONSE', true);
    return body;
  }

  return {
    async call(action, payload = {}) {
      const url = await getUrl();
      if (!url) throw clientError('NO_URL', false);
      return send(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...payload, action }),
      });
    },

    async health(url) {
      const body = await send(`${url}${url.includes('?') ? '&' : '?'}action=health`, { method: 'GET' });
      if (body.app !== 'spese-famiglia') throw clientError('BAD_RESPONSE', true);
      return body;
    },
  };
}
