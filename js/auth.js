// Google Identity Services sign-in. The GIS script is loaded only when online and is
// never cached by the service worker. The ID token is exchanged for the per-device
// token by SyncEngine.login (design D unchanged: the script verifies the token).
// User requirement: use the Google account already active in Chrome without a manual
// step when possible. So One Tap runs with auto_select (returning users are signed in
// silently) and the "Accedi con Google" button stays as the fallback.
import { todayLocal } from './domain/dates.js';

const GIS_SRC = 'https://accounts.google.com/gsi/client';
export const OFFLINE_MESSAGE = 'Serve la connessione per accedere';
export const CHROME_HINT = 'L\'accesso non si è completato? Apri questo indirizzo in Chrome, accedi da lì e poi riapri l\'app installata.';
const SLOW_MS = 60000;

let gisPromise = null;
let initializedFor = null;
let onCredential = null;

export function deviceName() {
  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || 'Android';
  return `${platform} ${todayLocal()}`;
}

const gis = () => (window.google && window.google.accounts && window.google.accounts.id ? window.google : null);

export function loadGis() {
  if (gis()) return Promise.resolve(gis());
  if (!navigator.onLine) return Promise.reject(new Error(OFFLINE_MESSAGE));
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GIS_SRC;
      script.async = true;
      script.onload = () => (gis() ? resolve(gis()) : reject(new Error(OFFLINE_MESSAGE)));
      script.onerror = () => {
        gisPromise = null;
        script.remove();
        reject(new Error(OFFLINE_MESSAGE));
      };
      document.head.append(script);
    });
  }
  return gisPromise;
}

/** One initialize per client id; the latest caller's handlers receive the credential. */
function init(google, clientId) {
  if (initializedFor === clientId) return;
  google.accounts.id.initialize({
    client_id: clientId,
    ux_mode: 'popup',
    auto_select: true,
    itp_support: true,
    use_fedcm_for_prompt: true,
    cancel_on_tap_outside: false,
    callback: (response) => {
      if (onCredential) onCredential(response.credential);
    },
  });
  initializedFor = clientId;
}

function handle({ engine, onDone, onError = () => {}, before = () => {} }) {
  onCredential = async (credential) => {
    before();
    try {
      const user = await engine.login(credential, deviceName());
      onDone(user);
    } catch (err) {
      onError((err && err.message) || 'Accesso non riuscito');
    }
  };
}

/**
 * Silent sign-in with the Google account active in Chrome (One Tap, auto_select).
 * Resolves false when GIS cannot be loaded (offline); otherwise the prompt is shown and
 * onDone(user) runs if Google returns a credential.
 */
export async function trySilentSignIn({ clientId, engine, onDone, onError }) {
  let google;
  try {
    google = await loadGis();
  } catch {
    return false;
  }
  init(google, clientId);
  handle({ engine, onDone, onError });
  google.accounts.id.prompt();
  return true;
}

/**
 * Renders the "Accedi con Google" button into container and also offers One Tap.
 * onDone(user) after a successful login, onError(message), onSlow() if no callback
 * arrives within 60 s of tapping the button (installed PWA popup issue).
 */
export async function mountSignIn(container, { clientId, engine, onDone, onError, onSlow }) {
  let google;
  try {
    google = await loadGis();
  } catch (err) {
    console.warn('GIS non disponibile', err);
    onError(OFFLINE_MESSAGE);
    return;
  }
  let slowTimer = null;
  init(google, clientId);
  handle({ engine, onDone, onError, before: () => clearTimeout(slowTimer) });
  google.accounts.id.renderButton(container, {
    type: 'standard',
    theme: 'filled_black',
    size: 'large',
    text: 'signin_with',
    shape: 'pill',
    locale: 'it',
    click_listener: () => {
      clearTimeout(slowTimer);
      slowTimer = setTimeout(onSlow, SLOW_MS);
    },
  });
  google.accounts.id.prompt();
}

/** After "Esci": stop Google from signing this browser back in automatically. */
export function disableAutoSelect() {
  const google = gis();
  if (google) google.accounts.id.disableAutoSelect();
}
