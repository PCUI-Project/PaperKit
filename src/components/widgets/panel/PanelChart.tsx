"use client";

import { useState, type ReactNode } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { PanelChartConfig } from "@/schemas/widget";

const COLORS = [
  "#4f46e5",
  "#7c3aed",
  "#0891b2",
  "#0d9488",
  "#d97706",
  "#16a34a",
  "#2563eb",
  "#dc2626",
];

interface PanelChartProps {
  config: PanelChartConfig;
  headerActions?: ReactNode;
}

export function PanelChart({ config, headerActions }: PanelChartProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="w-full rounded-md border border-border bg-card overflow-hidden shadow-sm">
      <div
        className="flex items-center gap-2 px-3 py-2 cursor-pointer select-none bg-muted/30 border-b border-border"
        onClick={() => setCollapsed((c) => !c)}
      >
        <span className="text-sm font-semibold text-foreground/75 truncate flex-1 min-w-0">
          {config.title}
        </span>
        {headerActions && (
          <div
            className="flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {headerActions}
          </div>
        )}
        <span className="text-muted-foreground/50 text-[10px] shrink-0">
          {collapsed ? "▸" : "▾"}
        </span>
      </div>

      {!collapsed && (
        <div className="px-3 py-3">
          <ChartBody config={config} />
        </div>
      )}
    </div>
  );
}

function ChartBody({ config }: { config: PanelChartConfig }) {
  const height = 200;

  switch (config.chart_type) {
    case "bar":
      return <BarBody config={config} height={height} />;
    case "line":
      return <LineBody config={config} height={height} />;
    case "scatter":
      return <ScatterBody config={config} height={height} />;
    case "pie":
      return <PieBody config={config} height={height} />;
    case "network":
      return <NetworkBody config={config} height={220} />;
    default:
      return null;
  }
}

function tickStyle() {
  return { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
}

function BarBody({ config, height }: { config: PanelChartConfig; height: number }) {
  const series = config.series ?? [];
  const keys = series.map((s) => s.name);
  const allX = Array.from(
    new Set(series.flatMap((s) => s.data.map((d) => String(d.x))))
  );
  const data = allX.map((x) => {
    const row: Record<string, unknown> = { x };
    series.forEach((s) => {
      const point = s.data.find((d) => String(d.x) === x);
      row[s.name] = point?.y;
    });
    return row;
  });

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 4, left: -10 }}>
        <CartesianGrid
          strokeDasharray="2 4"
          stroke="hsl(var(--border))"
          strokeOpacity={0.5}
        />
        <XAxis dataKey="x" tick={tickStyle()} />
        <YAxis
          tick={tickStyle()}
          label={
            config.y_axis
              ? {
                  value: config.y_axis.label,
                  angle: -90,
                  position: "insideLeft",
                  style: { fontSize: 9 },
                }
              : undefined
          }
        />
        <Tooltip
          contentStyle={{
            fontSize: 12,
            borderRadius: 6,
            boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
          }}
        />
        {keys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
        {keys.map((key, i) => (
          <Bar
            key={key}
            dataKey={key}
            fill={series[i]?.color ?? COLORS[i % COLORS.length]}
            radius={[3, 3, 0, 0]}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function LineBody({ config, height }: { config: PanelChartConfig; height: number }) {
  const series = config.series ?? [];
  const allX = Array.from(
    new Set(series.flatMap((s) => s.data.map((d) => String(d.x))))
  );
  const data = allX.map((x) => {
    const row: Record<string, unknown> = { x };
    series.forEach((s) => {
      const point = s.data.find((d) => String(d.x) === x);
      row[s.name] = point?.y;
    });
    return row;
  });

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 4, right: 4, bottom: 4, left: -10 }}>
        <CartesianGrid
          strokeDasharray="2 4"
          stroke="hsl(var(--border))"
          strokeOpacity={0.5}
        />
        <XAxis dataKey="x" tick={tickStyle()} />
        <YAxis tick={tickStyle()} />
        <Tooltip
          contentStyle={{
            fontSize: 12,
            borderRadius: 6,
            boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
          }}
        />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
        {series.map((s, i) => (
          <Line
            key={s.name}
            type="monotone"
            dataKey={s.name}
            stroke={s.color ?? COLORS[i % COLORS.length]}
            strokeWidth={2.5}
            dot={{ r: 2 }}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

function ScatterBody({
  config,
  height,
}: {
  config: PanelChartConfig;
  height: number;
}) {
  const series = config.series ?? [];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ top: 4, right: 4, bottom: 4, left: -10 }}>
        <CartesianGrid
          strokeDasharray="2 4"
          stroke="hsl(var(--border))"
          strokeOpacity={0.5}
        />
        <XAxis
          dataKey="x"
          type="number"
          name={config.x_axis?.label ?? "x"}
          tick={tickStyle()}
        />
        <YAxis
          dataKey="y"
          type="number"
          name={config.y_axis?.label ?? "y"}
          tick={tickStyle()}
        />
        <Tooltip
          cursor={{ strokeDasharray: "3 3" }}
          contentStyle={{ fontSize: 11 }}
        />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
        {series.map((s, i) => (
          <Scatter
            key={s.name}
            name={s.name}
            data={s.data}
            fill={s.color ?? COLORS[i % COLORS.length]}
          />
        ))}
      </ScatterChart>
    </ResponsiveContainer>
  );
}

function PieBody({ config, height }: { config: PanelChartConfig; height: number }) {
  const series = config.series?.[0];
  if (!series) return null;
  const data = series.data.map((d) => ({ name: String(d.x), value: d.y }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          cx="50%"
          cy="50%"
          outerRadius={60}
          label={({ name, percent }) =>
            `${name} ${((percent ?? 0) * 100).toFixed(0)}%`
          }
          labelLine={false}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={COLORS[i % COLORS.length]} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={{
            fontSize: 12,
            borderRadius: 6,
            boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
          }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}

function NetworkBody({
  config,
  height,
}: {
  config: PanelChartConfig;
  height: number;
}) {
  const rawNodes = config.nodes ?? [];
  const rawEdges = config.edges ?? [];

  const nodes: Node[] = rawNodes.map((n, i) => {
    const angle = (i / Math.max(1, rawNodes.length)) * Math.PI * 2;
    const radius = 85;
    return {
      id: n.id,
      position: {
        x: 130 + Math.cos(angle) * radius,
        y: 80 + Math.sin(angle) * radius,
      },
      data: { label: n.label },
      style: {
        background: COLORS[i % COLORS.length],
        color: "#fff",
        borderRadius: 6,
        fontSize: 10,
        padding: "4px 8px",
        border: "none",
      },
    };
  });

  const edges: Edge[] = rawEdges.map((e, i) => ({
    id: `ne-${i}`,
    source: e.source,
    target: e.target,
    label: e.label,
    type: "smoothstep",
    style: { strokeWidth: 1.5 },
  }));

  return (
    <div style={{ height }} className="rounded border border-border/60 overflow-hidden">
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={16} size={1} color="hsl(var(--muted-foreground) / 0.18)" />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}
