"use client";

import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { CityHtml } from "./CityHtml";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { generateCityLayout } from "@consequenceos/city-layout";
import type {
  Department,
  DependencyEdge,
  OperationalState,
  SimulationEvent,
  SystemEntity,
} from "@consequenceos/shared-contracts";
import { CityBuilding, type CityViewMode } from "./CityBuilding";
import { CityRoads } from "./CityRoads";
import { City2DFallback } from "./City2DFallback";
import { computeStateAtTime, isWebGLAvailable } from "./cityStateUtils";

export interface DigitalTwinCityHandle {
  captureSnapshot: () => string | null;
  resetCamera: () => void;
  zoomBy: (factor: number) => void;
}

function FpsSampler({ onFps }: { onFps?: (fps: number) => void }) {
  const frames = useRef(0);
  const lastTime = useRef(performance.now());
  useFrame(() => {
    frames.current += 1;
    const now = performance.now();
    if (now - lastTime.current >= 1000) {
      onFps?.(Math.round((frames.current * 1000) / (now - lastTime.current)));
      frames.current = 0;
      lastTime.current = now;
    }
  });
  return null;
}

/** Stylized dark emerald plaza trees & warm amber streetlamps on district islands */
function DistrictLandscaping({
  width,
  depth,
  colorHex,
}: {
  width: number;
  depth: number;
  colorHex: string;
}) {
  const cornerPosts: [number, number][] = [
    [-width / 2 + 1.1, -depth / 2 + 1.1],
    [width / 2 - 1.1, -depth / 2 + 1.1],
    [-width / 2 + 1.1, depth / 2 - 1.1],
    [width / 2 - 1.1, depth / 2 - 1.1],
  ];
  return (
    <group>
      {cornerPosts.map(([x, z], idx) => (
        <group key={idx} position={[x, 0.22, z]}>
          {/* Stylized tree cluster */}
          <mesh position={[0, 0.26, 0]}>
            <dodecahedronGeometry args={[0.38, 0]} />
            <meshStandardMaterial color="#0F3D2E" roughness={0.85} />
          </mesh>
          {/* Warm amber streetlamp bollard */}
          <mesh position={[0.55, 0.22, 0]}>
            <cylinderGeometry args={[0.03, 0.04, 0.44, 6]} />
            <meshStandardMaterial color="#334155" />
          </mesh>
          <mesh position={[0.55, 0.46, 0]}>
            <sphereGeometry args={[0.075, 8, 8]} />
            <meshBasicMaterial color="#FBBF24" />
          </mesh>
        </group>
      ))}
      {/* Subtle central island plaza accent ring */}
      <mesh position={[0, 0.21, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.2, 1.32, 32]} />
        <meshBasicMaterial color={colorHex} transparent opacity={0.28} />
      </mesh>
    </group>
  );
}

function CameraController({
  focusTarget,
  cameraMode,
  interactionTool,
  controlsRef,
  externalCameraSync,
  onCameraMove,
}: {
  focusTarget: [number, number, number] | null;
  cameraMode: "isometric" | "free";
  interactionTool: "orbit" | "pan";
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  externalCameraSync?: { pos: [number, number, number]; target: [number, number, number] } | null;
  onCameraMove?: (pos: [number, number, number], target: [number, number, number]) => void;
}) {
  const { camera } = useThree();
  const desiredPos = useRef<THREE.Vector3 | null>(null);
  const desiredTarget = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    if (cameraMode === "isometric" && !focusTarget) {
      desiredPos.current = new THREE.Vector3(26, 22, 26);
      desiredTarget.current = new THREE.Vector3(0, 0, 0);
    } else if (cameraMode === "free" && !focusTarget) {
      desiredPos.current = new THREE.Vector3(0, 18, 30);
      desiredTarget.current = new THREE.Vector3(0, 0, 0);
    }
  }, [cameraMode, focusTarget]);

  useEffect(() => {
    if (focusTarget) {
      desiredTarget.current = new THREE.Vector3(focusTarget[0], 2.0, focusTarget[2]);
      desiredPos.current = new THREE.Vector3(focusTarget[0] + 11, 13, focusTarget[2] + 11);
    }
  }, [focusTarget]);

  useEffect(() => {
    if (externalCameraSync && controlsRef.current) {
      camera.position.set(...externalCameraSync.pos);
      controlsRef.current.target.set(...externalCameraSync.target);
      controlsRef.current.update();
    }
  }, [externalCameraSync, camera, controlsRef]);

  useFrame(() => {
    if (desiredPos.current && desiredTarget.current && controlsRef.current) {
      camera.position.lerp(desiredPos.current, 0.08);
      controlsRef.current.target.lerp(desiredTarget.current, 0.08);
      controlsRef.current.update();
      if (camera.position.distanceTo(desiredPos.current) < 0.15) {
        desiredPos.current = null;
        desiredTarget.current = null;
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.08}
      maxPolarAngle={Math.PI / 2.15}
      minDistance={7}
      maxDistance={95}
      mouseButtons={
        interactionTool === "pan"
          ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
          : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      }
      onChange={() => {
        if (controlsRef.current && onCameraMove) {
          const p = camera.position;
          const t = controlsRef.current.target;
          onCameraMove([p.x, p.y, p.z], [t.x, t.y, t.z]);
        }
      }}
    />
  );
}

export const DigitalTwinCity = React.forwardRef<
  DigitalTwinCityHandle,
  {
    organizationId: string;
    departments: Department[];
    systems: SystemEntity[];
    dependencies: DependencyEdge[];
    events?: SimulationEvent[];
    simTimeSec?: number;
    viewMode?: CityViewMode;
    interactionTool?: "orbit" | "pan";
    selectedSystemId: string | null;
    onSelectSystem: (id: string | null) => void;
    hoveredDependencyId?: string | null;
    onHoverDependency?: (id: string | null) => void;
    departmentFilter?: string | null;
    searchQuery?: string;
    isolateAffected?: boolean;
    highlightMode?: "none" | "direct" | "indirect";
    cameraMode?: "isometric" | "free";
    quality?: "low" | "medium" | "high";
    reducedMotion?: boolean;
    prefer2D?: boolean;
    externalCameraSync?: { pos: [number, number, number]; target: [number, number, number] } | null;
    onCameraMove?: (pos: [number, number, number], target: [number, number, number]) => void;
    onFps?: (fps: number) => void;
  }
>(function DigitalTwinCity(
  {
    organizationId,
    departments,
    systems,
    dependencies,
    events = [],
    simTimeSec = 0,
    viewMode = "live",
    interactionTool = "orbit",
    selectedSystemId,
    onSelectSystem,
    hoveredDependencyId = null,
    onHoverDependency,
    departmentFilter = null,
    searchQuery = "",
    isolateAffected = false,
    highlightMode = "direct",
    cameraMode = "isometric",
    quality = "medium",
    reducedMotion = false,
    prefer2D = false,
    externalCameraSync = null,
    onCameraMove,
    onFps,
  },
  ref
) {
  const [webglSupported, setWebglSupported] = useState(true);
  const [sceneVisible, setSceneVisible] = useState(true);
  const canvasDomRef = useRef<HTMLCanvasElement | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  useEffect(() => {
    setWebglSupported(isWebGLAvailable());
    const onVis = () => setSceneVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useImperativeHandle(ref, () => ({
    captureSnapshot: () => {
      try {
        return canvasDomRef.current ? canvasDomRef.current.toDataURL("image/png") : null;
      } catch {
        return null;
      }
    },
    resetCamera: () => {
      onSelectSystem(null);
      if (controlsRef.current) {
        controlsRef.current.object.position.set(26, 22, 26);
        controlsRef.current.target.set(0, 0, 0);
        controlsRef.current.update();
      }
    },
    zoomBy: (factor: number) => {
      if (!controlsRef.current) return;
      const cam = controlsRef.current.object;
      const target = controlsRef.current.target;
      const dir = cam.position.clone().sub(target).multiplyScalar(factor);
      if (dir.length() >= 7 && dir.length() <= 95) {
        cam.position.copy(target).add(dir);
        controlsRef.current.update();
      }
    },
  }));

  const layout = useMemo(
    () => generateCityLayout(organizationId, departments, systems, dependencies),
    [organizationId, departments, systems, dependencies]
  );

  const baselineStates = useMemo(() => {
    const map: Record<string, OperationalState> = {};
    for (const s of systems) map[s.id] = s.operational_status;
    return map;
  }, [systems]);

  const { states: liveStates, activeFallbackDeps, pulsingSystems } = useMemo(
    () => computeStateAtTime(baselineStates, events, simTimeSec),
    [baselineStates, events, simTimeSec]
  );

  const highlightedIds = useMemo(() => {
    const set = new Set<string>();
    const q = searchQuery.trim().toLowerCase();

    if (q) {
      for (const s of systems) {
        if (s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)) set.add(s.id);
      }
      return set;
    }
    if (departmentFilter) {
      for (const s of systems) {
        if (s.department_id === departmentFilter) set.add(s.id);
      }
      return set;
    }
    if (isolateAffected || viewMode === "impact") {
      let hasAnyAffected = false;
      for (const s of systems) {
        const st = liveStates[s.id] ?? "healthy";
        if (st !== "healthy" && st !== "restored") {
          set.add(s.id);
          hasAnyAffected = true;
        }
      }
      if (hasAnyAffected) return set;
    }
    if (selectedSystemId && highlightMode !== "none") {
      set.add(selectedSystemId);
      const confirmedDeps = dependencies.filter((d) => d.confirmed);
      if (highlightMode === "direct") {
        for (const d of confirmedDeps) {
          if (d.source_system_id === selectedSystemId) set.add(d.target_system_id);
          if (d.target_system_id === selectedSystemId) set.add(d.source_system_id);
        }
      } else {
        const queue = [selectedSystemId];
        while (queue.length > 0) {
          const curr = queue.shift()!;
          for (const d of confirmedDeps) {
            if (d.source_system_id === curr && !set.has(d.target_system_id)) {
              set.add(d.target_system_id);
              queue.push(d.target_system_id);
            }
          }
        }
      }
    }
    return set;
  }, [
    searchQuery,
    departmentFilter,
    isolateAffected,
    viewMode,
    selectedSystemId,
    highlightMode,
    systems,
    dependencies,
    liveStates,
  ]);

  const sysMap = useMemo(() => new Map(systems.map((s) => [s.id, s])), [systems]);
  const focusedBuilding = useMemo(
    () =>
      selectedSystemId
        ? layout.buildings.find((b) => b.system_id === selectedSystemId)?.position ?? null
        : null,
    [selectedSystemId, layout.buildings]
  );

  if (!webglSupported || prefer2D) {
    return (
      <City2DFallback
        layout={layout}
        systems={systems}
        dependencies={dependencies}
        liveStates={liveStates}
        activeFallbackDeps={activeFallbackDeps}
        selectedSystemId={selectedSystemId}
        onSelectSystem={(id) => onSelectSystem(id)}
        highlightedIds={highlightedIds}
      />
    );
  }

  const dpr: [number, number] =
    quality === "low" ? [1, 1] : quality === "high" ? [1, 2] : [1, 1.5];

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl bg-[#101018]">
      <Canvas
        shadows={quality === "low" ? false : { type: THREE.PCFShadowMap }}
        dpr={dpr}
        frameloop={sceneVisible ? "always" : "never"}
        gl={{
          preserveDrawingBuffer: true,
          antialias: quality !== "low",
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.15,
        }}
        camera={{
          position: [26, 22, 26],
          fov: cameraMode === "isometric" ? 31 : 46,
          near: 0.5,
          far: 320,
        }}
        onCreated={({ gl }) => {
          canvasDomRef.current = gl.domElement;
        }}
        onPointerMissed={() => onSelectSystem(null)}
      >
        <color attach="background" args={["#101018"]} />
        <fog attach="fog" args={["#101018", 54, 132]} />

        {/* Architectural Night Lighting Rig */}
        <ambientLight intensity={0.78} color="#C4B5FD" />
        <directionalLight
          position={[28, 42, 22]}
          intensity={1.5}
          color="#E0E7FF"
          castShadow={quality !== "low"}
        />
        <pointLight position={[-22, 16, -20]} intensity={0.95} color="#A78BFA" />
        <pointLight position={[22, 12, 20]} intensity={0.7} color="#38BDF8" />
        <pointLight position={[0, 8, -14]} intensity={0.45} color="#FBBF24" />

        {/* Deep Reflective Obsidian Water Plane */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.18, 0]} receiveShadow>
          <planeGeometry args={[280, 280]} />
          <meshStandardMaterial color="#0D0D14" metalness={0.86} roughness={0.24} />
        </mesh>

        {/* Elevated Department Island Districts */}
        {layout.districts.map((district) => (
          <group key={district.department_id} position={[district.center[0], 0, district.center[2]]}>
            {/* Submerged island rocky/concrete foundation */}
            <mesh position={[0, -0.04, 0]} receiveShadow>
              <boxGeometry args={[district.width + 0.9, 0.28, district.depth + 0.9]} />
              <meshStandardMaterial color="#0A101E" metalness={0.55} roughness={0.6} />
            </mesh>
            {/* Elevated District Deck */}
            <mesh receiveShadow position={[0, 0.12, 0]}>
              <boxGeometry args={[district.width, 0.16, district.depth]} />
              <meshStandardMaterial color="#111827" metalness={0.45} roughness={0.55} />
            </mesh>
            {/* Perimeter Glowing Edge Trim */}
            <mesh position={[0, 0.2, -district.depth / 2]}>
              <boxGeometry args={[district.width, 0.04, 0.12]} />
              <meshBasicMaterial color={district.color_hex} transparent opacity={0.75} />
            </mesh>
            <mesh position={[0, 0.2, district.depth / 2]}>
              <boxGeometry args={[district.width, 0.04, 0.12]} />
              <meshBasicMaterial color={district.color_hex} transparent opacity={0.45} />
            </mesh>
            <mesh position={[-district.width / 2, 0.2, 0]}>
              <boxGeometry args={[0.12, 0.04, district.depth]} />
              <meshBasicMaterial color={district.color_hex} transparent opacity={0.5} />
            </mesh>
            <mesh position={[district.width / 2, 0.2, 0]}>
              <boxGeometry args={[0.12, 0.04, district.depth]} />
              <meshBasicMaterial color={district.color_hex} transparent opacity={0.5} />
            </mesh>

            {quality !== "low" ? (
              <DistrictLandscaping
                width={district.width}
                depth={district.depth}
                colorHex={district.color_hex}
              />
            ) : null}

            <CityHtml
              position={[-district.width / 2 + 1.6, 0.45, -district.depth / 2 + 1.0]}
              zIndex={5}
            >
              <div
                className="pointer-events-none whitespace-nowrap rounded-md border bg-[#12121A]/92 px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] antialiased shadow-md backdrop-blur-sm"
                style={{ borderColor: `${district.color_hex}66`, color: district.color_hex }}
              >
                {district.name}
              </div>
            </CityHtml>
          </group>
        ))}

        {/* Curved Illuminated Boulevards & Traffic Streaks */}
        <CityRoads
          roads={layout.roads}
          liveStates={liveStates}
          activeFallbackDeps={activeFallbackDeps}
          selectedSystemId={selectedSystemId}
          hoveredDependencyId={hoveredDependencyId}
          highlightedIds={highlightedIds}
          showParticles={quality !== "low"}
          reducedMotion={reducedMotion}
          onHoverRoad={(id) => onHoverDependency?.(id)}
        />

        {/* Architectural Skyscrapers & Hubs */}
        {layout.buildings.map((b) => {
          const sys = sysMap.get(b.system_id);
          if (!sys) return null;
          const isDimmed =
            (highlightedIds.size > 0 && !highlightedIds.has(b.system_id)) ||
            (viewMode === "dependencies" && !selectedSystemId && !hoveredDependencyId ? false : false);
          return (
            <CityBuilding
              key={b.system_id}
              layout={b}
              system={sys}
              state={liveStates[b.system_id] ?? sys.operational_status}
              viewMode={viewMode}
              isSelected={selectedSystemId === b.system_id}
              isHighlighted={highlightedIds.has(b.system_id)}
              isDimmed={isDimmed}
              isPulsing={pulsingSystems.has(b.system_id)}
              reducedMotion={reducedMotion}
              showLabelAlways={systems.length <= 20}
              onSelect={(id) => onSelectSystem(id)}
            />
          );
        })}

        <CameraController
          focusTarget={focusedBuilding}
          cameraMode={cameraMode}
          interactionTool={interactionTool}
          controlsRef={controlsRef}
          externalCameraSync={externalCameraSync}
          onCameraMove={onCameraMove}
        />
        <FpsSampler onFps={onFps} />
      </Canvas>
    </div>
  );
});
