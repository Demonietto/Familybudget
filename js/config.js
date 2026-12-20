// Shared constants. No DOM access: imported by Node tests too.

export const APP_VERSION = '1.1.10';

// Must stay identical to DEFAULT_CATEGORIES in apps-script/Code.gs.
export const DEFAULT_CATEGORIES = [
  { id: 'spesa', nome: 'Spesa alimentare', icona: 'cart', colore: '#4CAF50', ordine: 1, attiva: true },
  { id: 'casa', nome: 'Casa', icona: 'home', colore: '#8D6E63', ordine: 2, attiva: true },
  { id: 'bollette', nome: 'Bollette', icona: 'bolt', colore: '#FFC107', ordine: 3, attiva: true },
  { id: 'auto', nome: 'Auto', icona: 'car', colore: '#2196F3', ordine: 4, attiva: true },
  { id: 'trasporti', nome: 'Trasporti', icona: 'bus', colore: '#00BCD4', ordine: 5, attiva: true },
  { id: 'ristoranti', nome: 'Ristoranti e bar', icona: 'cup', colore: '#FF7043', ordine: 6, attiva: true },
  { id: 'salute', nome: 'Salute', icona: 'heart', colore: '#E53935', ordine: 7, attiva: true },
  { id: 'famiglia', nome: 'Figli/Famiglia', icona: 'family', colore: '#AB47BC', ordine: 8, attiva: true },
  { id: 'tempo-libero', nome: 'Tempo libero e viaggi', icona: 'plane', colore: '#EC407A', ordine: 9, attiva: true },
  { id: 'shopping', nome: 'Shopping/Abbigliamento', icona: 'bag', colore: '#7E57C2', ordine: 10, attiva: true },
  { id: 'cura-persona', nome: 'Cura persona', icona: 'spa', colore: '#F06292', ordine: 11, attiva: true },
  { id: 'regali', nome: 'Regali', icona: 'gift', colore: '#FF5252', ordine: 12, attiva: true },
  { id: 'abbonamenti', nome: 'Abbonamenti', icona: 'repeat', colore: '#5C6BC0', ordine: 13, attiva: true },
  { id: 'tasse', nome: 'Tasse e assicurazioni', icona: 'shield', colore: '#78909C', ordine: 14, attiva: true },
  { id: 'animali', nome: 'Animali', icona: 'paw', colore: '#C0CA33', ordine: 15, attiva: true },
  { id: 'altro', nome: 'Altro', icona: 'dots', colore: '#9E9E9E', ordine: 16, attiva: true },
];

export const DEFAULT_USERS = [
  { id: 'p1', nome: 'Persona 1', email: '', attivo: true },
  { id: 'p2', nome: 'Persona 2', email: '', attivo: true },
];

// Must stay identical to DEFAULT_SUBCATEGORIES in apps-script/Code.gs.
export const DEFAULT_SUBCATEGORIES = [
  { id: 'casa-affitto', categoria: 'casa', nome: 'Affitto', ordine: 1, attiva: true },
  { id: 'casa-altro', categoria: 'casa', nome: 'Altro', ordine: 2, attiva: true },
  { id: 'bollette-luce', categoria: 'bollette', nome: 'Luce', ordine: 1, attiva: true },
  { id: 'bollette-gas', categoria: 'bollette', nome: 'Gas', ordine: 2, attiva: true },
  { id: 'bollette-wifi', categoria: 'bollette', nome: 'Wifi', ordine: 3, attiva: true },
];

// Display names (synced through the "Impostazioni" sheet). Ids p1/p2/carta never change.
export const DEFAULT_NAMES = { p1: 'Persona 1', p2: 'Persona 2', carta: 'Carta' };
export const SETTING_KEYS = { p1: 'nome_p1', p2: 'nome_p2', carta: 'nome_carta' };
export const NAME_MAX = 30;
// Categories switched on/off or added from the app are stored as settings, so they sync
// through the "Impostazioni" sheet. Keys: cat_attiva_<id> = si | no, cat_nuova_<id> = nome|icona|#RRGGBB.
export const CAT_ACTIVE_PREFIX = 'cat_attiva_';
export const CAT_NEW_PREFIX = 'cat_nuova_';
export const CATEGORY_NAME_MAX = 30;
export const CATEGORY_ICONS = ['cart', 'home', 'bolt', 'car', 'bus', 'cup', 'heart', 'family', 'plane', 'bag', 'spa', 'gift', 'repeat', 'shield', 'paw', 'dots'];
export const CATEGORY_COLORS = ['#26A69A', '#FF9800', '#8BC34A', '#03A9F4', '#9C27B0', '#E91E63', '#FFEB3B', '#607D8B', '#3F51B5', '#FF5722', '#009688', '#795548'];
export const SUBCATEGORY_MAX = 40;
// Minimum server schema that stores subcategories and names (config.schema).
export const SERVER_SCHEMA = 2;

export const MAX_PUSH_ROWS = 500;
export const MAX_AMOUNT_EUR = 1000000;
export const NOTE_MAX = 200;
export const DESC_MAX = 80;
export const CATEGORY_MAX = 40;
export const INTERVALS = [1, 2, 3, 6, 12];
export const SYNC_LOOP_MAX = 10;
export const SYNC_LOG_MAX = 50;
