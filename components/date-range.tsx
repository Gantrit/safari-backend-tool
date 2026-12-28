'use client';

import { useState } from 'react';
import { NavLink, useNav } from '@/components/nav-pending';
import { usePopover } from '@/components/use-popover';
import { hrefWith } from '@/lib/url';
import { dict, fmtRangeSpan, type Lang } from '@/lib/i18n';
import { MORE_RANGES, QUICK_RANGES, type RangeKey } from '@/lib/range';

// Kompakte Schnellleiste (Heute, Gestern, 7 Tage) plus Menü mit allen Zeiträumen und eigenem Zeitraum.
export function DateRangePicker({ base, params, range, fromDay, toDay, today, lang }: {
  base: string; params: Record<string, string | undefined>; range: RangeKey; fromDay: string; toDay: string; today: string; lang: Lang;
}) {
  const t = dict(lang).range;
  const { go } = useNav();
  const { open, setOpen, box, trigger } = usePopover<HTMLDivElement>();
  const [from, setFrom] = useState(fromDay);
  const [to, setTo] = useState(toDay);
  // Beim Öffnen den gerade gezeigten Zeitraum eintragen, nicht den vom ersten Laden der Seite.
  const toggle = () => { if (!open) { setFrom(fromDay); setTo(toDay); } setOpen(!open); };
  const clean = { ...params, range: undefined, from: undefined, to: undefined };
  const href = (key: RangeKey) => hrefWith(base, clean, { range: key });

  const inMore = !QUICK_RANGES.includes(range);
  return <div className="range" ref={box}>
    <div className="segmented">
      {QUICK_RANGES.map(k => <NavLink key={k} href={href(k)} current={k === range}>{t.labels[k]}</NavLink>)}
      <button type="button" ref={trigger} aria-haspopup="dialog" aria-pressed={inMore} aria-expanded={open} onClick={toggle}>
        {inMore ? t.labels[range] : t.more} ▾
      </button>
    </div>
    <span className="range-span muted small" title={t.berlin}>{fmtRangeSpan(lang, fromDay, toDay)}</span>
    {open && <div className="overlay-back" onClick={() => setOpen(false)} aria-hidden="true" />}
    {open && <div className="range-menu card" role="dialog" aria-label={t.customRange}>
      <div className="range-list" onClick={() => setOpen(false)}>
        {MORE_RANGES.map(k =>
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
