'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LOCALE, type Lang } from '@/lib/i18n';
import { scriptsDict } from '@/lib/i18n-scripts';
import {
  CATEGORIES, fillName, findWords, ladder, LANGUAGES, MAX_STEPS, scriptText, STEP_KINDS, variants,
  type Category, type Entry, type EntryKind, type Script, type ScriptError, type ScriptLang, type StepKind,
} from '@/lib/scripts';

type Creator = { slug: string; name: string; active: boolean };

const money = (lang: Lang, v: number) => new Intl.NumberFormat(LOCALE[lang], { style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(v);

async function post(body: Record<string, unknown>) {
  const res = await fetch('/api/scripts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
}

/** Speichern mit Fehlertext und Neuladen der Seite; gibt zurück, ob es geklappt hat. */
function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(body: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await post(body);
      router.refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

function CopyButton({ text, lang }: { text: string; lang: Lang }) {
  const S = scriptsDict(lang);
  // Merkt sich den kopierten Text: Ändert sich der Name des Fans, steht wieder „Kopieren“ da.
  const [state, setState] = useState<{ text: string; ok: boolean } | null>(null);
  const current = state?.text === text ? state : null;
  useEffect(() => {
    if (!state?.ok) return;
    const timer = setTimeout(() => setState(null), 4000);
    return () => clearTimeout(timer);
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState({ text, ok: true });
    } catch {
      setState({ text, ok: false });
    }
  }
  return <>
    <button type="button" className="btn small" onClick={copy}>{current?.ok ? `✓ ${S.copied}` : S.copy}</button>
    {current && !current.ok && <span className="small err-text" role="status">{S.copyFailed}</span>}
  </>;
}

function NameField({ name, setName, lang }: { name: string; setName: (v: string) => void; lang: Lang }) {
  const S = scriptsDict(lang);
  return <label className="fan-name">{S.fanName}<input value={name} maxLength={60} placeholder={S.fanNamePh} onChange={e => setName(e.target.value)} /></label>;
}

export function ScriptList({ scripts, words, creators, isAdmin, lang }: { scripts: Script[]; words: Entry[]; creators: Creator[]; isAdmin: boolean; lang: Lang }) {
  const S = scriptsDict(lang);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const { busy, error, run } = useSave();
  const nameOf = (slug: string) => creators.find(c => c.slug === slug)?.name ?? slug;

  return <>
    <div className="script-bar">
      {scripts.length > 0 && <NameField name={name} setName={setName} lang={lang} />}
      {isAdmin && editing !== 'new' && <button type="button" className="btn small" onClick={() => setEditing('new')}>{S.edit.addScript}</button>}
    </div>
    {error && <p className="small danger-text" role="alert">{error}</p>}
    {editing === 'new' && <ScriptForm script={null} creators={creators} lang={lang} onClose={() => setEditing(null)} />}
    {scripts.map(s => {
      const l = ladder(s.steps);
      const hits = findWords(scriptText(s), words);
      if (editing === s.id) return <ScriptForm key={s.id} script={s} creators={creators} lang={lang} onClose={() => setEditing(null)} />;
      return <details key={s.id} className={`card script-card${s.active ? '' : ' archived'}`} data-script={s.id}>
        <summary><div>
          <h2>{s.title}</h2>
          <div className="row small">
            <span className="pill small">{S.categories[s.category]}</span>
            <span className="muted">{s.creator_slug ? nameOf(s.creator_slug) : S.forAll} · {S.languages[s.language]} · {l.count ? S.ladder(l.count, money(lang, l.total)) : S.noPpv}</span>
            {!s.active && <span className="pill small">{S.edit.hidden}</span>}
          </div>
          {l.count > 0 && <p className="price-ladder small">{l.prices.map(p => money(lang, p)).join(' → ')}</p>}
        </div></summary>
        {s.setting && <p className="small pre"><strong>{S.setting}:</strong> {s.setting}</p>}
        {hits.length > 0 && <p className="small warn-text" data-flagged="1">{S.flagged(hits.map(h => h.title).join(', '))}</p>}
        <ol className="script-steps">{s.steps.map((x, i) => {
          const text = fillName(x.message, name);
          return <li key={i} data-kind={x.kind}>
            <div className="row small"><span className={`pill small step-${x.kind}`}>{S.steps[x.kind]}</span>
              {x.price != null && <strong>{money(lang, x.price)}</strong>}{x.duration && <span className="muted">{x.duration}</span>}</div>
            {text && <div className="script-text"><p className="pre">{text}</p><CopyButton text={text} lang={lang} /></div>}
            {x.media && <p className="muted small pre">{S.media}: {x.media}</p>}
          </li>;
        })}</ol>
        {isAdmin && <div className="row">
          <button type="button" className="link-btn small" onClick={() => setEditing(s.id)}>{S.edit.change}</button>
          <button type="button" className="link-btn small" disabled={busy} onClick={() => run({ action: 'script-active', id: s.id, active: !s.active })}>{s.active ? S.edit.hide : S.edit.show}</button>
        </div>}
      </details>;
    })}
  </>;
}

// Preis bleibt im Formular Text, damit „12,50“ tippbar ist; key hält die Felder beim Umsortieren zusammen.
type DraftStep = { key: number; kind: StepKind; message: string; media: string; duration: string; price: string };

function ScriptForm({ script, creators, lang, onClose }: { script: Script | null; creators: Creator[]; lang: Lang; onClose: () => void }) {
  const S = scriptsDict(lang);
  const E = S.edit;
  const { busy, error, run } = useSave();
  const [v, setV] = useState({
    title: script?.title ?? '', category: script?.category ?? 'sales' as Category, creator_slug: script?.creator_slug ?? '',
    language: script?.language ?? 'en' as ScriptLang, setting: script?.setting ?? '', sort: String(script?.sort ?? 100),
  });
  const [steps, setSteps] = useState<DraftStep[]>(() => script
    ? script.steps.map((s, key) => ({ ...s, key, price: s.price == null ? '' : String(s.price) }))
    : [{ key: 0, kind: 'text', message: '', media: '', duration: '', price: '' }]);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV(x => ({ ...x, [k]: val }));
  const patch = (i: number, p: Partial<DraftStep>) => setSteps(list => list.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const move = (i: number, by: -1 | 1) => setSteps(list => {
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    return next;
  });
  const add = () => setSteps(list => [...list, { key: Math.max(-1, ...list.map(s => s.key)) + 1, kind: 'ppv', message: '', media: '', duration: '', price: '' }]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (await run({ action: 'script-save', id: script?.id, ...v, steps })) onClose();
  }

  return <form className="card roster-form" onSubmit={save} aria-label={script ? E.change : E.addScript}>
    <div className="form-grid">
      <label>{E.title}<input value={v.title} maxLength={120} required onChange={e => set('title', e.target.value)} /></label>
      <label>{E.category}<select value={v.category} onChange={e => set('category', e.target.value as Category)}>{CATEGORIES.map(k => <option key={k} value={k}>{S.categories[k]}</option>)}</select></label>
      <label>{E.creator}<select value={v.creator_slug} onChange={e => set('creator_slug', e.target.value)}>
        <option value="">{S.forAll}</option>
        {creators.filter(c => c.active || c.slug === v.creator_slug).map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label>
      <label>{E.language}<select value={v.language} onChange={e => set('language', e.target.value as ScriptLang)}>{LANGUAGES.map(k => <option key={k} value={k}>{S.languages[k]}</option>)}</select></label>
      <label>{E.sort}<input type="number" min={0} max={10000} value={v.sort} onChange={e => set('sort', e.target.value)} /></label>
    </div>
    <label>{E.setting}<textarea rows={2} maxLength={2000} value={v.setting} onChange={e => set('setting', e.target.value)} /></label>
    <p className="muted small">{E.nameHint}</p>
    {steps.map((s, i) => <fieldset key={s.key} className="step-edit"><legend>{E.step(i + 1)}</legend>
      <div className="row">
        <label>{E.kind}<select value={s.kind} onChange={e => patch(i, { kind: e.target.value as StepKind })}>{STEP_KINDS.map(k => <option key={k} value={k}>{S.steps[k]}</option>)}</select></label>
        {s.kind === 'ppv' && <label>{E.price}<input inputMode="decimal" size={6} value={s.price} onChange={e => patch(i, { price: e.target.value })} /></label>}
        <label>{E.duration}<input size={8} maxLength={40} value={s.duration} onChange={e => patch(i, { duration: e.target.value })} /></label>
      </div>
      <label>{E.message}<textarea rows={2} maxLength={2000} value={s.message} onChange={e => patch(i, { message: e.target.value })} /></label>
      <label>{E.media}<textarea rows={2} maxLength={2000} value={s.media} onChange={e => patch(i, { media: e.target.value })} /></label>
      <div className="row">
        <button type="button" className="link-btn small" disabled={i === 0} onClick={() => move(i, -1)}>{E.up}</button>
        <button type="button" className="link-btn small" disabled={i === steps.length - 1} onClick={() => move(i, 1)}>{E.down}</button>
        <button type="button" className="link-btn small" disabled={steps.length === 1} onClick={() => setSteps(list => list.filter((_, j) => j !== i))}>{E.removeStep}</button>
      </div>
    </fieldset>)}
    <div className="row">
      <button type="button" className="btn small" disabled={steps.length >= MAX_STEPS} onClick={add}>{E.addStep}</button>
      <button className="btn primary small" disabled={busy}>{busy ? E.saving : E.save}</button>
      <button type="button" className="link-btn small" onClick={onClose}>{E.cancel}</button>
    </div>
    {error && <p className="small danger-text" role="alert">{E.errors[error as ScriptError] ?? error}</p>}
  </form>;
}

type EntryDraft = { id: string | null; title: string; body: string; language: ScriptLang; sort: string };

/** Antworten, Leitfaden-Kapitel oder Wortliste; der Admin pflegt sie direkt hier. */
export function EntryList({ kind, entries, isAdmin, lang }: { kind: EntryKind; entries: Entry[]; isAdmin: boolean; lang: Lang }) {
  const S = scriptsDict(lang);
  const E = S.edit;
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<EntryDraft | null>(null);
  const { busy, error, setError, run } = useSave();
  const close = () => { setDraft(null); setError(''); };

  const form = draft && <form className="card roster-form" aria-label={draft.id ? E.change : E.add[kind]}
    onSubmit={async e => { e.preventDefault(); if (await run({ action: 'entry-save', kind, ...draft })) close(); }}>
    <div className="form-grid">
      <label>{E.entryTitle[kind]}<input value={draft.title} maxLength={200} required onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <label>{E.language}<select value={draft.language} onChange={e => setDraft({ ...draft, language: e.target.value as ScriptLang })}>{LANGUAGES.map(k => <option key={k} value={k}>{S.languages[k]}</option>)}</select></label>
      <label>{E.sort}<input type="number" min={0} max={10000} value={draft.sort} onChange={e => setDraft({ ...draft, sort: e.target.value })} /></label>
    </div>
    <label>{E.entryBody[kind]}<textarea rows={kind === 'word' ? 2 : 8} maxLength={8000} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} /></label>
    <div className="row">
      <button className="btn primary small" disabled={busy}>{busy ? E.saving : E.save}</button>
      <button type="button" className="link-btn small" onClick={close}>{E.cancel}</button>
    </div>
  </form>;
  const actions = (e: Entry) => isAdmin && <div className="row">
    <button type="button" className="link-btn small" onClick={() => setDraft({ id: e.id, title: e.title, body: e.body, language: e.language, sort: String(e.sort) })}>{E.change}</button>
    <button type="button" className="link-btn small" disabled={busy} onClick={() => run({ action: 'entry-active', id: e.id, active: !e.active })}>{e.active ? E.hide : E.show}</button>
  </div>;
  const hidden = (e: Entry) => !e.active && <span className="pill small">{E.hidden}</span>;

  return <>
    <div className="script-bar">
      {kind === 'reply' && entries.length > 0 && <NameField name={name} setName={setName} lang={lang} />}
      {isAdmin && !draft && <button type="button" className="btn small" onClick={() => setDraft({ id: null, title: '', body: '', language: 'en', sort: '100' })}>{E.add[kind]}</button>}
    </div>
    {error && <p className="small danger-text" role="alert">{error === 'entry' ? E.invalidEntry : error}</p>}
    {draft && !draft.id && form}
    {kind === 'word'
      ? entries.length > 0 && <section className="card" id="word-list"><h2>{S.check.list}</h2><ul className="word-list">{entries.map(e => draft?.id === e.id ? <li key={e.id} className="wide">{form}</li>
        : <li key={e.id} className={e.active ? undefined : 'archived'} data-entry={e.id}><span><strong>{e.title}</strong>{e.body && <span className="muted small"> · {e.body}</span>} {hidden(e)}</span>{actions(e)}</li>)}</ul></section>
      : entries.map(e => draft?.id === e.id ? <div key={e.id}>{form}</div> : <details key={e.id} className={`card script-card${e.active ? '' : ' archived'}`} data-entry={e.id}>
        <summary><h2>{e.title} {hidden(e)}</h2></summary>
        {kind === 'reply'
          ? <ul className="script-steps">{variants(e.body).map((v, i) => { const text = fillName(v, name); return <li key={i}><div className="script-text"><p className="pre">{text}</p><CopyButton text={text} lang={lang} /></div></li>; })}</ul>
          : <p className="pre guide-text">{e.body}</p>}
        {actions(e)}
      </details>)}
  </>;
}

/** Prüft einen eingefügten Text gegen die Wortliste. Läuft im Browser, der Text wird nicht gespeichert. */
export function WordCheck({ words, lang }: { words: Entry[]; lang: Lang }) {
  const S = scriptsDict(lang);
  const [text, setText] = useState('');
  const hits = findWords(text, words);
  return <section className="card" id="word-check">
    <label>{S.check.label}<textarea rows={4} value={text} onChange={e => setText(e.target.value)} /></label>
    <div role="status">{text.trim() !== '' && words.length > 0 && (hits.length
      ? <ul className="check-hits">{hits.map(h => <li key={h.id} className="danger-text"><strong>{h.title}</strong>{h.body && ` · ${h.body}`}</li>)}</ul>
      : <p className="ok-text small">{S.check.ok}</p>)}</div>
    <p className="muted small">{S.check.hint}</p>
  </section>;
}
