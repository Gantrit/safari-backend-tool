'use client';

import { useEffect, useRef, useState } from 'react';
import { fmtDuration, fmtMoney, fmtNum, type Lang } from '@/lib/i18n';

// Kompakte Chatter-Tabelle: Spalten wählbar (gespeichert im Browser), Sortierung per Klick auf die Spalte,
// rote Werte = unter Zielwert (Antwortzeit, PPVs pro Schicht, PPV-Kaufquote).
export type ChatterStat = {
  userId: number; name: string; shifts: number; revenue: number; perHour: number | null; ppvSent: number; ppvSold: number; ppvRevenue: number; tips: number;
  messages: number; chats: number; fans: number; reply: number | null; ai: number; templates: number; copied: number; words: number; unsent: number; freeMedia: number;
};
type Fmt = 'money' | 'num' | 'pct' | 'dur' | 'dec';
type Col = { key: string; label: string; fmt: Fmt; value: (s: ChatterStat) => number | null; bad?: (v: number) => boolean };

const STORE = 'bt-chatter-cols';

export function ChatterTable({ lang, stats, labels, targets, shiftHours, defaults }: {
  lang: Lang; stats: ChatterStat[]; shiftHours: number; defaults: string[];
  labels: Record<string, string>; targets: { response: number; ppvPerShift: number; ppvBuyRate: number };
}) {
  const cols: Col[] = [
    { key: 'revenue', label: labels.revenue, fmt: 'money', value: s => s.revenue },
    { key: 'perHour', label: labels.perHour, fmt: 'money', value: s => s.perHour },
    { key: 'ppvSent', label: labels.ppvSent, fmt: 'num', value: s => s.ppvSent },
    { key: 'ppvPerShift', label: labels.ppvPerShift, fmt: 'dec', value: s => (s.shifts ? s.ppvSent / s.shifts : null), bad: v => v < targets.ppvPerShift },
    { key: 'ppvSold', label: labels.ppvSold, fmt: 'num', value: s => s.ppvSold },
    { key: 'buyRate', label: labels.buyRate, fmt: 'pct', value: s => (s.ppvSent ? s.ppvSold / s.ppvSent : null), bad: v => v * 100 < targets.ppvBuyRate },
    { key: 'response', label: labels.response, fmt: 'dur', value: s => s.reply, bad: v => v > targets.response },
    { key: 'ppvRevenue', label: labels.ppvRevenue, fmt: 'money', value: s => s.ppvRevenue },
    { key: 'avgPpv', label: labels.avgPpv, fmt: 'money', value: s => (s.ppvSold ? s.ppvRevenue / s.ppvSold : null) },
    { key: 'tips', label: labels.tips, fmt: 'money', value: s => s.tips },
    { key: 'perChat', label: labels.perChat, fmt: 'money', value: s => (s.chats ? s.revenue / s.chats : null) },
    { key: 'messages', label: labels.messages, fmt: 'num', value: s => s.messages },
    { key: 'chats', label: labels.chats, fmt: 'num', value: s => s.chats },
    { key: 'ai', label: labels.ai, fmt: 'pct', value: s => (s.messages ? s.ai / s.messages : null) },
    { key: 'templates', label: labels.templates, fmt: 'pct', value: s => (s.messages ? s.templates / s.messages : null) },
    { key: 'copied', label: labels.copied, fmt: 'pct', value: s => (s.messages ? s.copied / s.messages : null) },
    { key: 'words', label: labels.words, fmt: 'dec', value: s => (s.messages ? s.words / s.messages : null) },
    { key: 'freeMedia', label: labels.freeMedia, fmt: 'num', value: s => s.freeMedia },
    { key: 'unsent', label: labels.unsent, fmt: 'num', value: s => s.unsent },
  ];
  const [shown, setShown] = useState<string[]>(defaults);
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: 'revenue', desc: true });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null');
      // Gespeicherte Spaltenwahl aus dem Browser übernehmen (erst nach dem Laden, sonst passt das Server-HTML nicht).
      if (Array.isArray(saved) && saved.length) setShown(saved.filter((k: unknown) => typeof k === 'string'));
    } catch { /* ignorieren */ }
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const toggle = (key: string) => {
    const next = shown.includes(key) ? shown.filter(k => k !== key) : cols.map(c => c.key).filter(k => k === key || shown.includes(k));
    setShown(next);
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* ignorieren */ }
  };
  const fmt = (f: Fmt, v: number | null) => {
    if (v == null || !Number.isFinite(v)) return '—';
    switch (f) {
      case 'money': return fmtMoney(lang, v);
      case 'pct': return `${Math.round(v * 1000) / 10} %`;
      case 'dur': return fmtDuration(v);
      case 'dec': return String(Math.round(v * 10) / 10);
      default: return fmtNum(lang, v);
    }
  };
  const visible = cols.filter(c => shown.includes(c.key));
  const sortCol = cols.find(c => c.key === sort.key) ?? cols[0];
  const rows = [...stats].sort((a, b) => { const x = sortCol.value(a) ?? -Infinity, y = sortCol.value(b) ?? -Infinity; return sort.desc ? y - x : x - y; });

  return <>
    <div className="chart-head">
      <span className="muted small">{labels.sortHint}</span>
      <div className="col-picker" ref={box}>
        <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen(o => !o)}>{labels.columns} ({visible.length})</button>
        {open && <div className="menu" role="dialog" aria-label={labels.columns}>
          {cols.map(c => <label key={c.key} className="check"><input type="checkbox" checked={shown.includes(c.key)} onChange={() => toggle(c.key)} />{c.label}</label>)}
          <button type="button" className="link-btn small" onClick={() => { setShown(defaults); setOpen(false); try { localStorage.removeItem(STORE); } catch { /* ignorieren */ } }}>{labels.resetCols}</button>
        </div>}
      </div>
    </div>
    <div className="table-wrap"><table>
      <thead><tr><th>{labels.chatter}</th>{visible.map(c => <th key={c.key} className="num">
        <button type="button" className="link-btn" style={{ color: 'inherit', fontWeight: 700 }} onClick={() => setSort(s => ({ key: c.key, desc: s.key === c.key ? !s.desc : true }))}>
          {c.label}{sort.key === c.key ? (sort.desc ? ' ↓' : ' ↑') : ''}</button></th>)}</tr></thead>
      <tbody>{rows.map(s => <tr key={s.userId}>
        <td><strong>{s.name}</strong><div className="muted small">{s.shifts} × {shiftHours} h</div></td>
        {visible.map(c => { const v = c.value(s); return <td key={c.key} className="num"><span className={v != null && c.bad?.(v) ? 'danger-text' : undefined}>{fmt(c.fmt, v)}</span></td>; })}
      </tr>)}</tbody>
    </table></div>
  </>;
}
