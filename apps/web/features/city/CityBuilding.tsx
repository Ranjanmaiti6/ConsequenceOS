"use client";

import React, { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { CityHtml } from "./CityHtml";
import * as THREE from "three";
import {
  Activity,
  BarChart3,
  Cpu,
  Database,
  Globe,
  Layers,
  Server,
  Shield,
  Workflow,
} from "lucide-react";
import type { BuildingLayout } from "@consequenceos/city-layout";
import type { OperationalState, SystemCategory, SystemEntity } from "@consequenceos/shared-contracts";
import { STATE_COLORS } from "@consequenceos/shared-contracts";
import { getArchitecturalFacadeTextures, getRadialGlowTexture } from "./facadeTextures";

export type CityViewMode = "live" | "dependencies" | "impact" | "capacity";

interface CityBuildingProps {
  layout: BuildingLayout;
  system: SystemEntity;
  state: OperationalState;
  viewMode: CityViewMode;
  isSelected: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  isPulsing: boolean;
  reducedMotion: boolean;
  showLabelAlways: boolean;
  onSelect: (id: string) => void;
}

function getCategoryIcon(category: SystemCategory, name: string) {
  const lower = name.toLowerCase();
  if (lower.includes("analytics")) return BarChart3;
  if (lower.includes("marketing")) return Activity;
  switch (category) {
    case "database":
      return Database;
    case "auth":
      return Shield;
    case "api":
      return Cpu;
    case "infrastructure":
      return Server;
    case "workflow":
      return Workflow;
    case "external":
      return Globe;
    default:
      return Layers;
  }
}

export function CityBuilding({
  layout,
  system,
  state,
  viewMode,
  isSelected,
  isHighlighted,
  isDimmed,
  isPulsing,
  reducedMotion,
  showLabelAlways,
  onSelect,
}: CityBuildingProps) {
  const [hovered, setHovered] = useState(false);
  const pulseRef = useRef<THREE.Mesh>(null);
  const crownRef = useRef<THREE.Mesh>(null);

  const { map: facadeMap, emissiveMap: facadeEmissive } = useMemo(
    () => getArchitecturalFacadeTextures(),
    []
  );
  const glowTex = useMemo(() => getRadialGlowTexture(), []);

  const utilRatio = system.current_workload / Math.max(1, system.max_capacity);
  const capacityColor =
    utilRatio >= 0.9 ? "#EF4444" : utilRatio >= 0.7 ? "#F59E0B" : "#10B981";

  const statusColor =
    viewMode === "capacity" ? capacityColor : (STATE_COLORS[state] ?? "#10B981");

  const isDisabled = state === "unavailable" && viewMode !== "capacity";
  const accentColor = isDisabled
    ? "#EF4444"
    : state === "healthy" || state === "restored"
      ? viewMode === "capacity"
        ? capacityColor
        : "#60A5FA"
      : statusColor;

  const emissiveColor = useMemo(() => new THREE.Color(accentColor), [accentColor]);
  const windowEmissive = useMemo(
    () =>
      new THREE.Color(
        isDisabled ? "#450A0A" : state === "degraded" ? "#7C2D12" : "#FFFFFF"
      ),
    [isDisabled, state]
  );

  const trimIntensity = isDisabled
    ? 1.15
    : isSelected || hovered
      ? 1.4
      : isHighlighted
        ? 1.05
        : 0.75;

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.getElapsedTime();
    if (pulseRef.current && (isPulsing || isSelected)) {
      const s = 1 + Math.sin(t * 4.0) * 0.12;
      pulseRef.current.scale.set(s, s, 1);
    }
    if (crownRef.current && !isDisabled) {
      crownRef.current.rotation.y = t * 0.55;
    }
  });

  const { width, depth, height, category, position } = layout;
  const opacity = isDimmed ? 0.22 : 1.0;
  const baseY = 0.24;
  const Icon = getCategoryIcon(category, system.name);

  return (
    <group
      position={[position[0], 0, position[2]]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(system.id);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = "auto";
      }}
    >
      {/* Subtle Ambient Floor Glow */}
      <mesh position={[0, 0.23, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width * 2.2, depth * 2.2]} />
        <meshBasicMaterial
          map={glowTex}
          color={accentColor}
          transparent
          opacity={isDimmed ? 0.06 : isSelected || isPulsing ? 0.42 : 0.2}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Architectural Step Plinth */}
      <mesh position={[0, 0.14, 0]} receiveShadow castShadow>
        <boxGeometry args={[width + 0.7, 0.24, depth + 0.7]} />
        <meshStandardMaterial color="#111827" metalness={0.65} roughness={0.4} transparent opacity={opacity} />
      </mesh>
      <mesh position={[0, 0.25, 0]}>
        <boxGeometry args={[width + 0.5, 0.04, depth + 0.5]} />
        <meshStandardMaterial
          color={accentColor}
          emissive={emissiveColor}
          emissiveIntensity={trimIntensity * 0.6}
          transparent
          opacity={opacity}
        />
      </mesh>

      {/* Category-Specific Architectural Towers */}
      {category === "database" ? (
        /* Circular / Rotunda Glass Data Vault (matches concept foreground Database hub) */
        <group>
          <mesh position={[0, height * 0.36 + baseY, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[width * 0.48, width * 0.52, height * 0.72, 24]} />
            <meshStandardMaterial
              map={facadeMap}
              emissiveMap={facadeEmissive}
              emissive={windowEmissive}
              emissiveIntensity={isDisabled ? 0.15 : 0.75}
              metalness={0.5}
              roughness={0.3}
              transparent
              opacity={opacity}
            />
          </mesh>
          {/* Illuminated Architectural Data Rings */}
          {[0.28, 0.54, 0.74].map((ratio, idx) => (
            <mesh key={idx} position={[0, height * ratio + baseY, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[width * 0.51, 0.045, 8, 28]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={emissiveColor}
                emissiveIntensity={trimIntensity}
                transparent
                opacity={opacity}
              />
            </mesh>
          ))}
          {/* Rooftop Dome Crown */}
          <mesh position={[0, height * 0.74 + baseY, 0]}>
            <sphereGeometry args={[width * 0.38, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial
              color="#1E293B"
              emissive={emissiveColor}
              emissiveIntensity={0.35}
              metalness={0.8}
              roughness={0.2}
              transparent
              opacity={opacity}
            />
          </mesh>
        </group>
      ) : category === "api" ? (
        /* Octagonal Relay Skyscraper with Halo Crown & Comms Spire */
        <group>
          <mesh position={[0, height * 0.44 + baseY, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[width * 0.35, width * 0.48, height * 0.88, 8]} />
            <meshStandardMaterial
              map={facadeMap}
              emissiveMap={facadeEmissive}
              emissive={windowEmissive}
              emissiveIntensity={isDisabled ? 0.15 : 0.85}
              metalness={0.55}
              roughness={0.28}
              transparent
              opacity={opacity}
            />
          </mesh>
          <mesh ref={crownRef} position={[0, height * 0.92 + baseY, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[width * 0.36, 0.055, 8, 24]} />
            <meshStandardMaterial
              color={accentColor}
              emissive={emissiveColor}
              emissiveIntensity={trimIntensity}
              transparent
              opacity={opacity}
            />
          </mesh>
          <mesh position={[0, height * 1.05 + baseY, 0]}>
            <cylinderGeometry args={[0.04, 0.07, height * 0.24, 8]} />
            <meshStandardMaterial
              color="#CBD5E1"
              emissive={emissiveColor}
              emissiveIntensity={0.8}
            />
          </mesh>
        </group>
      ) : category === "auth" ? (
        /* Citadel Bastion with Illuminated Corner Pylons & Floating Security Prism */
        <group>
          <mesh position={[0, height * 0.43 + baseY, 0]} castShadow receiveShadow>
            <boxGeometry args={[width * 0.84, height * 0.86, depth * 0.84]} />
            <meshStandardMaterial
              map={facadeMap}
              emissiveMap={facadeEmissive}
              emissive={windowEmissive}
              emissiveIntensity={isDisabled ? 0.15 : 0.78}
              metalness={0.6}
              roughness={0.28}
              transparent
              opacity={opacity}
            />
          </mesh>
          {[
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ].map(([sx, sz], i) => (
            <mesh
              key={i}
              position={[sx * width * 0.42, height * 0.46 + baseY, sz * depth * 0.42]}
            >
              <boxGeometry args={[0.1, height * 0.92, 0.1]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={emissiveColor}
                emissiveIntensity={trimIntensity}
                transparent
                opacity={opacity}
              />
            </mesh>
          ))}
          <mesh ref={crownRef} position={[0, height * 0.98 + baseY, 0]}>
            <octahedronGeometry args={[width * 0.24, 0]} />
            <meshStandardMaterial
              color={accentColor}
              emissive={emissiveColor}
              emissiveIntensity={trimIntensity * 1.1}
              transparent
              opacity={opacity}
            />
          </mesh>
        </group>
      ) : category === "infrastructure" ? (
        /* Multi-Bay Compute & Cooling Plant */
        <group>
          <mesh position={[0, height * 0.38 + baseY, 0]} castShadow receiveShadow>
            <boxGeometry args={[width * 0.96, height * 0.76, depth * 0.92]} />
            <meshStandardMaterial
              map={facadeMap}
              emissiveMap={facadeEmissive}
              emissive={windowEmissive}
              emissiveIntensity={isDisabled ? 0.15 : 0.72}
              metalness={0.55}
              roughness={0.35}
              transparent
              opacity={opacity}
            />
          </mesh>
          {[-0.28, 0, 0.28].map((off, idx) => (
            <mesh key={idx} position={[off * width, height * 0.8 + baseY, 0]}>
              <boxGeometry args={[width * 0.16, height * 0.14, depth * 0.84]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={emissiveColor}
                emissiveIntensity={trimIntensity * 0.8}
                transparent
                opacity={opacity}
              />
            </mesh>
          ))}
        </group>
      ) : (
        /* Flagship Tiered Glass Skyscraper (Application / Workflow / External) */
        <group>
          {/* Lower Main Tower */}
          <mesh position={[0, height * 0.34 + baseY, 0]} castShadow receiveShadow>
            <boxGeometry args={[width * 0.88, height * 0.68, depth * 0.88]} />
            <meshStandardMaterial
              map={facadeMap}
              emissiveMap={facadeEmissive}
              emissive={windowEmissive}
              emissiveIntensity={isDisabled ? 0.15 : 0.88}
              metalness={0.55}
              roughness={0.25}
              transparent
              opacity={opacity}
            />
          </mesh>
          {/* Upper Setback Glass Penthouse */}
          <mesh position={[0, height * 0.79 + baseY, 0]} castShadow>
            <boxGeometry args={[width * 0.62, height * 0.26, depth * 0.62]} />
            <meshStandardMaterial
              map={facadeMap}
              emissiveMap={facadeEmissive}
              emissive={windowEmissive}
              emissiveIntensity={isDisabled ? 0.15 : 0.95}
              metalness={0.65}
              roughness={0.22}
              transparent
              opacity={opacity}
            />
          </mesh>
          {/* Illuminated Vertical Architectural Edge Ribs */}
          {[
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ].map(([sx, sz], i) => (
            <mesh
              key={i}
              position={[sx * width * 0.445, height * 0.35 + baseY, sz * depth * 0.445]}
            >
              <boxGeometry args={[0.075, height * 0.7, 0.075]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={emissiveColor}
                emissiveIntensity={trimIntensity}
                transparent
                opacity={opacity}
              />
            </mesh>
          ))}
          {/* Illuminated Skybridge Crown Collar */}
          <mesh position={[0, height * 0.68 + baseY, 0]}>
            <boxGeometry args={[width * 0.91, 0.1, depth * 0.91]} />
            <meshStandardMaterial
              color={accentColor}
              emissive={emissiveColor}
              emissiveIntensity={trimIntensity}
              transparent
              opacity={opacity}
            />
          </mesh>
          {/* Rooftop Spire & Beacon */}
          <mesh position={[0, height * 0.98 + baseY, 0]}>
            <cylinderGeometry args={[0.03, 0.06, height * 0.16, 8]} />
            <meshStandardMaterial color="#CBD5E1" emissive={emissiveColor} emissiveIntensity={0.8} />
          </mesh>
        </group>
      )}

      {/* Selection / Impact Pulse Ring */}
      {(isSelected || isPulsing || hovered) && (
        <mesh ref={pulseRef} position={[0, 0.28, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[width * 0.76, width * 0.9, 36]} />
          <meshBasicMaterial
            color={isSelected ? "#A78BFA" : statusColor}
            transparent
            opacity={0.92}
          />
        </mesh>
      )}

      {/* Sleek Enterprise Floating Callout Pill — 1:1 native screen-space DPI (no distanceFactor blur) */}
      <CityHtml position={[0, height + 1.15, 0]} center zIndex={10}>
        <div
          className={`pointer-events-none flex items-center gap-2 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[12px] font-medium tracking-[-0.01em] antialiased shadow-[0_8px_22px_rgba(0,0,0,0.7)] backdrop-blur-md transition-opacity duration-200 ${
            !(hovered || isSelected || state === "unavailable" || showLabelAlways) || isDimmed
              ? "opacity-0"
              : "opacity-100"
          } ${
            state === "unavailable"
              ? "border-rose-400/75 bg-[#1E0E16]/95 text-rose-100"
              : state === "degraded" || state === "warning"
                ? "border-amber-400/70 bg-[#1D160B]/95 text-amber-100"
                : isSelected
                  ? "border-violet-400/85 bg-[#18152B]/95 text-white ring-1 ring-violet-400/40"
                  : "border-white/15 bg-[#151521]/92 text-slate-100"
          }`}
        >
          <span
            className={`flex h-4 w-4 items-center justify-center rounded-md ${
              state === "unavailable"
                ? "bg-rose-500/20 text-rose-300"
                : state === "degraded" || state === "warning"
                  ? "bg-amber-500/20 text-amber-300"
                  : "bg-violet-500/25 text-violet-300"
            }`}
          >
            <Icon className="h-3 w-3" />
          </span>
          <span>{system.name}</span>
        </div>
      </CityHtml>
    </group>
  );
}
