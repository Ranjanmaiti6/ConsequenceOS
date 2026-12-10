import type {
  CriticalityLevel,
  DependencyEdge,
  Department,
  SystemCategory,
  SystemEntity,
} from "@consequenceos/shared-contracts";

export interface DistrictLayout {
  department_id: string;
  name: string;
  color_hex: string;
  center: [number, number, number];
  width: number;
  depth: number;
}

export interface BuildingLayout {
  system_id: string;
  department_id: string;
  position: [number, number, number];
  width: number;
  depth: number;
  height: number;
  category: SystemCategory;
  criticality: CriticalityLevel;
}

export interface RoadLayout {
  dependency_id: string;
  source_system_id: string;
  target_system_id: string;
  points: [number, number, number][];
  width: number;
  required: boolean;
  strength: number;
  has_fallback: boolean;
}

export interface CityLayout {
  organization_id: string;
  districts: DistrictLayout[];
  buildings: BuildingLayout[];
  roads: RoadLayout[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const CRITICALITY_HEIGHT: Record<CriticalityLevel, number> = {
  low: 2.6,
  medium: 4.4,
  high: 6.6,
  critical: 9.4,
};

const CATEGORY_FOOTPRINT: Record<SystemCategory, [number, number]> = {
  application: [2.5, 2.5],
  api: [2.1, 2.1],
  database: [2.9, 2.9],
  auth: [2.4, 2.4],
  infrastructure: [3.0, 2.6],
  workflow: [2.6, 2.2],
  external: [2.2, 2.2],
};

/** Generate smooth quadratic/cubic Bezier arc points between two buildings */
function buildCurvedRoadPoints(
  sx: number,
  sz: number,
  tx: number,
  tz: number,
  yRoad: number,
  laneOffset: number
): [number, number, number][] {
  const dx = tx - sx;
  const dz = tz - sz;
  const dist = Math.hypot(dx, dz) || 1;
  // Perpendicular normal for graceful boulevard curvature
  const nx = -dz / dist;
  const nz = dx / dist;
  const curveAmp = Math.min(3.4, dist * 0.18) * (laneOffset >= 0 ? 1 : -1) + laneOffset * 1.4;

  const ctrlX = (sx + tx) / 2 + nx * curveAmp;
  const ctrlZ = (sz + tz) / 2 + nz * curveAmp;

  const segments = 12;
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const inv = 1 - t;
    const x = inv * inv * sx + 2 * inv * t * ctrlX + t * t * tx;
    const z = inv * inv * sz + 2 * inv * t * ctrlZ + t * t * tz;
    pts.push([Number(x.toFixed(3)), yRoad, Number(z.toFixed(3))]);
  }
  return pts;
}

/**
 * Deterministic procedural city generator.
 * - Clusters systems inside elevated department island districts.
 * - Guarantees zero building overlap in the XZ plane.
 * - Routes smooth curved dependency boulevards between connected systems.
 */
export function generateCityLayout(
  organizationId: string,
  departments: Department[],
  systems: SystemEntity[],
  dependencies: DependencyEdge[]
): CityLayout {
  const confirmedSystems = systems.filter((s) => s.confirmed);
  const confirmedDeps = dependencies.filter((d) => d.confirmed);

  const deptMap = new Map<string, Department>();
  for (const d of departments) deptMap.set(d.id, d);
  for (const s of confirmedSystems) {
    if (!deptMap.has(s.department_id)) {
      deptMap.set(s.department_id, {
        id: s.department_id,
        organization_id: organizationId,
        name: "General Operations",
        description: "",
        color_hex: "#60A5FA",
        provenance: "user_provided",
      });
    }
  }

  const orderedDepts = Array.from(deptMap.values()).sort((a, b) => a.id.localeCompare(b.id));
  const systemsByDept = new Map<string, SystemEntity[]>();
  for (const d of orderedDepts) systemsByDept.set(d.id, []);
  for (const s of [...confirmedSystems].sort((a, b) => a.id.localeCompare(b.id))) {
    systemsByDept.get(s.department_id)?.push(s);
  }

  const SLOT_SPACING = 6.8;
  const DISTRICT_PADDING = 4.6;
  const districtSpecs = orderedDepts.map((dept) => {
    const members = systemsByDept.get(dept.id) ?? [];
    const count = Math.max(1, members.length);
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const width = Math.max(11, cols * SLOT_SPACING + DISTRICT_PADDING * 2);
    const depth = Math.max(11, rows * SLOT_SPACING + DISTRICT_PADDING * 2);
    return { dept, members, cols, rows, width, depth };
  });

  const AVENUE_GAP = 7.5;
  const districtCols = Math.max(1, Math.ceil(Math.sqrt(districtSpecs.length)));
  const colWidths: number[] = Array(districtCols).fill(0);
  const rowDepths: number[] = [];

  districtSpecs.forEach((spec, idx) => {
    const col = idx % districtCols;
    const row = Math.floor(idx / districtCols);
    colWidths[col] = Math.max(colWidths[col], spec.width);
    rowDepths[row] = Math.max(rowDepths[row] ?? 0, spec.depth);
  });

  const totalWidth =
    colWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, colWidths.length - 1) * AVENUE_GAP;
  const totalDepth =
    rowDepths.reduce((sum, d) => sum + d, 0) + Math.max(0, rowDepths.length - 1) * AVENUE_GAP;

  const colOffsets: number[] = [];
  let cursorX = -totalWidth / 2;
  for (let c = 0; c < colWidths.length; c++) {
    colOffsets.push(cursorX + colWidths[c] / 2);
    cursorX += colWidths[c] + AVENUE_GAP;
  }

  const rowOffsets: number[] = [];
  let cursorZ = -totalDepth / 2;
  for (let r = 0; r < rowDepths.length; r++) {
    rowOffsets.push(cursorZ + rowDepths[r] / 2);
    cursorZ += rowDepths[r] + AVENUE_GAP;
  }

  const districts: DistrictLayout[] = [];
  const buildings: BuildingLayout[] = [];
  const buildingPosMap = new Map<string, BuildingLayout>();

  districtSpecs.forEach((spec, idx) => {
    const col = idx % districtCols;
    const row = Math.floor(idx / districtCols);
    const cx = colOffsets[col];
    const cz = rowOffsets[row];

    districts.push({
      department_id: spec.dept.id,
      name: spec.dept.name,
      color_hex: spec.dept.color_hex,
      center: [cx, 0, cz],
      width: spec.width,
      depth: spec.depth,
    });

    const startX = cx - ((spec.cols - 1) * SLOT_SPACING) / 2;
    const startZ = cz - ((spec.rows - 1) * SLOT_SPACING) / 2;

    spec.members.forEach((sys, mIdx) => {
      const mCol = mIdx % spec.cols;
      const mRow = Math.floor(mIdx / spec.cols);
      const h = hashString(sys.id);
      const jitterX = ((h % 100) / 100 - 0.5) * 0.6;
      const jitterZ = (((h >> 8) % 100) / 100 - 0.5) * 0.6;

      const x = Number((startX + mCol * SLOT_SPACING + jitterX).toFixed(3));
      const z = Number((startZ + mRow * SLOT_SPACING + jitterZ).toFixed(3));
      const [bw, bd] = CATEGORY_FOOTPRINT[sys.category];
      const capBonus = Math.min(1.8, Math.log10(Math.max(10, sys.max_capacity)) * 0.42);
      const height = Number((CRITICALITY_HEIGHT[sys.criticality] + capBonus).toFixed(2));

      const b: BuildingLayout = {
        system_id: sys.id,
        department_id: spec.dept.id,
        position: [x, 0, z],
        width: bw,
        depth: bd,
        height,
        category: sys.category,
        criticality: sys.criticality,
      };
      buildings.push(b);
      buildingPosMap.set(sys.id, b);
    });
  });

  const roads: RoadLayout[] = [];
  for (const dep of confirmedDeps) {
    const src = buildingPosMap.get(dep.source_system_id);
    const tgt = buildingPosMap.get(dep.target_system_id);
    if (!src || !tgt) continue;

    const [sx, , sz] = src.position;
    const [tx, , tz] = tgt.position;
    const laneOffset = ((hashString(dep.id) % 7) - 3) * 0.45;
    const yRoad = 0.24 + (dep.required ? 0.03 : 0.0);

    const points = buildCurvedRoadPoints(sx, sz, tx, tz, yRoad, laneOffset);

    roads.push({
      dependency_id: dep.id,
      source_system_id: dep.source_system_id,
      target_system_id: dep.target_system_id,
      points,
      width: Number((0.18 + dep.strength * 0.28).toFixed(3)),
      required: dep.required,
      strength: dep.strength,
      has_fallback: Boolean(dep.fallback_system_id),
    });
  }

  let minX = -24;
  let maxX = 24;
  let minZ = -24;
  let maxZ = 24;
  if (districts.length > 0) {
    minX = Math.min(...districts.map((d) => d.center[0] - d.width / 2)) - 5;
    maxX = Math.max(...districts.map((d) => d.center[0] + d.width / 2)) + 5;
    minZ = Math.min(...districts.map((d) => d.center[2] - d.depth / 2)) - 5;
    maxZ = Math.max(...districts.map((d) => d.center[2] + d.depth / 2)) + 5;
  }

  return {
    organization_id: organizationId,
    districts,
    buildings,
    roads,
    bounds: { minX, maxX, minZ, maxZ },
  };
}
