// Link mit geänderten Suchparametern; leere Werte fallen weg.
export function hrefWith(base: string, params: Record<string, string | undefined>, patch: Record<string, string | undefined>) {
  const merged = { ...params, ...patch };
  const query = new URLSearchParams(Object.entries(merged).filter(([, v]) => v) as [string, string][]).toString();
  return query ? `${base}?${query}` : base;
}
