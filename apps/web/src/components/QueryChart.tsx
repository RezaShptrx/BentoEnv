import type { QueryResult } from '@simpledb/core';
import { BarChart3, LineChart, PieChart } from 'lucide-react';
import { useMemo, useState } from 'react';

interface QueryChartProps {
  result: QueryResult;
}

const CHART_COLORS = ['#22C55E', '#38BDF8', '#F59E0B', '#F97316', '#A78BFA', '#EC4899'];

export function QueryChart({ result }: QueryChartProps) {
  const numericColumns = useMemo(() => {
    if (result.rows.length === 0) return [];
    return result.columns.filter((col) =>
      result.rows.some((r) => {
        const v = r[col];
        return typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)));
      }),
    );
  }, [result]);

  const labelColumns = useMemo(
    () => result.columns.filter((c) => !numericColumns.includes(c)),
    [result.columns, numericColumns],
  );

  const [chartType, setChartType] = useState<'bar' | 'line' | 'pie'>('bar');
  const [labelCol, setLabelCol] = useState(labelColumns[0] ?? result.columns[0] ?? '');
  const [valueCol, setValueCol] = useState(numericColumns[0] ?? '');

  if (numericColumns.length === 0 || result.rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-8 text-center text-xs text-[var(--color-muted-foreground)]">
        Hasil query harus memiliki minimal 1 baris dan 1 kolom angka (misal <code>COUNT(*)</code> atau <code>SUM()</code>) untuk ditampilkan sebagai grafik.
      </div>
    );
  }

  const activeValueCol = numericColumns.includes(valueCol) ? valueCol : numericColumns[0];
  const activeLabelCol = result.columns.includes(labelCol)
    ? labelCol
    : (labelColumns[0] ?? result.columns[0]);

  const items = result.rows.slice(0, 20).map((r, i) => ({
    label: String(r[activeLabelCol] ?? `#${i + 1}`),
    value: Number(r[activeValueCol] ?? 0),
  }));

  const maxVal = Math.max(1, ...items.map((d) => Math.abs(d.value)));
  const totalVal = Math.max(1, items.reduce((sum, d) => sum + Math.max(0, d.value), 0));

  return (
    <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[var(--color-muted-foreground)]">Label:</label>
          <select
            value={activeLabelCol}
            onChange={(e) => setLabelCol(e.target.value)}
            className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 font-mono"
          >
            {result.columns.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <label className="ml-2 text-[var(--color-muted-foreground)]">Nilai:</label>
          <select
            value={activeValueCol}
            onChange={(e) => setValueCol(e.target.value)}
            className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 font-mono"
          >
            {numericColumns.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center rounded border border-[var(--color-border)] bg-[var(--color-background)] p-0.5">
          {(
            [
              { id: 'bar', label: 'Batang', icon: BarChart3 },
              { id: 'line', label: 'Garis', icon: LineChart },
              { id: 'pie', label: 'Lingkaran', icon: PieChart },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setChartType(id)}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs ${
                chartType === id
                  ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                  : 'text-[var(--color-muted-foreground)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {chartType === 'bar' && (
        <div className="space-y-2 pt-2">
          {items.map((item, idx) => {
            const pct = Math.max(2, Math.round((Math.max(0, item.value) / maxVal) * 100));
            return (
              <div key={idx} className="grid grid-cols-12 items-center gap-2 text-xs">
                <span className="col-span-3 truncate font-mono text-[var(--color-muted-foreground)]" title={item.label}>
                  {item.label}
                </span>
                <div className="col-span-7 h-5 overflow-hidden rounded bg-[var(--color-background)]">
                  <div
                    className="h-full rounded transition-all"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                    }}
                  />
                </div>
                <span className="col-span-2 text-right font-mono font-semibold text-[var(--color-foreground)]">
                  {item.value.toLocaleString('id-ID')}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {chartType === 'line' && (
        <div className="overflow-x-auto pt-2">
          <svg viewBox="0 0 600 220" className="h-56 w-full min-w-[400px]">
            <line x1="40" y1="180" x2="580" y2="180" stroke="var(--color-border)" />
            <line x1="40" y1="20" x2="40" y2="180" stroke="var(--color-border)" />
            <polyline
              fill="none"
              stroke="#22C55E"
              strokeWidth="2.5"
              points={items
                .map((d, idx) => {
                  const x = 50 + (idx * 510) / Math.max(1, items.length - 1);
                  const y = 175 - (Math.max(0, d.value) / maxVal) * 145;
                  return `${x},${y}`;
                })
                .join(' ')}
            />
            {items.map((d, idx) => {
              const x = 50 + (idx * 510) / Math.max(1, items.length - 1);
              const y = 175 - (Math.max(0, d.value) / maxVal) * 145;
              return (
                <g key={idx}>
                  <circle cx={x} cy={y} r="4" fill="#38BDF8">
                    <title>{`${d.label}: ${d.value}`}</title>
                  </circle>
                  <text
                    x={x}
                    y="198"
                    textAnchor="middle"
                    fill="var(--color-muted-foreground)"
                    fontSize="10"
                  >
                    {d.label.slice(0, 8)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {chartType === 'pie' && (
        <div className="flex flex-wrap items-center justify-center gap-6 pt-2">
          <svg viewBox="-110 -110 220 220" className="h-48 w-48 shrink-0">
            {(() => {
              let angle = 0;
              return items.map((d, idx) => {
                const slice = (Math.max(0, d.value) / totalVal) * Math.PI * 2;
                const x1 = Math.cos(angle) * 95;
                const y1 = Math.sin(angle) * 95;
                const end = angle + slice;
                const x2 = Math.cos(end) * 95;
                const y2 = Math.sin(end) * 95;
                const largeArc = slice > Math.PI ? 1 : 0;
                const pathData =
                  items.length === 1
                    ? 'M 0,-95 A 95,95 0 1,1 -0.01,-95 Z'
                    : `M 0,0 L ${x1},${y1} A 95,95 0 ${largeArc},1 ${x2},${y2} Z`;
                angle = end;
                return (
                  <path
                    key={idx}
                    d={pathData}
                    fill={CHART_COLORS[idx % CHART_COLORS.length]}
                    stroke="var(--color-card)"
                    strokeWidth="2"
                  >
                    <title>{`${d.label}: ${d.value}`}</title>
                  </path>
                );
              });
            })()}
          </svg>
          <ul className="space-y-1.5 text-xs">
            {items.map((d, idx) => (
              <li key={idx} className="flex items-center gap-2">
                <span
                  className="inline-block h-3 w-3 rounded-sm"
                  style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                />
                <span className="font-mono text-[var(--color-foreground)]">{d.label}</span>
                <span className="font-mono text-[var(--color-muted-foreground)]">
                  ({Math.round((Math.max(0, d.value) / totalVal) * 100)}%)
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
