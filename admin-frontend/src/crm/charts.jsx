import React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const Legend = ({ items }) => (
  <div className="flex flex-wrap gap-x-4 gap-y-1">
    {items.map(([name, color, value]) => (
      <span key={name} className="inline-flex items-center gap-1.5 text-xs text-slate-600">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
        {name}
        {value !== undefined && <b className="text-slate-900">{value}</b>}
      </span>
    ))}
  </div>
);

function ChartTip({ active, payload, label: name, fmt, titleOf }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => p.value);
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="font-bold text-slate-900">{titleOf ? titleOf(name) : name}</p>
      {rows.length === 0 && <p className="text-slate-500">Nothing</p>}
      {rows.map((p) => (
        <p key={p.dataKey} className="mt-0.5 flex items-center justify-between gap-4 text-slate-600">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />{p.name}</span>
          <b className="tabular-nums text-slate-900">{fmt(p.value)}</b>
        </p>
      ))}
    </div>
  );
}

/** Columns, stacked or side by side. series: [key, name, colour] */
export function Columns({ data, x, series, stacked = false, fmt = (v) => v, axisFmt = fmt, tickFmt, titleOf, height = 220 }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid stroke="#f1f5f9" vertical={false} />
          <XAxis dataKey={x} tickFormatter={tickFmt} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} minTickGap={8} />
          <YAxis tickFormatter={axisFmt} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} width={44} allowDecimals={false} />
          <Tooltip cursor={{ fill: "#f8fafc" }} content={<ChartTip fmt={fmt} titleOf={titleOf || tickFmt} />} />
          {series.map(([key, name, color]) => (
            <Bar key={key} dataKey={key} name={name} fill={color} stackId={stacked ? "a" : undefined} stroke="#fff" strokeWidth={stacked ? 1 : 0} radius={stacked ? 2 : [4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

