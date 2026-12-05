'use client';

import { useActionState, useState, useTransition } from 'react';
import type { Lang } from '@/lib/i18n';
import { insightsDict } from '@/lib/i18n-insights';
import { TARGET_DEFS, type Targets } from '@/lib/targets';
import { loadHistory, saveNotesTemplate, saveTargets, type TargetsResult } from './targets-actions';

const GROUPS = [...new Set(TARGET_DEFS.map(d => d.group))];

export function TargetsForm({ lang, targets }: { lang: Lang; targets: Targets }) {
  const L = insightsDict(lang).targets;
  const [state, action, pending] = useActionState<TargetsResult, FormData>(saveTargets, null);
  const invalid = new Set(state?.invalid ?? []);
  return <form action={action} aria-label={L.title}>
    <div className="form-grid">
      {GROUPS.map(g => <fieldset key={g}>
        <legend>{L.groups[g]}</legend>
        {TARGET_DEFS.filter(d => d.group === g).map(d => <label key={d.key} className={`target-row${invalid.has(d.key) ? ' invalid' : ''}`}>
          <span className="small">{d.fromTan ? '★ ' : ''}{L.labels[d.key]}</span>
          <input name={d.key} type="number" inputMode="decimal" step="any" min={d.min} max={d.max} defaultValue={targets[d.key]} aria-label={L.labels[d.key]} />
          <span className="muted small">{L.units[d.unit]}</span>
        </label>)}
      </fieldset>)}
    </div>
    <div className="row-actions" style={{ marginTop: 12 }}>
      <button className="btn primary" disabled={pending}>{pending ? '…' : L.save}</button>
      <button className="btn" name="restore_defaults" value="1" disabled={pending} formNoValidate>{L.reset}</button>
      {state && <span className={state.ok ? 'ok-text small' : 'danger-text small'} role="status">{state.ok ? L.saved : state.code === 'invalid' ? L.invalid : `${state.code} ${state.detail ?? ''}`}</span>}
    </div>
  </form>;
}

export function NotesTemplateForm({ lang, lines }: { lang: Lang; lines: string[] }) {
  const L = insightsDict(lang).targets;
  const [state, action, pending] = useActionState<TargetsResult, FormData>(saveNotesTemplate, null);
  return <form action={action} aria-label={L.notesTitle}>
    <textarea name="template" rows={Math.max(6, lines.length + 1)} defaultValue={lines.join('\n')} aria-label={L.notesTitle} />
    <div className="row-actions" style={{ marginTop: 8 }}>
      <button className="btn primary" disabled={pending}>{pending ? '…' : L.notesSave}</button>
      {state && <span className={state.ok ? 'ok-text small' : 'danger-text small'} role="status">{state.ok ? L.notesSaved : `${state.code} ${state.detail ?? ''}`}</span>}
    </div>
  </form>;
}

export function HistoryButton({ lang }: { lang: Lang }) {
  const L = insightsDict(lang).targets;
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  return <div className="row-actions">
    <button type="button" className="btn" disabled={pending} onClick={() => start(async () => { const r = await loadHistory(); setResult(L.historyDone(r.detail)); })}>
      {pending ? L.historyRunning : L.history}
    </button>
    {result && <span className="muted small" role="status">{result}</span>}
  </div>;
}
