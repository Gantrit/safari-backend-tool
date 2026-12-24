import { requirePage } from '@/components/app-shell';
import { EntryList, ScriptList, WordCheck } from '@/components/scripts';
import { FilterLinks } from '@/components/filters';
import { NavLink } from '@/components/nav-pending';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/i18n-server';
import { scriptsDict, type Tab } from '@/lib/i18n-scripts';
import { hrefWith } from '@/lib/url';
import { CATEGORIES, isCategory, isEntryKind, isLanguage, LANGUAGES, matchesQuery, type Entry, type Script } from '@/lib/scripts';

export const dynamic = 'force-dynamic';

const TABS: Tab[] = ['scripts', 'reply', 'guide', 'word'];

// Scripts-Modul: Verkaufs-Scripts zum Kopieren, Antworten auf Einwände, Leitfaden und Wort-Check. Pflegen kann nur der Admin.
export default async function Scripts({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [member, t, params] = await Promise.all([requirePage('scripts'), getT(), searchParams]);
  const S = scriptsDict(t.lang);
  const isAdmin = member.role === 'admin';
  const tab: Tab = isEntryKind(params.tab) ? params.tab : 'scripts';
  const q = (params.q ?? '').trim().slice(0, 100);
  const cat = isCategory(params.cat) ? params.cat : '';
  const lang = isLanguage(params.l) ? params.l : '';

  const db = await createClient();
  const [scriptRes, entryRes, rosterRes] = await Promise.all([
    db.from('bt_scripts').select('id, title, category, creator_slug, language, setting, steps, sort, active').order('sort').order('title'),
    db.from('bt_script_entries').select('id, kind, title, body, language, sort, active').order('sort').order('title'),
    db.from('bt_creator_roster').select('slug, name, active').order('sort'),
  ]);
  const error = scriptRes.error ?? entryRes.error ?? rosterRes.error;
  if (error) throw new Error(error.message);
  // Ausgeblendetes sieht nur der Admin (auch per RLS).
  const scripts = ((scriptRes.data ?? []) as Script[]).filter(s => isAdmin || s.active);
  const entries = ((entryRes.data ?? []) as Entry[]).filter(e => isAdmin || e.active);
  const roster = (rosterRes.data ?? []) as { slug: string; name: string; active: boolean }[];
  const used = new Set(scripts.map(s => s.creator_slug));
  const creatorOptions = roster.filter(c => used.has(c.slug));
  const creator = creatorOptions.some(c => c.slug === params.c) ? params.c! : '';
  const words = entries.filter(e => e.kind === 'word' && e.active);

  // Ein Creator-Filter zeigt auch die Scripts, die für alle gelten.
  const shownScripts = scripts.filter(s => (!cat || s.category === cat) && (!lang || s.language === lang) && (!creator || !s.creator_slug || s.creator_slug === creator)
    && matchesQuery(q, [s.title, s.setting, ...s.steps.flatMap(x => [x.message, x.media])]));
  const inTab = entries.filter(e => e.kind === tab);
  const shownEntries = inTab.filter(e => (!lang || e.language === lang) && matchesQuery(q, [e.title, e.body]));

  const base = { tab: tab === 'scripts' ? undefined : tab, cat: tab === 'scripts' ? cat || undefined : undefined, c: tab === 'scripts' ? creator || undefined : undefined, l: lang || undefined, q: q || undefined };
  const languages = LANGUAGES.filter(l => (tab === 'scripts' ? scripts : inTab).some(x => x.language === l));
  const total = tab === 'scripts' ? scripts.length : inTab.length;
  const shown = tab === 'scripts' ? shownScripts.length : shownEntries.length;

  return <>
    <div className="page-head">
      <div><h1>{S.title}</h1><p className="muted small">{S.intro}</p></div>
      <form action="/scripts" method="get" className="note-search" role="search">
        {(['tab', 'cat', 'c', 'l'] as const).map(k => base[k] && <input key={k} type="hidden" name={k} value={base[k]} />)}
        <input key={q} type="search" name="q" defaultValue={q} aria-label={S.search} placeholder={S.search} maxLength={100} />
        <button className="btn small">{S.searchBtn}</button>
        {q && <NavLink className="link-btn small" href={hrefWith('/scripts', base, { q: undefined })}>{S.clear}</NavLink>}
      </form>
    </div>
    <div className="filters" id="script-tabs"><FilterLinks base="/scripts" param="tab" current={tab === 'scripts' ? '' : tab} params={{}}
      options={TABS.map(k => ({ value: k === 'scripts' ? '' : k, label: S.tabs[k] }))} /></div>
    {(tab === 'scripts' || languages.length > 1) && <div className="filters" id="script-filters">
      {tab === 'scripts' && <FilterLinks base="/scripts" param="cat" current={cat} params={base}
        options={[{ value: '', label: S.all }, ...CATEGORIES.map(k => ({ value: k, label: S.categories[k] }))]} />}
      {tab === 'scripts' && creatorOptions.length > 0 && <FilterLinks base="/scripts" param="c" current={creator} params={base}
        options={[{ value: '', label: S.allCreators }, ...creatorOptions.map(c => ({ value: c.slug, label: c.name }))]} />}
      {languages.length > 1 && <FilterLinks base="/scripts" param="l" current={lang} params={base}
        options={[{ value: '', label: S.all }, ...languages.map(l => ({ value: l, label: S.languages[l] }))]} />}
    </div>}

    {tab === 'word' && <WordCheck words={words} lang={t.lang} />}
    {shown === 0 && <p className="card muted" data-empty="1">{total === 0 ? S.none[tab] : S.noMatch}</p>}
    {tab === 'scripts'
      ? <ScriptList scripts={shownScripts} words={words} creators={roster.map(c => ({ slug: c.slug, name: c.name, active: c.active }))} isAdmin={isAdmin} lang={t.lang} />
      : <EntryList key={tab} kind={tab} entries={shownEntries} isAdmin={isAdmin} lang={t.lang} />}
  </>;
}
