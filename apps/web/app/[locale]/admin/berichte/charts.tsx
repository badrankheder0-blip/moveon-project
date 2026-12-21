"use client";

import { useState, type CSSProperties, type ReactNode } from "react";

/**
 * The Statistics page's charts, drawn with plain HTML, CSS and inline SVG
 * (no chart library): columns, stacked columns, lines, a heatmap, ranked
 * bars and a segmented bar, each with a hover/focus readout, and a card that
 * swaps any chart for its table.
 *
 * Marks follow one spec: columns at most 24px wide with a 4px rounded top on
 * a single baseline, 2px lines, 8px dots with a 2px white ring, solid
 * hairline grids, a 2px white gap between touching fills. Time runs left to
 * right in every language, so plots are `dir="ltr"`; their words are not.
 */

export const ACCENT = "#d71635";
export const INK = "#252b28";
const TEXT2 = "#4a514d";
const MUTED = "#686c65";
const MUTED2 = "#686c65";
const GRID = "#eef0ea";
const AXIS = "#cfd3cb";
const EMPTY_CELL = "#f5f5f0";
/** The y-axis gutter: room for "€27.4k". */
const GUTTER = 48;

/** A round top for an axis: 0, half and the top are clean numbers. */
export function niceMax(top: number, opts: { integer?: boolean | undefined; fallback?: number | undefined } = {}): number {
  if (!(top > 0)) return opts.fallback ?? (opts.integer ? 4 : 100);
  if (opts.integer && top <= 10) return Math.max(2, Math.ceil(top / 2) * 2);
  const power = 10 ** Math.floor(Math.log10(top));
  for (const m of [1, 2, 4, 5, 10]) if (top <= m * power * (1 + 1e-9)) return m * power;
  return 10 * power;
}

// ── Card & table ───────────────────────────────────────────────────────────

export interface TableView {
  head: string[];
  rows: (string | number)[][];
}

export function ChartCard({
  title,
  sub,
  aside,
  table,
  toggle,
  wide = false,
  children,
}: {
  title: string;
  sub?: ReactNode;
  aside?: ReactNode;
  /** The chart's numbers as a table, reachable without hovering. */
  table?: TableView;
  toggle?: { table: string; chart: string };
  /** Spans the whole row of the grid. */
  wide?: boolean;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <div className="a-card" style={{ display: "flex", flexDirection: "column", gap: 14, gridColumn: wide ? "1 / -1" : undefined }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0, flex: "1 1 200px" }}>
          <h2>{title}</h2>
          {sub ? (
            <p className="a-card-sub" style={{ marginTop: 3 }}>
              {sub}
            </p>
          ) : null}
        </div>
        {aside || (table && toggle) ? (
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            {aside}
            {table && toggle ? (
              <button type="button" className="a-link-btn" aria-pressed={showTable} onClick={() => setShowTable((v) => !v)}>
                {showTable ? toggle.chart : toggle.table}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {showTable && table ? <DataTable {...table} /> : children}
    </div>
  );
}

export function DataTable({ head, rows }: TableView) {
  const cell: CSSProperties = { padding: "7px 8px", borderTop: `1px solid ${GRID}`, whiteSpace: "nowrap" };
  return (
    <div style={{ overflowX: "auto", maxHeight: 340, overflowY: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} style={{ ...cell, borderTop: 0, textAlign: i === 0 ? "start" : "end", fontWeight: 650, color: MUTED, fontSize: 11 }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((v, i) => (
                <td key={i} className={i === 0 ? undefined : "a-num"} style={{ ...cell, textAlign: i === 0 ? "start" : "end", color: i === 0 ? INK : TEXT2 }}>
                  <span dir="auto">{v}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: 12.5, color: MUTED, padding: "18px 0" }}>{children}</p>;
}

// ── Shared pieces ──────────────────────────────────────────────────────────

/** The hover readout: the value leads, the label follows. Kept inside the plot at its edges. */
function Tip({ index, count, bottom, children }: { index: number; count: number; bottom: string; children: ReactNode }) {
  const pos: CSSProperties =
    count > 2 && index < count * 0.2
      ? { left: `${(index / count) * 100}%` }
      : count > 2 && index >= count * 0.8
        ? { right: `${((count - index - 1) / count) * 100}%` }
        : { left: `${((index + 0.5) / count) * 100}%`, transform: "translateX(-50%)" };
  return (
    <div
      style={{
        position: "absolute",
        bottom,
        zIndex: 5,
        ...pos,
        padding: "7px 10px",
        borderRadius: 7,
        background: INK,
        color: "#ffffff",
        whiteSpace: "nowrap",
        boxShadow: "0 8px 24px #00000030",
        pointerEvents: "none",
        fontSize: 12,
        display: "flex",
        flexDirection: "column",
        gap: 3,
      }}
    >
      {children}
    </div>
  );
}

function TipRow({ colour, value, name, line = false }: { colour: string; value: string; name: string; line?: boolean }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
      <i style={{ display: "block", width: line ? 12 : 8, height: line ? 2 : 8, borderRadius: line ? 1 : 2, background: colour, flex: "none" }} />
      <b className="a-num" style={{ fontWeight: 650 }} dir="ltr">
        {value}
      </b>
      <small style={{ color: "#d6d9d1", fontSize: 11 }} dir="auto">
        {name}
      </small>
    </span>
  );
}

function YAxis({ max, format }: { max: number; format: (v: number) => string }) {
  return (
    <>
      {[1, 0.5, 0].map((f) => (
        <div key={f} style={{ position: "absolute", left: 0, right: 0, top: `${(1 - f) * 100}%`, borderTop: `1px solid ${f === 0 ? AXIS : GRID}` }}>
          <span className="a-num" style={{ position: "absolute", right: "100%", top: -7, paddingRight: 8, fontSize: 10.5, color: MUTED2, whiteSpace: "nowrap" }}>
            {format(max * f)}
          </span>
        </div>
      ))}
    </>
  );
}

function XLabels({ labels, every }: { labels: string[]; every: number }) {
  return (
    <div style={{ display: "flex", gap: 2, marginLeft: GUTTER }}>
      {labels.map((label, i) => (
        <span key={i} style={{ flex: 1, minWidth: 0, textAlign: "center", fontSize: 10.5, color: MUTED2, whiteSpace: "nowrap", overflow: "visible" }}>
          {/* Every n-th label, and the last one when it has room after the one before. */}
          {i % every === 0 || (i === labels.length - 1 && i % every >= every / 2) ? label : ""}
        </span>
      ))}
    </div>
  );
}

// ── Columns ────────────────────────────────────────────────────────────────

export interface Point {
  label: string;
  full: string;
  value: number;
}

/**
 * One series of columns on one baseline. The tallest column carries its
 * value; the rest are on the axis, the tooltip and the table.
 */
export function ColumnChart({
  points,
  format,
  axis,
  integer = false,
  height = 200,
  colour = ACCENT,
  highlight,
  every,
}: {
  points: Point[];
  format: (v: number) => string;
  axis: (v: number) => string;
  integer?: boolean;
  height?: number;
  colour?: string;
  /** Paints this column in the accent and the others in ink (emphasis). */
  highlight?: number;
  /** Prints every n-th x label; every label fits at about eight. */
  every?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const top = Math.max(0, ...points.map((p) => p.value));
  const max = niceMax(top, { integer });
  const maxIndex = top > 0 ? points.findIndex((p) => p.value === top) : -1;
  const hovered = hover != null ? points[hover] : undefined;

  return (
    <div dir="ltr" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ position: "relative", height, marginLeft: GUTTER, marginTop: 16 }}>
        <YAxis max={max} format={axis} />
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "flex-end", gap: 2 }}>
          {points.map((p, i) => {
            const h = (p.value / max) * 100;
            const fill = highlight == null ? colour : i === highlight ? ACCENT : INK;
            return (
              <div
                key={i}
                role="img"
                tabIndex={0}
                aria-label={`${p.full}: ${format(p.value)}`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                style={{ position: "relative", flex: 1, minWidth: 0, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center", outline: "none" }}
              >
                <div
                  style={{
                    width: "100%",
                    maxWidth: 24,
                    height: `${h}%`,
                    minHeight: p.value > 0 ? 2 : 0,
                    background: fill,
                    opacity: hover == null || hover === i ? 1 : 0.45,
                    borderRadius: "4px 4px 0 0",
                    transition: "opacity .15s",
                  }}
                />
                {i === maxIndex && hover == null ? (
                  <span className="a-num" style={{ position: "absolute", bottom: `calc(${h}% + 4px)`, fontSize: 10.5, fontWeight: 650, color: TEXT2, whiteSpace: "nowrap" }}>
                    {format(p.value)}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
        {hovered && hover != null ? (
          <Tip index={hover} count={n} bottom={`calc(${(hovered.value / max) * 100}% + 10px)`}>
            <b className="a-num" style={{ fontSize: 13, fontWeight: 650 }}>
              {format(hovered.value)}
            </b>
            <small style={{ fontSize: 10.5, color: "#d6d9d1" }} dir="auto">
              {hovered.full}
            </small>
          </Tip>
        ) : null}
      </div>
      <XLabels labels={points.map((p) => p.label)} every={every ?? Math.max(1, Math.ceil(n / 8))} />
    </div>
  );
}

// ── Stacked columns ────────────────────────────────────────────────────────

export interface Series {
  key: string;
  name: string;
  colour: string;
  values: (number | null)[];
}

export function Legend({ items, line = false }: { items: { key: string; name: string; colour: string; value?: string }[]; line?: boolean }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
      {items.map((s) => (
        <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12, color: INK }}>
          <i style={{ display: "block", width: line ? 14 : 10, height: line ? 2 : 10, borderRadius: line ? 1 : 3, background: s.colour, flex: "none" }} />
          {s.name}
          {s.value ? (
            <b className="a-num" style={{ fontWeight: 650, color: TEXT2 }} dir="ltr">
              {s.value}
            </b>
          ) : null}
        </span>
      ))}
    </div>
  );
}

/** Columns split by series, a 2px white gap between the parts; the tooltip lists every part. */
export function StackedColumns({
  buckets,
  series,
  format,
  axis,
  totalLabel,
  height = 200,
}: {
  buckets: { label: string; full: string }[];
  series: Series[];
  format: (v: number) => string;
  axis: (v: number) => string;
  totalLabel: string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = buckets.length;
  const totals = buckets.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Legend items={series.map((s) => ({ key: s.key, name: s.name, colour: s.colour, value: format(s.values.reduce<number>((a, v) => a + (v ?? 0), 0)) }))} />
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ position: "relative", height, marginLeft: GUTTER, marginTop: 6 }}>
          <YAxis max={max} format={axis} />
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "flex-end", gap: 2 }}>
            {buckets.map((b, i) => {
              const total = totals[i] ?? 0;
              const parts = series.filter((s) => (s.values[i] ?? 0) > 0);
              return (
                <div
                  key={i}
                  role="img"
                tabIndex={0}
                  aria-label={`${b.full}: ${format(total)}`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  style={{ position: "relative", flex: 1, minWidth: 0, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center", outline: "none" }}
                >
                  <div
                    style={{
                      width: "100%",
                      maxWidth: 24,
                      height: `${(total / max) * 100}%`,
                      display: "flex",
                      flexDirection: "column-reverse",
                      gap: parts.length > 1 ? 2 : 0,
                      opacity: hover == null || hover === i ? 1 : 0.45,
                      transition: "opacity .15s",
                    }}
                  >
                    {parts.map((s, k) => (
                      <div
                        key={s.key}
                        style={{ flex: `${s.values[i] ?? 0} 0 0`, minHeight: 2, background: s.colour, borderRadius: k === parts.length - 1 ? "4px 4px 0 0" : 0 }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {hover != null ? (
            <Tip index={hover} count={n} bottom={`calc(${((totals[hover] ?? 0) / max) * 100}% + 10px)`}>
              <small style={{ fontSize: 10.5, color: "#d6d9d1" }} dir="auto">
                {buckets[hover]?.full}
              </small>
              <TipRow colour="transparent" value={format(totals[hover] ?? 0)} name={totalLabel} />
              {series.map((s) => (
                <TipRow key={s.key} colour={s.colour} value={format(s.values[hover] ?? 0)} name={s.name} />
              ))}
            </Tip>
          ) : null}
        </div>
        <XLabels labels={buckets.map((b) => b.label)} every={Math.max(1, Math.ceil(n / 8))} />
      </div>
    </div>
  );
}

// ── Lines ──────────────────────────────────────────────────────────────────

/**
 * One or more series on one y-axis. A missing value (null) breaks the line.
 * A vertical hairline follows the pointer to the nearest slot and the
 * tooltip lists every series there.
 */
export function LineChart({
  buckets,
  series,
  format,
  axis,
  height = 180,
  fallbackMax,
  fixedMax,
}: {
  buckets: { label: string; full: string }[];
  series: Series[];
  format: (v: number) => string;
  axis: (v: number) => string;
  height?: number;
  fallbackMax?: number;
  /** A fixed top, for rates that should not look dramatic at 3%. */
  fixedMax?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = buckets.length;
  const top = Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const max = fixedMax ?? niceMax(top, { fallback: fallbackMax });
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (v: number) => (1 - Math.min(v, max) / max) * 100;
  const single = series.length === 1;

  const segments = (values: (number | null)[]) => {
    const out: { i: number; v: number }[][] = [];
    let run: { i: number; v: number }[] = [];
    values.forEach((v, i) => {
      if (v == null) {
        if (run.length) out.push(run);
        run = [];
      } else run.push({ i, v });
    });
    if (run.length) out.push(run);
    return out;
  };

  const dot = (key: string, i: number, v: number, colour: string) => (
    <span
      key={key}
      style={{
        position: "absolute",
        left: `${x(i)}%`,
        top: `${y(v)}%`,
        width: 8,
        height: 8,
        borderRadius: "50%",
        background: colour,
        boxShadow: "0 0 0 2px #ffffff",
        transform: "translate(-50%,-50%)",
        pointerEvents: "none",
      }}
    />
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {single ? null : <Legend items={series.map((s) => ({ key: s.key, name: s.name, colour: s.colour }))} line />}
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ position: "relative", height, marginLeft: GUTTER, marginTop: 8 }}>
          <YAxis max={max} format={axis} />
          {hover != null ? <div style={{ position: "absolute", top: 0, bottom: 0, left: `${x(hover)}%`, borderLeft: `1px solid ${AXIS}` }} /> : null}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }} aria-hidden="true">
            {series.map((s) =>
              segments(s.values).map((run, r) => {
                const pts = run.map((p) => `${x(p.i).toFixed(2)},${y(p.v).toFixed(2)}`).join(" ");
                const first = run[0]!;
                const last = run[run.length - 1]!;
                return (
                  <g key={`${s.key}-${r}`}>
                    {single && run.length > 1 ? <polygon points={`${x(first.i).toFixed(2)},100 ${pts} ${x(last.i).toFixed(2)},100`} fill={s.colour} fillOpacity={0.1} /> : null}
                    <polyline points={pts} fill="none" stroke={s.colour} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
                  </g>
                );
              }),
            )}
          </svg>
          {series.flatMap((s) =>
            segments(s.values).flatMap((run, r) => {
              // A lone point draws no line, so it gets its dot; every series ends on one.
              const marks: ReactNode[] = [];
              if (run.length === 1) marks.push(dot(`${s.key}-solo-${r}`, run[0]!.i, run[0]!.v, s.colour));
              return marks;
            }),
          )}
          {series.map((s) => {
            let last = -1;
            s.values.forEach((v, i) => {
              if (v != null) last = i;
            });
            return last >= 0 && hover == null ? dot(`${s.key}-end`, last, s.values[last]!, s.colour) : null;
          })}
          {hover != null ? series.map((s) => (s.values[hover] != null ? dot(`${s.key}-hover`, hover, s.values[hover]!, s.colour) : null)) : null}
          <div style={{ position: "absolute", inset: 0, display: "flex" }}>
            {buckets.map((b, i) => (
              <div
                key={i}
                role="img"
                tabIndex={0}
                aria-label={`${b.full}: ${series.map((s) => `${s.name} ${s.values[i] == null ? "—" : format(s.values[i]!)}`).join(", ")}`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                style={{ flex: 1, minWidth: 0, height: "100%", outline: "none" }}
              />
            ))}
          </div>
          {hover != null ? (
            <Tip index={hover} count={n} bottom="calc(100% + 6px)">
              <small style={{ fontSize: 10.5, color: "#d6d9d1" }} dir="auto">
                {buckets[hover]?.full}
              </small>
              {series.map((s) => (
                <TipRow key={s.key} colour={s.colour} value={s.values[hover] == null ? "—" : format(s.values[hover]!)} name={s.name} line />
              ))}
            </Tip>
          ) : null}
        </div>
        <XLabels labels={buckets.map((b) => b.label)} every={Math.max(1, Math.ceil(n / 8))} />
      </div>
    </div>
  );
}

// ── Heatmap ────────────────────────────────────────────────────────────────

/**
 * Rows × columns of counts in one hue, lighter to darker; empty cells in the
 * page's fill. Each row ends on its total. The hovered cell's number shows
 * under the grid.
 */
export function Heatmap({
  rows,
  cols,
  values,
  describe,
  hint,
  totalLabel,
  low,
  high,
  every = 2,
}: {
  rows: string[];
  cols: string[];
  values: number[][];
  describe: (row: number, col: number, value: number) => string;
  hint: string;
  totalLabel: string;
  low: string;
  high: string;
  every?: number;
}) {
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const max = Math.max(1, ...values.flat());
  const shade = (v: number) => (v > 0 ? `rgba(215, 22, 53, ${(0.12 + 0.88 * (v / max)).toFixed(3)})` : EMPTY_CELL);
  const template = `minmax(30px, auto) repeat(${cols.length}, minmax(9px, 1fr)) minmax(30px, auto)`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div dir="ltr" style={{ overflowX: "auto", paddingBottom: 2 }}>
      <div style={{ display: "grid", gridTemplateColumns: template, gap: 2, alignItems: "center", minWidth: 60 + cols.length * 11 }}>
        <span />
        {cols.map((c, i) => (
          <span key={c} className="a-num" style={{ fontSize: 10, color: MUTED2, textAlign: "center", whiteSpace: "nowrap", overflow: "visible" }}>
            {i % every === 0 ? c : ""}
          </span>
        ))}
        <span style={{ fontSize: 10, color: MUTED2, textAlign: "end", paddingLeft: 6 }}>{totalLabel}</span>
        {rows.map((row, r) => (
          <RowCells key={row} label={row}>
            {cols.map((_, c) => {
              const v = values[r]?.[c] ?? 0;
              const on = hover?.r === r && hover.c === c;
              return (
                <span
                  key={c}
                  role="img"
                tabIndex={0}
                  aria-label={describe(r, c, v)}
                  onMouseEnter={() => setHover({ r, c })}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover({ r, c })}
                  onBlur={() => setHover(null)}
                  style={{ display: "block", height: 22, borderRadius: 3, background: shade(v), outline: on ? `2px solid ${INK}` : "none", outlineOffset: 0 }}
                />
              );
            })}
            <b className="a-num" style={{ fontSize: 11.5, fontWeight: 650, color: TEXT2, textAlign: "end", paddingLeft: 6 }}>
              {(values[r] ?? []).reduce((a, b) => a + b, 0)}
            </b>
          </RowCells>
        ))}
      </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", minHeight: 20 }}>
        <span style={{ fontSize: 12, color: hover ? INK : MUTED, fontWeight: hover ? 600 : 400 }}>{hover ? describe(hover.r, hover.c, values[hover.r]?.[hover.c] ?? 0) : hint}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 10.5, color: MUTED2 }}>
          {low}
          <span dir="ltr" style={{ display: "inline-flex", gap: 2 }}>
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <i key={f} style={{ display: "block", width: 14, height: 10, borderRadius: 2, background: f === 0 ? EMPTY_CELL : `rgba(215, 22, 53, ${(0.12 + 0.88 * f).toFixed(3)})` }} />
            ))}
          </span>
          {high}
        </span>
      </div>
    </div>
  );
}

function RowCells({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span style={{ fontSize: 11, color: MUTED, whiteSpace: "nowrap", paddingRight: 6 }} dir="auto">
        {label}
      </span>
      {children}
    </>
  );
}

// ── Ranked bars ────────────────────────────────────────────────────────────

export interface BarRow {
  key: string;
  label: string;
  /** What the bar's length encodes. */
  value: number;
  /** The figure printed at the end of the row. */
  display: string;
  sub?: string;
  colour?: string;
  /** A swatch before the label, for rows that are also a colour key. */
  swatch?: string;
}

/** A name, a figure and a bar per row, bars on one baseline, largest first. */
export function BarList({ rows, max, colour = INK }: { rows: BarRow[]; max?: number; colour?: string }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {rows.map((row) => (
        <div key={row.key} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, fontSize: 12.5 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
              {row.swatch ? <i style={{ display: "block", width: 10, height: 10, borderRadius: 3, background: row.swatch, flex: "none" }} /> : null}
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}>{row.label}</span>
              {row.sub ? <small style={{ fontSize: 11, color: MUTED2, whiteSpace: "nowrap" }}>{row.sub}</small> : null}
            </span>
            <b className="a-num" style={{ fontWeight: 650, color: TEXT2, whiteSpace: "nowrap" }} dir="ltr">
              {row.display}
            </b>
          </div>
          <div className="a-bar">
            <div style={{ width: `${Math.max(row.value > 0 ? 1.5 : 0, Math.min(100, (row.value / top) * 100)).toFixed(1)}%`, background: row.colour ?? colour }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Segmented bar ──────────────────────────────────────────────────────────

export interface Part {
  key: string;
  name: string;
  value: number;
  colour: string;
  /** The amount, for the hover title and the legend. */
  display: string;
}

/** Fills that take near-black text rather than white. */
const DARK_TEXT_ON = new Set(["#d19a00", "#ffcb08"]);

/**
 * One whole split into parts: each part its own 28px block with its share
 * printed inside where it fits; the legend names the parts.
 */
export function SegBar({ parts, caption }: { parts: Part[]; caption?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {caption ? <span className="a-card-label">{caption}</span> : null}
      {total > 0 ? (
        <div style={{ display: "flex", gap: 2, height: 28 }}>
          {shown.map((p) => {
            const share = p.value / total;
            const text = `${Math.round(share * 100)}%`;
            return (
              <div
                key={p.key}
                role="img"
                tabIndex={0}
                title={`${p.name}: ${p.display} (${text})`}
                aria-label={`${p.name}: ${p.display} (${text})`}
                style={{
                  flex: `${p.value} 0 0`,
                  minWidth: 3,
                  borderRadius: 4,
                  background: p.colour,
                  color: DARK_TEXT_ON.has(p.colour) ? "#0b0b0b" : "#ffffff",
                  display: "flex",
                  alignItems: "center",
                  paddingInline: 8,
                  fontSize: 11.5,
                  fontWeight: 650,
                  whiteSpace: "nowrap",
                }}
              >
                {share >= 0.14 ? <span dir="ltr">{text}</span> : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ height: 28, borderRadius: 4, background: EMPTY_CELL }} />
      )}
    </div>
  );
}
