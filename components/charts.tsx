// Schlanke SVG-Diagramme ohne Zusatzbibliothek; werden serverseitig gerendert.

export type Series = { name: string; color: string; values: number[] };

// Obergrenze so wählen, dass die 4 Gitterabstände runde Werte ergeben.
function niceMax(value: number) {
  if (value <= 0) return 4;
  const raw = value / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find(s => s * pow >= raw) ?? 10;
  return Math.max(4, step * pow * 4);
}

function smoothPath(points: [number, number][]) {
  if (points.length < 2) return points.length ? `M${points[0][0]},${points[0][1]}` : '';
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const mx = (x0 + x1) / 2;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  return d;
}

export function LineChart({ labels, series, format = (v: number) => String(v), height = 220, width = 640, labelEvery }: {
  labels: string[]; series: Series[]; format?: (v: number) => string; height?: number; width?: number; labelEvery?: number;
}) {
  const pad = { top: 10, right: 12, bottom: 26, left: 48 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(0, ...series.flatMap(s => s.values)));
  const n = Math.max(labels.length, 1);
  const x = (i: number) => pad.left + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => t * max);
  const every = labelEvery ?? Math.max(1, Math.ceil(n / 7));

  return <svg viewBox={`0 0 ${width} ${height}`} className="chart" role="img" aria-label={series.map(s => s.name).join(', ')}>
    {ticks.map(t => <g key={t}>
      <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className="grid" />
      <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" className="axis">{format(t)}</text>
    </g>)}
    {labels.map((l, i) => i % every === 0 || i === n - 1
      ? <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="axis">{l}</text> : null)}
    {series.map(s => <g key={s.name}>
      <path d={smoothPath(s.values.map((v, i) => [x(i), y(v)]))} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinecap="round" />
      {s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={6} fill="transparent">
        <title>{`${labels[i]} · ${s.name}: ${format(v)}`}</title>
      </circle>)}
    </g>)}
  </svg>;
}

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const w = 120, h = 36;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [values.length === 1 ? w / 2 : (i / (values.length - 1)) * w, h - 3 - (v / max) * (h - 6)] as [number, number]);
  return <svg viewBox={`0 0 ${w} ${h}`} className="spark" aria-hidden="true"><path d={smoothPath(pts)} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" /></svg>;
}

export function Donut({ parts, size = 170, label = 'Revenue split' }: { parts: { name: string; value: number; color: string }[]; size?: number; label?: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = 60, c = 2 * Math.PI * r;
  let offset = 0;
  return <svg viewBox="0 0 160 160" width={size} height={size} className="donut" role="img" aria-label={label}>
    <circle cx={80} cy={80} r={r} fill="none" stroke="var(--surface2)" strokeWidth={22} />
    {total > 0 && parts.filter(p => p.value > 0).map(p => {
      const len = (p.value / total) * c;
      const el = <circle key={p.name} cx={80} cy={80} r={r} fill="none" stroke={p.color} strokeWidth={22}
        strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 80 80)">
        <title>{`${p.name}: ${Math.round((p.value / total) * 100)} %`}</title>
      </circle>;
      offset += len;
      return el;
    })}
  </svg>;
}

export type FunnelStep = { label: string; hint?: string; value: number | null; color: string };

const rate = (part: number, whole: number) => whole > 0 ? `${Math.round((part / whole) * 1000) / 10} %` : '—';

// Trichter: Balkenbreite relativ zur ersten Stufe, rechts die Quote zur Vorstufe.
export function Funnel({ steps, ofFirst = 'of first step', ofPrev = 'of previous', format = (v: number) => String(v) }: {
  steps: FunnelStep[]; ofFirst?: string; ofPrev?: string; format?: (v: number) => string;
}) {
  const first = steps[0]?.value ?? 0;
  return <div className="funnel">
    {steps.map((s, i) => {
      const prev = i > 0 ? steps[i - 1].value : null;
      const width = first > 0 && s.value != null ? Math.max(3, (s.value / first) * 100) : 0;
      return <div className="funnel-step" key={s.label}>
        <div className="funnel-label"><strong>{s.label}</strong>{s.hint && <small>{s.hint}</small>}</div>
        <div className="funnel-track"><div className="funnel-bar" style={{ width: `${width}%`, background: s.color }}>{s.value == null ? '—' : format(s.value)}</div></div>
        <div className="funnel-rate">{i === 0 ? <strong>100 %</strong> : <>
          <strong>{s.value != null && prev != null ? rate(s.value, prev) : '—'}</strong>
          <small>{ofPrev}{i > 1 && s.value != null ? ` · ${rate(s.value, first)} ${ofFirst}` : ''}</small>
        </>}</div>
      </div>;
    })}
  </div>;
}
