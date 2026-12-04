'use client';

import { NavLink } from '@/components/nav-pending';
import { hrefWith } from '@/lib/url';

type Option = { value: string; label: string; badge?: string };

// Filter als Links: teilbar, und mit Ladebalken beim Wechsel.
export function FilterLinks({ base, param, options, current, params }: {
  base: string; param: string; options: Option[]; current: string; params: Record<string, string | undefined>;
}) {
  return <div className="segmented">
    {options.map(o => <NavLink key={o.value} href={hrefWith(base, params, { [param]: o.value || undefined })} current={o.value === current}>{o.label}{o.badge && <> <span className="badge">{o.badge}</span></>}</NavLink>)}
  </div>;
}
