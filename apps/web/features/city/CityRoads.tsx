"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { RoadLayout } from "@consequenceos/city-layout";
import type { OperationalState } from "@consequenceos/shared-contracts";
import { buildRibbonGeometry, buildRoadCurvePoints } from "./roadGeometry";

function RoadMesh({
  road,
  railColor,
  deckColor,
  isHighlighted,
  isDimmed,
  onHoverRoad,
}: {
  road: RoadLayout;
  railColor: string;
  deckColor: string;
  isHighlighted: boolean;
  isDimmed: boolean;
  onHoverRoad: (depId: string | null) => void;
}) {
  // Real world-space road width (0.95 to 1.45 units wide!) so roads read as genuine city boulevards
  const roadWidth = Math.max(0.95, 0.75 + road.strength * 0.65);
  const halfW = roadWidth / 2;

  const geometries = useMemo(() => {
    const deck = buildRibbonGeometry(road.points, roadWidth, 0.04, 0);
    const leftRail = buildRibbonGeometry(road.points, 0.11, 0.065, halfW - 0.05);
    const rightRail = buildRibbonGeometry(road.points, 0.11, 0.065, -(halfW - 0.05));
    const centerLinePts = buildRoadCurvePoints(road.points, 0.075).map(
      (v) => [v.x, v.y, v.z] as [number, number, number]
    );
    return { deck, leftRail, rightRail, centerLinePts };
  }, [road.points, roadWidth, halfW]);

  useEffect(() => {
    return () => {
      geometries.deck.dispose();
      geometries.leftRail.dispose();
      geometries.rightRail.dispose();
    };
  }, [geometries]);

  const railEmissive = useMemo(() => new THREE.Color(railColor), [railColor]);
  const opacity = isDimmed ? 0.22 : 1.0;

  return (
    <group
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverRoad(road.dependency_id);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        onHoverRoad(null);
        document.body.style.cursor = "auto";
      }}
    >
      {/* Solid Paved Highway Deck */}
      <mesh geometry={geometries.deck} receiveShadow>
        <meshStandardMaterial
          color={deckColor}
          metalness={0.5}
          roughness={0.55}
          side={THREE.DoubleSide}
          transparent
          opacity={isDimmed ? 0.25 : 0.96}
        />
      </mesh>

      {/* Left & Right Glowing Guardrail Light Strips */}
      <mesh geometry={geometries.leftRail}>
        <meshStandardMaterial
          color={railColor}
          emissive={railEmissive}
          emissiveIntensity={isHighlighted ? 1.5 : 1.05}
          side={THREE.DoubleSide}
          transparent
          opacity={opacity}
        />
      </mesh>
      <mesh geometry={geometries.rightRail}>
        <meshStandardMaterial
          color={railColor}
          emissive={railEmissive}
          emissiveIntensity={isHighlighted ? 1.5 : 1.05}
          side={THREE.DoubleSide}
          transparent
          opacity={opacity}
        />
      </mesh>

      {/* Center Lane Guidance Line (Dashed for Optional, Solid Glow for Required) */}
      <Line
        points={geometries.centerLinePts}
        color={road.required ? railColor : "#94A3B8"}
        lineWidth={isHighlighted ? 2.4 : 1.5}
        dashed={!road.required}
        dashSize={0.65}
        gapSize={0.45}
        transparent
        opacity={isDimmed ? 0.15 : 0.85}
      />
    </group>
  );
}

export function CityRoads({
  roads,
  liveStates,
  activeFallbackDeps,
  selectedSystemId,
  hoveredDependencyId,
  highlightedIds,
  showParticles,
  reducedMotion,
  onHoverRoad,
}: {
  roads: RoadLayout[];
  liveStates: Record<string, OperationalState>;
  activeFallbackDeps: Set<string>;
  selectedSystemId: string | null;
  hoveredDependencyId: string | null;
  highlightedIds: Set<string>;
  showParticles: boolean;
  reducedMotion: boolean;
  onHoverRoad: (depId: string | null) => void;
}) {
  const cyanParticleRef = useRef<THREE.InstancedMesh>(null);
  const goldParticleRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const particleRoutes = useMemo(() => {
    return roads.map((r, idx) => ({
      id: r.dependency_id,
      source: r.source_system_id,
      target: r.target_system_id,
      points: buildRoadCurvePoints(r.points, 0.12),
      speed: 0.16 + (idx % 5) * 0.035,
      phase: (idx * 0.37) % 1,
    }));
  }, [roads]);

  useFrame(({ clock }) => {
    if (!showParticles || reducedMotion) return;
    const t = clock.getElapsedTime();

    if (cyanParticleRef.current) {
      particleRoutes.forEach((route, idx) => {
        const srcState = liveStates[route.source] ?? "healthy";
        if (srcState === "unavailable") {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          cyanParticleRef.current!.setMatrixAt(idx, dummy.matrix);
          return;
        }
        const u = (t * route.speed + route.phase) % 1;
        const pts = route.points;
        const segTotal = pts.length - 1;
        const scaled = u * segTotal;
        const segIdx = Math.min(segTotal - 1, Math.floor(scaled));
        const localT = scaled - segIdx;
        const pos = new THREE.Vector3().lerpVectors(pts[segIdx], pts[segIdx + 1], localT);
        const nextPt = pts[Math.min(pts.length - 1, segIdx + 1)];
        dummy.position.copy(pos);
        dummy.lookAt(nextPt);
        dummy.scale.set(0.18, 0.11, 0.58);
        dummy.updateMatrix();
        cyanParticleRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      cyanParticleRef.current.instanceMatrix.needsUpdate = true;
    }

    if (goldParticleRef.current) {
      particleRoutes.forEach((route, idx) => {
        const srcState = liveStates[route.source] ?? "healthy";
        if (srcState === "unavailable") {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          goldParticleRef.current!.setMatrixAt(idx, dummy.matrix);
          return;
        }
        const u = (t * (route.speed * 0.82) + route.phase + 0.5) % 1;
        const pts = route.points;
        const segTotal = pts.length - 1;
        const scaled = u * segTotal;
        const segIdx = Math.min(segTotal - 1, Math.floor(scaled));
        const localT = scaled - segIdx;
        const pos = new THREE.Vector3().lerpVectors(pts[segIdx], pts[segIdx + 1], localT);
        const nextPt = pts[Math.min(pts.length - 1, segIdx + 1)];
        dummy.position.copy(pos);
        dummy.lookAt(nextPt);
        dummy.scale.set(0.16, 0.1, 0.46);
        dummy.updateMatrix();
        goldParticleRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      goldParticleRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {roads.map((road) => {
        const srcState = liveStates[road.source_system_id] ?? "healthy";
        const isFallback = activeFallbackDeps.has(road.dependency_id);
        const isSelectedConnected =
          selectedSystemId === road.source_system_id || selectedSystemId === road.target_system_id;
        const isHovered = hoveredDependencyId === road.dependency_id;
        const isHighlighted = isSelectedConnected || isHovered;
        const isDimmed =
          highlightedIds.size > 0 &&
          !highlightedIds.has(road.source_system_id) &&
          !highlightedIds.has(road.target_system_id);

        const railColor = isFallback
          ? "#2DD4BF"
          : srcState === "unavailable"
            ? "#FB7185"
            : srcState === "degraded"
              ? "#F97316"
              : srcState === "warning"
                ? "#FBBF24"
                : isHighlighted
                  ? "#A78BFA"
                  : road.required
                    ? "#38BDF8"
                    : "#4B5563";

        const deckColor =
          srcState === "unavailable"
            ? "#261119"
            : srcState === "degraded"
              ? "#241911"
              : "#182238";

        return (
          <RoadMesh
            key={road.dependency_id}
            road={road}
            railColor={railColor}
            deckColor={deckColor}
            isHighlighted={isHighlighted}
            isDimmed={isDimmed}
            onHoverRoad={onHoverRoad}
          />
        );
      })}

      {/* Ice-Blue & Warm Amber Light Streaks (Traffic / Data Flows) */}
      {showParticles && particleRoutes.length > 0 && (
        <>
          <instancedMesh ref={cyanParticleRef} args={[undefined, undefined, particleRoutes.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color="#7DD3FC" />
          </instancedMesh>
          <instancedMesh ref={goldParticleRef} args={[undefined, undefined, particleRoutes.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color="#FCD34D" />
          </instancedMesh>
        </>
      )}
    </group>
  );
}
