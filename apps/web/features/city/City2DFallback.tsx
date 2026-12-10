"use client";

import React from "react";
import type { CityLayout } from "@consequenceos/city-layout";
import type { DependencyEdge, OperationalState, SystemEntity } from "@consequenceos/shared-contracts";
import { STATE_COLORS } from "@consequenceos/shared-contracts";

export function City2DFallback({
  layout,
  systems,
  dependencies,
  liveStates,
  activeFallbackDeps,
  selectedSystemId,
  onSelectSystem,
  highlightedIds,
}: {
  layout: CityLayout;
  systems: SystemEntity[];
  dependencies: DependencyEdge[];
  liveStates: Record<string, OperationalState>;
  activeFallbackDeps: Set<string>;
  selectedSystemId: string | null;
  onSelectSystem: (id: string) => void;
  highlightedIds: Set<string>;
}) {
  const sysMap = new Map(systems.map((s) => [s.id, s]));
  const scale = 14;
  const minX = layout.bounds.minX * scale;
  const minZ = layout.bounds.minZ * scale;
  const width = Math.max(400, (layout.bounds.maxX - layout.bounds.minX) * scale);
  const height = Math.max(300, (layout.bounds.maxZ - layout.bounds.minZ) * scale);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-800 bg-[#050811]">
      <div className="absolute left-3 top-3 z-10 rounded-md border border-slate-700/80 bg-[#0B1120]/90 px-2.5 py-1 text-[11px] text-slate-300">
        2D Dependency Twin View
      </div>
      <svg viewBox={`${minX} ${minZ} ${width} ${height}`} className="h-full w-full">
        {/* Districts */}
        {layout.districts.map((d) => (
          <g key={d.department_id}>
            <rect
              x={(d.center[0] - d.width / 2) * scale}
              y={(d.center[2] - d.depth / 2) * scale}
              width={d.width * scale}
              height={d.depth * scale}
              rx={12}
              fill="#0B1120"
              stroke={d.color_hex}
              strokeOpacity={0.4}
              strokeWidth={1.5}
            />
            <text
              x={(d.center[0] - d.width / 2 + 0.8) * scale}
              y={(d.center[2] - d.depth / 2 + 1.4) * scale}
              fill={d.color_hex}
              fontSize={12}
              fontWeight={600}
            >
              {d.name}
            </text>
          </g>
        ))}

        {/* Roads */}
        {layout.roads.map((road) => {
          const srcState = liveStates[road.source_system_id] ?? "healthy";
          const isFallback = activeFallbackDeps.has(road.dependency_id);
          const stroke = isFallback
            ? "#10B981"
            : srcState === "unavailable"
              ? "#EF4444"
              : srcState === "degraded"
                ? "#F97316"
                : "#334155";
          const pts = road.points.map((p) => `${p[0] * scale},${p[2] * scale}`).join(" ");
          return (
            <polyline
              key={road.dependency_id}
              points={pts}
              fill="none"
              stroke={stroke}
              strokeWidth={Math.max(1.5, road.width * 8)}
              strokeOpacity={0.85}
              strokeDasharray={road.required ? undefined : "5 4"}
            />
          );
        })}

        {/* Buildings */}
        {layout.buildings.map((b) => {
          const sys = sysMap.get(b.system_id);
          if (!sys) return null;
          const st = liveStates[b.system_id] ?? sys.operational_status;
          const color = STATE_COLORS[st];
          const isSelected = selectedSystemId === b.system_id;
          const isDimmed = highlightedIds.size > 0 && !highlightedIds.has(b.system_id);
          return (
            <g
              key={b.system_id}
              onClick={() => onSelectSystem(b.system_id)}
              className="cursor-pointer"
              opacity={isDimmed ? 0.25 : 1}
            >
              <rect
                x={(b.position[0] - b.width / 2) * scale}
                y={(b.position[2] - b.depth / 2) * scale}
                width={b.width * scale}
                height={b.depth * scale}
                rx={5}
                fill="#111827"
                stroke={isSelected ? "#38BDF8" : color}
                strokeWidth={isSelected ? 3 : 2}
              />
              <circle
                cx={b.position[0] * scale}
                cy={b.position[2] * scale}
                r={5}
                fill={color}
              />
              <text
                x={b.position[0] * scale}
                y={(b.position[2] + b.depth / 2 + 1.1) * scale}
                textAnchor="middle"
                fill="#E2E8F0"
                fontSize={10}
                fontWeight={500}
              >
                {sys.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
