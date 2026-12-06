import Link from 'next/link';
import type { Finding } from '@/lib/insights';
import type { insightsDict } from '@/lib/i18n-insights';

export function FindingItem({ f, I, sub }: { f: Finding; I: ReturnType<typeof insightsDict>; sub?: string }) {
  const text = I.findings[f.code];
  if (!text) return null;
  return <li className={`finding ${f.level}`}>
    <span className={`pill level-${f.level}`}>{I.levels[f.level]}</span>
    <div>
      <strong>{text.title(f.p)}</strong>{sub && <span className="muted small"> · {sub}</span>}
      <p className="muted small">{text.action(f.p)}</p>
    </div>
    <Link className="link small" href={f.href}>{I.insights.open} →</Link>
  </li>;
}
