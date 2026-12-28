/** Creator-Filter aus der Adresse (OM-Account-ID). Alles andere, z. B. „abc“, zählt als „kein Filter“, statt die Abfrage scheitern zu lassen. */
export function accountParam(value: string | undefined): number | null {
  const id = Number(value);
  return value && Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Link mit geänderten Suchparametern; leere Werte fallen weg.
export function hrefWith(base: string, params: Record<string, string | undefined>, patch: Record<string, string | undefined>) {
  const merged = { ...params, ...patch };
  const query = new URLSearchParams(Object.entries(merged).filter(([, v]) => v) as [string, string][]).toString();
  return query ? `${base}?${query}` : base;
}
