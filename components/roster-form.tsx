'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Lang } from '@/lib/i18n';
import { workDict } from '@/lib/i18n-work';
import { LANGUAGES, type RosterCreator } from '@/lib/creators';

type Account = { om_account_id: number; username: string | null; name: string | null; owner: string | null };

// Creator anlegen/bearbeiten (nur Admin): Namen, OnlyMonsters-Accounts, Sprache und Frist des MM-Plans, aktiv/inaktiv.
export function RosterForm({ creator, accounts, lang }: { creator: RosterCreator | null; accounts: Account[]; lang: Lang }) {
  const F = workDict(lang).creators.form;
  const C = workDict(lang).creators;
  const router = useRouter();
  const [v, setV] = useState({
    name: creator?.name ?? '', alias: creator?.alias ?? '', om_account_ids: creator?.om_account_ids ?? [],
    mm_language: creator?.mm_language ?? 'en', plan_due_dow: creator?.plan_due_dow ?? 0, team: creator?.team ?? '',
    niche: creator?.niche ?? '', sort: creator?.sort ?? 100, active: creator?.active ?? true,
  });
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [error, setError] = useState('');
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => { setV(x => ({ ...x, [k]: val })); setState('idle'); };
  const id = creator?.slug ?? 'new';

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setState('busy');
    setError('');
    try {
      const res = await fetch('/api/creators', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...v, slug: creator?.slug, create: !creator }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
      setState('saved');
      if (!creator) router.push(`/creators/${body.slug}`); else router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
      setState('idle');
    }
  }

  return <form className="roster-form" onSubmit={save} aria-label={creator ? F.edit : F.add}>
    <div className="form-grid">
      <label>{F.name}<input value={v.name} onChange={e => set('name', e.target.value)} required maxLength={60} /></label>
      <label>{F.alias}<input value={v.alias} onChange={e => set('alias', e.target.value)} maxLength={60} /></label>
      <label>{F.team}<input value={v.team} onChange={e => set('team', e.target.value)} maxLength={40} /></label>
      <label>{F.niche}<input value={v.niche} onChange={e => set('niche', e.target.value)} maxLength={120} /></label>
      <label>{F.lang}<select value={v.mm_language} onChange={e => set('mm_language', e.target.value as RosterCreator['mm_language'])}>
        {LANGUAGES.map(l => <option key={l} value={l}>{C.lang[l]}</option>)}</select></label>
      <label>{F.due}<select value={v.plan_due_dow} onChange={e => set('plan_due_dow', Number(e.target.value))}>
        {F.dow.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
      <label>{F.sort}<input type="number" min={0} max={1000} value={v.sort} onChange={e => set('sort', Number(e.target.value))} /></label>
      <label className="check" htmlFor={`active-${id}`}><input id={`active-${id}`} type="checkbox" checked={v.active} onChange={e => set('active', e.target.checked)} /> {F.active}</label>
    </div>
    <fieldset className="accounts">
      <legend>{F.accounts}</legend>
      {accounts.map(a => <label key={a.om_account_id} className="check" htmlFor={`acc-${id}-${a.om_account_id}`}>
        <input id={`acc-${id}-${a.om_account_id}`} type="checkbox" checked={v.om_account_ids.includes(a.om_account_id)}
          onChange={e => set('om_account_ids', e.target.checked ? [...v.om_account_ids, a.om_account_id] : v.om_account_ids.filter(x => x !== a.om_account_id))} />
        {a.name || a.username || a.om_account_id}{a.username && <span className="muted small"> @{a.username}</span>}
        {a.owner && a.owner !== creator?.name && <span className="muted small"> · {F.taken(a.owner)}</span>}
      </label>)}
    </fieldset>
    <div className="row">
      <button className="btn primary small" disabled={state === 'busy'}>{state === 'busy' ? F.saving : F.save}</button>
      {state === 'saved' && <span className="small ok-text" role="status">{F.saved}</span>}
      {error && <span className="small danger-text" role="alert">{error}</span>}
    </div>
  </form>;
}
