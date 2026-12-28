/** Je Schlüssel nur der letzte Eintrag; die Reihenfolge bleibt. */
export function uniqueBy<T>(rows: T[], keyOf: (row: T) => string): T[] {
  return [...new Map(rows.map(row => [keyOf(row), row])).values()];
}
