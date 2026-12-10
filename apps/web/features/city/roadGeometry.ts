import * as THREE from "three";

/**
 * Builds a flat 3D ribbon BufferGeometry along a polyline in the XZ plane
 * with explicit world-space width and optional lateral offset (for left/right curb rails).
 */
export function buildRibbonGeometry(
  rawPoints: [number, number, number][],
  width: number,
  yOffset = 0,
  lateralOffset = 0
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    rawPoints.map((p) => new THREE.Vector3(p[0], p[1] + yOffset, p[2]))
  );
  const divisions = 28;
  const pts = curve.getPoints(divisions);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfW = width / 2;

  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const tangent = new THREE.Vector3().subVectors(next, prev);
    tangent.y = 0;
    if (tangent.lengthSq() < 1e-6) tangent.set(1, 0, 0);
    tangent.normalize();

    // Perpendicular in XZ plane
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);

    const center = curr.clone().addScaledVector(normal, lateralOffset);
    const left = center.clone().addScaledVector(normal, halfW);
    const right = center.clone().addScaledVector(normal, -halfW);

    positions.push(left.x, left.y, left.z);
    positions.push(right.x, right.y, right.z);

    const v = i / divisions;
    uvs.push(0, v, 1, v);

    if (i < pts.length - 1) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an extruded box-like causeway deck (top + vertical side walls) so elevated roads
 * look solid and architectural from any camera angle.
 */
export function buildRoadCurvePoints(rawPoints: [number, number, number][], yOffset = 0): THREE.Vector3[] {
  const curve = new THREE.CatmullRomCurve3(
    rawPoints.map((p) => new THREE.Vector3(p[0], p[1] + yOffset, p[2]))
  );
  return curve.getPoints(28);
}
