// Der Supabase-Gateway tauscht den Secret Key gegen ein kurzlebiges Token. Vereinzelt lehnt die Datenbank ein frisches Token ab
// (401, PGRST303), obwohl der Schlüssel stimmt; so brach am 28.12.2026 ein ganzer Cron-Lauf ab. Die Anfrage wurde dann nicht
// ausgeführt, eine Wiederholung ist auch beim Schreiben sicher.
export function retryTokenRejection(base: typeof fetch = fetch, waits = [500, 1500, 3000]): typeof fetch {
  return async (input, init) => {
    for (let attempt = 0; ; attempt++) {
      const response = await base(input, init);
      if (response.status !== 401 || attempt >= waits.length) return response;
      const rejected = response.headers.get('proxy-status')?.includes('PGRST303') || (await response.clone().text()).includes('PGRST303');
      if (!rejected) return response;
      await new Promise(resolve => setTimeout(resolve, waits[attempt]));
    }
  };
}
