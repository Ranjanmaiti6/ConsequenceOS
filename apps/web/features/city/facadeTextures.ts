"use client";

import * as THREE from "three";

let cachedSkyscraperTex: THREE.CanvasTexture | null = null;
let cachedEmissiveTex: THREE.CanvasTexture | null = null;
let cachedRingTex: THREE.CanvasTexture | null = null;

/**
 * Generates crisp architectural glass-curtain-wall textures with warm amber & cool ice-blue lit office windows.
 * Cached globally so dozens of skyscrapers share a single GPU texture.
 */
export function getArchitecturalFacadeTextures(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  if (cachedSkyscraperTex && cachedEmissiveTex) {
    return { map: cachedSkyscraperTex, emissiveMap: cachedEmissiveTex };
  }

  const w = 256;
  const h = 512;

  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = w;
  baseCanvas.height = h;
  const bCtx = baseCanvas.getContext("2d")!;

  const emCanvas = document.createElement("canvas");
  emCanvas.width = w;
  emCanvas.height = h;
  const eCtx = emCanvas.getContext("2d")!;

  // Dark brushed metallic spandrel base
  bCtx.fillStyle = "#0F172A";
  bCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = "#000000";
  eCtx.fillRect(0, 0, w, h);

  const cols = 8;
  const rows = 24;
  const padX = 6;
  const padY = 5;
  const cellW = w / cols;
  const cellH = h / rows;

  // Deterministic pseudo-random pattern so architecture looks authentic & stable
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r++) {
    // Structural floor band every 6th row
    if (r % 6 === 0) {
      bCtx.fillStyle = "#1E293B";
      bCtx.fillRect(0, r * cellH, w, 3);
    }
    for (let c = 0; c < cols; c++) {
      const x = c * cellW + padX;
      const y = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      const roll = rand();
      if (roll > 0.62) {
        // Warm golden interior office light
        bCtx.fillStyle = "#FDE68A";
        bCtx.fillRect(x, y, ww, wh);
        eCtx.fillStyle = "#F59E0B";
        eCtx.fillRect(x, y, ww, wh);
      } else if (roll > 0.28) {
        // Cool ice-blue / cyan glass reflection
        bCtx.fillStyle = "#38BDF8";
        bCtx.fillRect(x, y, ww, wh);
        eCtx.fillStyle = "#0284C7";
        eCtx.fillRect(x, y, ww, wh);
      } else {
        // Unlit tinted curtain glass
        bCtx.fillStyle = "#17233A";
        bCtx.fillRect(x, y, ww, wh);
      }
    }
  }

  // Crisp vertical corner architectural light mullions
  bCtx.fillStyle = "#60A5FA";
  bCtx.fillRect(0, 0, 3, h);
  bCtx.fillRect(w - 3, 0, 3, h);
  eCtx.fillStyle = "#3B82F6";
  eCtx.fillRect(0, 0, 3, h);
  eCtx.fillRect(w - 3, 0, 3, h);

  const map = new THREE.CanvasTexture(baseCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  cachedSkyscraperTex = map;
  cachedEmissiveTex = emissiveMap;
  return { map, emissiveMap };
}

/** Soft radial floor glow texture for buildings & plaza monuments */
export function getRadialGlowTexture(): THREE.CanvasTexture {
  if (cachedRingTex) return cachedRingTex;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,0.85)");
  grad.addColorStop(0.4, "rgba(255,255,255,0.3)");
  grad.addColorStop(1, "rgba(255,255,255,0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  cachedRingTex = tex;
  return tex;
}
