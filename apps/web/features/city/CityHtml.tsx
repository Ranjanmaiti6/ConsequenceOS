"use client";

import React, { useLayoutEffect, useMemo, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

interface CityHtmlProps {
  position: [number, number, number];
  center?: boolean;
  zIndex?: number;
  children: React.ReactNode;
}

/**
 * React-19-safe projected HTML overlay anchored to a 3D world point.
 * Safely guards DOM node removal on Canvas unmount / route change so React 19
 * never throws NotFoundError on detached parent nodes.
 */
export function CityHtml({ position, center = false, zIndex = 8, children }: CityHtmlProps) {
  const { gl, camera, size, scene } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const el = useMemo(() => document.createElement("div"), []);
  const rootRef = useRef<Root | null>(null);
  const vec = useMemo(() => new THREE.Vector3(), []);

  useLayoutEffect(() => {
    const parent = gl.domElement.parentElement;
    if (!parent) return;

    scene.updateMatrixWorld();
    el.style.position = "absolute";
    el.style.top = "0px";
    el.style.left = "0px";
    el.style.pointerEvents = "none";
    el.style.zIndex = String(zIndex);
    el.style.willChange = "transform";

    if (groupRef.current) {
      vec.setFromMatrixPosition(groupRef.current.matrixWorld);
      vec.project(camera);
      const x = (vec.x * 0.5 + 0.5) * size.width;
      const y = (-vec.y * 0.5 + 0.5) * size.height;
      el.style.display = vec.z > 1 || vec.z < -1 ? "none" : "block";
      el.style.transform = center
        ? `translate3d(${x}px, ${y}px, 0) translate3d(-50%, -50%, 0)`
        : `translate3d(${x}px, ${y}px, 0)`;
    }

    parent.appendChild(el);
    const currentRoot = createRoot(el);
    rootRef.current = currentRoot;
    currentRoot.render(<>{children}</>);

    return () => {
      if (el.parentNode) {
        try {
          el.parentNode.removeChild(el);
        } catch {
          // Parent already torn down by route/view transition
        }
      }
      rootRef.current = null;
      queueMicrotask(() => {
        try {
          currentRoot.unmount();
        } catch {
          // Ignore already unmounted root
        }
      });
    };
  }, [gl, scene, el, zIndex]);

  useLayoutEffect(() => {
    if (rootRef.current) {
      rootRef.current.render(<>{children}</>);
    }
  }, [children]);

  useFrame(() => {
    if (!groupRef.current) return;
    vec.setFromMatrixPosition(groupRef.current.matrixWorld);
    vec.project(camera);
    if (vec.z > 1 || vec.z < -1) {
      if (el.style.display !== "none") el.style.display = "none";
      return;
    }
    if (el.style.display !== "block") el.style.display = "block";
    const x = (vec.x * 0.5 + 0.5) * size.width;
    const y = (-vec.y * 0.5 + 0.5) * size.height;
    el.style.transform = center
      ? `translate3d(${x}px, ${y}px, 0) translate3d(-50%, -50%, 0)`
      : `translate3d(${x}px, ${y}px, 0)`;
  });

  return <group ref={groupRef} position={position} />;
}
