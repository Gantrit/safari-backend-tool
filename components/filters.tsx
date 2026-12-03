import Link from 'next/link';

type Option = { value: string; label: string };

// Filter als einfache Links: funktioniert ohne JavaScript und lässt sich teilen.
export function FilterLinks({ base, param, options, current, params }: {
  base: string; param: string; options: Option[]; current: string; params: Record<string, string | undefined>;
}) {
  return <div className="segmented">
    {options.map(o => {
      const query = new URLSearchParams(Object.entries({ ...params, [param]: o.value }).filter(([, v]) => v) as [string, string][]);
      return <Link key={o.value} href={`${base}?${query}`} aria-current={o.value === current ? 'true' : undefined}>{o.label}</Link>;
    })}
  </div>;
}
