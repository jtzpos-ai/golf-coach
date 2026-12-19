import { useEffect, useRef, useState } from 'preact/hooks';

export interface TrendPoint { label: string; value: number }

interface Props {
  points: TrendPoint[];
  format: (v: number) => string;
  /** Dashed reference line, e.g. the beginner limit. */
  reference?: { value: number; label: string };
  /** Force the y-range to include these (e.g. 0 and 100 for scores). */
  domain?: [number, number];
  /** Caption for the table view. */
  title: string;
}

const H = 180, PAD = { top: 16, right: 16, bottom: 28, left: 40 };

/** Single-series line over sessions, sized to its container in real pixels. */
export function TrendChart({ points, format, reference, domain, title }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (points.length === 0) return null;
  if (width < PAD.left + PAD.right + 40) return <div class="trend" ref={box} style={{ height: H }} />;

  const values = points.map((p) => p.value).concat(reference ? [reference.value] : [], domain ?? []);
  let lo = Math.min(...values), hi = Math.max(...values);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const ticks = niceTicks(lo, hi);
  lo = ticks[0]; hi = ticks[ticks.length - 1];

  const plotW = width - PAD.left - PAD.right, plotH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * plotH;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const shown = active ?? points.length - 1;
  // Label every n-th date so they don't collide (about 56px each).
  const every = Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor(plotW / 56))));

  return (
    <div class="trend" ref={box}>
      <p class="trend-readout">
        <strong>{format(points[shown].value)}</strong>
        <span class="muted"> · {points[shown].label}{active === null ? ' · 最近一次' : ''}</span>
      </p>
      <svg width={width} height={H} role="img" aria-label={title}>
        {ticks.map((t) => (
          <g key={t}>
            <line class="trend-grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
            <text class="trend-tick" x={PAD.left - 6} y={y(t) + 4} text-anchor="end">{fmtTick(t)}</text>
          </g>
        ))}
        {reference && (
          <line class="trend-ref" x1={PAD.left} x2={width - PAD.right} y1={y(reference.value)} y2={y(reference.value)} />
        )}
        <path class="trend-line" d={path} />
        {/* After the line, so its card-colored halo keeps it readable where the line crosses. */}
        {reference && (
          <text class="trend-ref-label" x={width - PAD.right} y={y(reference.value) - 5} text-anchor="end">
            {reference.label} {format(reference.value)}
          </text>
        )}
        {points.map((p, i) => (
          <g key={i}>
            <circle class="trend-dot" cx={x(i)} cy={y(p.value)} r={i === shown ? 6 : 4} />
            {i % every === 0 || i === points.length - 1 ? (
              <text class="trend-tick" x={x(i)} y={H - 8} text-anchor="middle">{p.label.replace(/（.）$/, '')}</text>
            ) : null}
          </g>
        ))}
        {/* Hit areas: full-height columns, much wider than the dots. */}
        {points.map((_, i) => {
          const half = points.length === 1 ? plotW / 2 : plotW / (points.length - 1) / 2;
          return (
            <rect
              key={i} x={x(i) - half} y={0} width={half * 2} height={H} fill="transparent"
              onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)}
            />
          );
        })}
      </svg>
      <details class="trend-table">
        <summary class="muted">數據表</summary>
        <table>
          <tbody>
            {points.map((p, i) => <tr key={i}><td>{p.label}</td><td>{format(p.value)}</td></tr>)}
            {reference && <tr><td>{reference.label}</td><td>{format(reference.value)}</td></tr>}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function niceTicks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const start = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step;
  const out: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

const fmtTick = (v: number) => (Math.abs(v) >= 10 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1));
