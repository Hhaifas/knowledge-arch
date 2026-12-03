'use client';

import { cn } from '@knowledge-arch/ui/react';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { niceMax, roundedTopBar } from '@/lib/analytics';

/**
 * Grafik SVG ringan untuk dashboard analitik (tanpa dependensi). Satu sumbu y, garis 2px,
 * grid samar, tooltip saat hover, legenda untuk ≥ 2 seri, dan tabel data sebagai alternatif.
 */

export interface Series {
  key: string;
  label: string;
  /** Variabel CSS warna seri, mis. `var(--series-1)`. */
  color: string;
  values: number[];
}

interface ChartProps {
  days: string[];
  series: Series[];
  formatDay: (day: string) => string;
  formatNumber: (value: number) => string;
  /** Nama grafik untuk pembaca layar dan judul tabel. */
  label: string;
  tableLabel: string;
  dayLabel: string;
}

const HEIGHT = 180;
const M = { top: 10, right: 10, bottom: 22, left: 36 };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function Frame({
  width,
  max,
  days,
  formatDay,
  formatNumber,
  children,
}: {
  width: number;
  max: number;
  days: string[];
  formatDay: (day: string) => string;
  formatNumber: (value: number) => string;
  children: ReactNode;
}) {
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = HEIGHT - M.top - M.bottom;
  // Label sumbu hanya bilangan bulat: nilai tengah pecahan (mis. 2,5) tidak ditampilkan.
  const ticks = [0, max / 2, max].filter((t) => Number.isInteger(t));
  const xLabels = days.length > 2 ? [0, Math.floor((days.length - 1) / 2), days.length - 1] : [0];
  const step = days.length > 1 ? plotW / (days.length - 1) : 0;
  return (
    <>
      {ticks.map((tick) => {
        const y = M.top + plotH - (tick / max) * plotH;
        return (
          <g key={tick}>
            <line
              x1={M.left}
              x2={M.left + plotW}
              y1={y}
              y2={y}
              className="stroke-border"
              strokeWidth={1}
              strokeDasharray={tick === 0 ? undefined : '2 3'}
            />
            <text
              x={M.left - 6}
              y={y}
              dy="0.32em"
              textAnchor="end"
              className="fill-muted-foreground text-[10px] tabular-nums"
            >
              {formatNumber(Math.round(tick))}
            </text>
          </g>
        );
      })}
      {xLabels.map((i) => (
        <text
          key={i}
          x={M.left + (days.length > 1 ? i * step : plotW / 2)}
          y={HEIGHT - 6}
          textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}
          className="fill-muted-foreground text-[10px]"
        >
          {formatDay(days[i] ?? '')}
        </text>
      ))}
      {children}
    </>
  );
}

export function Legend({ series }: { series: Pick<Series, 'key' | 'label' | 'color'>[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-sm"
            style={{ background: s.color }}
          />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function Tooltip({
  x,
  width,
  title,
  rows,
}: {
  x: number;
  width: number;
  title: string;
  rows: { key: string; label: string; color: string; value: string }[];
}) {
  // Di sisi kanan titik bila muat; di dekat tepi kanan, pindah ke kiri.
  const left = x + 12 + 160 > width ? Math.max(0, x - 172) : x + 12;
  return (
    <div
      role="presentation"
      className="pointer-events-none absolute top-1 z-10 w-40 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs shadow-md"
      style={{ left }}
    >
      <div className="mb-1 font-medium text-foreground">{title}</div>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center justify-between gap-2 text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2 rounded-sm"
              style={{ background: r.color }}
            />
            {r.label}
          </span>
          <span className="font-medium text-foreground tabular-nums">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

function DataTable({ days, series, formatDay, formatNumber, tableLabel, dayLabel }: ChartProps) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        {tableLabel}
      </summary>
      <div className="mt-2 max-h-56 overflow-auto rounded-md border border-border">
        <table className="w-full text-left tabular-nums">
          <thead className="sticky top-0 bg-surface text-muted-foreground">
            <tr>
              <th className="px-2 py-1 font-medium">{dayLabel}</th>
              {series.map((s) => (
                <th key={s.key} className="px-2 py-1 text-right font-medium">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day, i) => (
              <tr key={day} className="border-t border-border">
                <td className="px-2 py-1">{formatDay(day)}</td>
                {series.map((s) => (
                  <td key={s.key} className="px-2 py-1 text-right">
                    {formatNumber(s.values[i] ?? 0)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Indeks hari di bawah pointer: `point` = titik terdekat (garis), `band` = pita hari (batang). */
function useHoverIndex(count: number, plotW: number, mode: 'point' | 'band') {
  const [index, setIndex] = useState<number | null>(null);
  const onPointerMove = (e: PointerEvent<SVGRectElement>) => {
    if (count === 0 || plotW <= 0) return;
    const ratio = (e.clientX - e.currentTarget.getBoundingClientRect().left) / plotW;
    const i = mode === 'point' ? Math.round(ratio * (count - 1)) : Math.floor(ratio * count);
    setIndex(Math.min(count - 1, Math.max(0, i)));
  };
  return { index, onPointerMove, onPointerLeave: () => setIndex(null) };
}

/** Grafik garis per hari (satu sumbu, beberapa seri dengan satuan yang sama). */
export function TrendChart(props: ChartProps) {
  const { days, series, formatDay, formatNumber, label } = props;
  const [ref, width] = useWidth<HTMLDivElement>();
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = HEIGHT - M.top - M.bottom;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const step = days.length > 1 ? plotW / (days.length - 1) : 0;
  const xOf = (i: number) => M.left + (days.length > 1 ? i * step : plotW / 2);
  const yOf = (v: number) => M.top + plotH - (v / max) * plotH;
  const hover = useHoverIndex(days.length, plotW, 'point');

  return (
    <div className="ka-viz">
      {series.length > 1 ? <Legend series={series} /> : null}
      <div ref={ref} className="relative mt-2">
        {width > 0 ? (
          <svg width={width} height={HEIGHT} role="img" aria-label={label}>
            <Frame
              width={width}
              max={max}
              days={days}
              formatDay={formatDay}
              formatNumber={formatNumber}
            >
              {series.map((s) => (
                <path
                  key={s.key}
                  d={s.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i)},${yOf(v)}`).join(' ')}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
              {hover.index !== null ? (
                <g>
                  <line
                    x1={xOf(hover.index)}
                    x2={xOf(hover.index)}
                    y1={M.top}
                    y2={M.top + plotH}
                    className="stroke-muted-foreground"
                    strokeWidth={1}
                  />
                  {series.map((s) => (
                    <circle
                      key={s.key}
                      cx={xOf(hover.index ?? 0)}
                      cy={yOf(s.values[hover.index ?? 0] ?? 0)}
                      r={4}
                      fill={s.color}
                      className="stroke-background"
                      strokeWidth={2}
                    />
                  ))}
                </g>
              ) : null}
              <rect
                x={M.left}
                y={M.top}
                width={plotW}
                height={plotH}
                fill="transparent"
                onPointerMove={hover.onPointerMove}
                onPointerLeave={hover.onPointerLeave}
              />
            </Frame>
          </svg>
        ) : (
          <div style={{ height: HEIGHT }} />
        )}
        {hover.index !== null ? (
          <Tooltip
            x={xOf(hover.index)}
            width={width}
            title={formatDay(days[hover.index] ?? '')}
            rows={series.map((s) => ({
              key: s.key,
              label: s.label,
              color: s.color,
              value: formatNumber(s.values[hover.index ?? 0] ?? 0),
            }))}
          />
        ) : null}
      </div>
      <DataTable {...props} />
    </div>
  );
}

/** Batang bertumpuk per hari; urutan seri tetap dari bawah ke atas. */
export function StackedBars(props: ChartProps) {
  const { days, series, formatDay, formatNumber, label } = props;
  const [ref, width] = useWidth<HTMLDivElement>();
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = HEIGHT - M.top - M.bottom;
  const totals = days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));
  const slot = days.length > 0 ? plotW / days.length : 0;
  const barW = Math.max(2, Math.min(24, slot - 2));
  const hover = useHoverIndex(days.length, plotW, 'band');
  const xOf = (i: number) => M.left + i * slot + (slot - barW) / 2;

  return (
    <div className="ka-viz">
      <Legend series={series} />
      <div ref={ref} className="relative mt-2">
        {width > 0 ? (
          <svg width={width} height={HEIGHT} role="img" aria-label={label}>
            <Frame
              width={width}
              max={max}
              days={days}
              formatDay={formatDay}
              formatNumber={formatNumber}
            >
              {days.map((day, i) => {
                let base = M.top + plotH;
                const parts = series
                  .map((s) => ({ s, h: ((s.values[i] ?? 0) / max) * plotH }))
                  .filter((p) => p.h > 0);
                return (
                  <g key={day} opacity={hover.index === null || hover.index === i ? 1 : 0.55}>
                    {parts.map(({ s, h }, k) => {
                      const y = base - h;
                      // Celah 2px berwarna permukaan antarsegmen (dipotong dari alas segmen atas).
                      const segH = h - (k > 0 ? Math.min(2, h / 2) : 0);
                      base = y;
                      return k === parts.length - 1 ? (
                        <path
                          key={s.key}
                          d={roundedTopBar(xOf(i), y, barW, segH, 4)}
                          fill={s.color}
                        />
                      ) : (
                        <rect
                          key={s.key}
                          x={xOf(i)}
                          y={y}
                          width={barW}
                          height={segH}
                          fill={s.color}
                        />
                      );
                    })}
                  </g>
                );
              })}
              <rect
                x={M.left}
                y={M.top}
                width={plotW}
                height={plotH}
                fill="transparent"
                onPointerMove={hover.onPointerMove}
                onPointerLeave={hover.onPointerLeave}
              />
            </Frame>
          </svg>
        ) : (
          <div style={{ height: HEIGHT }} />
        )}
        {hover.index !== null ? (
          <Tooltip
            x={xOf(hover.index) + barW / 2}
            width={width}
            title={`${formatDay(days[hover.index] ?? '')} · ${formatNumber(totals[hover.index] ?? 0)}`}
            rows={series.map((s) => ({
              key: s.key,
              label: s.label,
              color: s.color,
              value: formatNumber(s.values[hover.index ?? 0] ?? 0),
            }))}
          />
        ) : null}
      </div>
      <DataTable {...props} />
    </div>
  );
}

/** Kotak angka utama (tanpa grafik). */
export function StatTile({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn('rounded-lg border border-border bg-surface px-3 py-2.5', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-2xl font-semibold tabular-nums">{value}</div>
      {hint ? <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}
