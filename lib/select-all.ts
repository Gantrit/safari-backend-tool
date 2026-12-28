// Supabase liefert höchstens 1000 Zeilen pro Abfrage; hier werden alle Seiten geladen. Reine Logik (Tests in tests/select-all.test.ts).

const PAGE = 1000;
/** Nach der ersten vollen Seite laufen so viele Abfragen gleichzeitig. */
const PARALLEL = 4;
const MAX_ROWS = 300_000;

type Page = { data: unknown[] | null; error: { message: string } | null };
type Query = { order(column: string): Query; range(from: number, to: number): PromiseLike<Page> };

/**
 * Alle Zeilen einer Abfrage. `key`: Spalten, die eine Zeile eindeutig machen (Primärschlüssel). Sie werden als letzte Sortierung angehängt,
 * denn ohne eindeutige Reihenfolge darf Postgres Zeilen zwischen zwei Seiten vertauschen: Dann fehlen einige und andere zählen doppelt.
 */
export async function selectAll<T>(build: () => unknown, key: [string, ...string[]]): Promise<T[]> {
  const load = async (from: number) => {
    // Der Supabase-Builder ist zu tief generisch, um ihn hier zu beschreiben; gebraucht werden nur order und range.
    const query = key.reduce((q, column) => q.order(column), build() as Query);
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    return (data ?? []) as T[];
  };
  const pages = [await load(0)];
  while (pages[pages.length - 1].length === PAGE) {
    const from = pages.length * PAGE;
    // Lieber ein sichtbarer Fehler als still zu kleine Summen.
    if (from >= MAX_ROWS) throw new Error(`More than ${MAX_ROWS} rows, please choose a shorter period`);
    pages.push(...await Promise.all(Array.from({ length: PARALLEL }, (_, i) => load(from + i * PAGE))));
  }
  return pages.flat();
}
