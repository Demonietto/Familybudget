// Last-write-wins. Duplicated as isNewer_ in apps-script/Code.gs with identical FIELDS.

export const FIELDS = {
  movimenti: ['id', 'data', 'importo', 'categoria', 'sottocategoria', 'nota', 'utente', 'metodo_pagamento', 'ripartizione', 'ricorrenza_id', 'updated_at', 'eliminato'],
  ricorrenze: ['id', 'descrizione', 'importo', 'categoria', 'metodo_pagamento', 'ripartizione', 'utente', 'intervallo_mesi', 'giorno', 'data_inizio', 'data_fine', 'attiva', 'updated_at', 'eliminato'],
  budget: ['categoria', 'importo_mensile', 'updated_at', 'eliminato'],
  impostazioni: ['chiave', 'valore', 'updated_at', 'eliminato'],
};

export function canonical(row, fields) {
  return JSON.stringify(fields.map((f) => row[f]));
}

export function isNewer(a, b, fields) {
  if (a.updated_at > b.updated_at) return true;
  if (a.updated_at < b.updated_at) return false;
  return canonical(a, fields) > canonical(b, fields);
}
