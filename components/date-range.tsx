'use client';

import { useEffect, useRef, useState } from 'react';
import { NavLink, useNav } from '@/components/nav-pending';
import { hrefWith } from '@/lib/url';
import { dict, fmtRangeSpan, type Lang } from '@/lib/i18n';
import { MORE_RANGES, QUICK_RANGES, type RangeKey } from '@/lib/range';

// Kompakte Schnellleiste (Heute, 7 Tage, 30 Tage) plus Menü mit allen Zeiträumen und eigenem Zeitraum.
export function DateRangePicker({ base, params, range, fromDay, toDay, today, lang }: {
  base: string; params: Record<string, string | undefined>; range: RangeKey; fromDay: string; toDay: string; today: string; lang: Lang;
}) {
  const t = dict(lang).range;
  const { go } = useNav();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(fromDay);
  const [to, setTo] = useState(toDay);
  const box = useRef<HTMLDivElement>(null);
  const clean = { ...params, range: undefined, from: undefined, to: undefined };
  const href = (key: RangeKey) => hrefWith(base, clean, { range: key });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const inMore = !QUICK_RANGES.includes(range);
  return <div className="range" ref={box}>
    <div className="segmented">
      {QUICK_RANGES.map(k => <NavLink key={k} href={href(k)} current={k === range}>{t.labels[k]}</NavLink>)}
      <button type="button" aria-pressed={inMore} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {inMore ? t.labels[range] : t.more} ▾
      </button>
    </div>
    <span className="range-span muted small" title={t.berlin}>{fmtRangeSpan(lang, fromDay, toDay)}</span>
    {open && <div className="range-menu card" role="dialog" aria-label={t.customRange}>
      <div className="range-list">
        {[...QUICK_RANGES.slice(0, 1), ...MORE_RANGES.slice(0, 1), ...QUICK_RANGES.slice(1), ...MORE_RANGES.slice(1)].map(k =>
          <NavLink key={k} href={href(k)} current={k === range} className="range-item">
            <span>{t.labels[k]}</span>
          </NavLink>)}
      </div>
      <form className="range-custom" onSubmit={e => { e.preventDefault(); setOpen(false); go(hrefWith(base, clean, { range: 'custom', from, to })); }}>
        <strong className="small">{t.customRange}</strong>
        <label>{t.from}<input type="date" value={from} max={today} onChange={e => setFrom(e.target.value)} required /></label>
        <label>{t.to}<input type="date" value={to} max={today} onChange={e => setTo(e.target.value)} required /></label>
        <button className="btn primary small">{t.apply}</button>
        <p className="muted small">{t.berlin}</p>
      </form>
    </div>}
  </div>;
}
