import { createRng } from '../core/random';
import { B } from '../gen/biomes';
import { LAND } from '../gen/hydrology';
import type { World } from '../gen/world';

/** One hand-drawn mountain or hill: an outline to fill and ink lines to stroke. */
export interface Glyph {
  x: number;
  y: number;
  /** Half-width, for culling. */
  r: number;
  body: Path2D;
  ink: Path2D;
  shade: Path2D;
}

export interface Symbols {
  /** Sorted back (north) to front (south) so nearer peaks overlap farther ones. */
  mountains: Glyph[];
  trees: { body: Path2D; ink: Path2D };
  marsh: Path2D;
}

const FOREST = new Set<number>([B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);

/**
 * Classic atlas symbology, placed on a jittered grid: mountain glyphs on high
 * ground (size follows height), hill bumps on uplands, little trees in
 * forests (conifers in taiga) and reed tufts in wetlands.
 */
export function buildSymbols(world: World): Symbols {
  const { width: W, height: H } = world.params;
  const { heights, hydro, biome } = world;
  const rng = createRng(`${world.params.seed}/symbols`);
  const mountains: Glyph[] = [];
  const treeBody = new Path2D();
  const treeInk = new Path2D();
  const marsh = new Path2D();
  const at = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= W - 1 || yi >= H - 1) return -1;
    return yi * W + xi;
  };

  // Mountains and hills.
  const step = 4.4;
  for (let gy = 2; gy < H - 2; gy += step * 0.8) {
    for (let gx = 2; gx < W - 2; gx += step) {
      const x = gx + rng.range(-1.1, 1.1) + ((Math.round(gy / (step * 0.8)) % 2) * step) / 2;
      const y = gy + rng.range(-0.9, 0.9);
      const c = at(x, y);
      if (c < 0 || hydro.water[c] !== LAND) continue;
      const h = heights[c];
      if (h > 0.38) mountains.push(mountain(x, y, h, rng.next()));
      else if (h > 0.24 && rng.chance(0.4)) mountains.push(hill(x, y, h));
    }
  }
  mountains.sort((a, b) => a.y - b.y);

  // Trees and marsh tufts.
  const tStep = 3;
  const trees: [number, number, boolean, number][] = [];
  for (let gy = 1; gy < H - 1; gy += tStep * 0.85) {
    for (let gx = 1; gx < W - 1; gx += tStep) {
      const x = gx + rng.range(-0.8, 0.8);
      const y = gy + rng.range(-0.7, 0.7);
      const c = at(x, y);
      if (c < 0 || hydro.water[c] !== LAND || heights[c] > 0.3) continue;
      const b = biome[c];
      if (FOREST.has(b)) {
        if (rng.chance(0.6)) trees.push([x, y, b === B.TAIGA, rng.range(0.85, 1.15)]);
      } else if (b === B.WETLAND && rng.chance(0.6)) {
        // Reed tuft: a short baseline with three strokes.
        marsh.moveTo(x - 0.8, y);
        marsh.lineTo(x + 0.8, y);
        marsh.moveTo(x - 0.4, y);
        marsh.lineTo(x - 0.6, y - 0.6);
        marsh.moveTo(x, y);
        marsh.lineTo(x, y - 0.8);
        marsh.moveTo(x + 0.4, y);
        marsh.lineTo(x + 0.6, y - 0.6);
      }
    }
  }
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, conifer, s] of trees) {
    if (conifer) {
      const sub = new Path2D();
      sub.moveTo(x, y - 1.5 * s);
      sub.lineTo(x + 0.6 * s, y - 0.1 * s);
      sub.lineTo(x - 0.6 * s, y - 0.1 * s);
      sub.closePath();
      treeBody.addPath(sub);
      treeInk.addPath(sub);
      treeInk.moveTo(x, y - 0.1 * s);
      treeInk.lineTo(x, y + 0.35 * s);
    } else {
      const r = 0.55 * s;
      const sub = new Path2D();
      sub.arc(x, y - 0.75 * s, r, 0, Math.PI * 2);
      treeBody.addPath(sub);
      treeInk.addPath(sub);
      treeInk.moveTo(x, y - 0.75 * s + r);
      treeInk.lineTo(x, y + 0.3 * s);
    }
  }
  return { mountains, trees: { body: treeBody, ink: treeInk }, marsh };
}

function mountain(x: number, y: number, h: number, v: number): Glyph {
  const w = 2.2 + (h - 0.38) * 8; // half width
  const ht = w * (1.15 + v * 0.35);
  const px = x + (v - 0.5) * w * 0.3; // slightly off-centre peak
  const top = y - ht;
  const body = new Path2D();
  body.moveTo(x - w, y);
  body.lineTo(px - w * 0.12, top + ht * 0.12);
  body.lineTo(px, top);
  body.lineTo(px + w * 0.15, top + ht * 0.1);
  body.lineTo(x + w, y);
  body.closePath();
  const ink = new Path2D();
  ink.moveTo(x - w, y);
  ink.lineTo(px - w * 0.12, top + ht * 0.12);
  ink.lineTo(px, top);
  ink.lineTo(px + w * 0.15, top + ht * 0.1);
  ink.lineTo(x + w, y);
  // Shaded east face: hatching from the ridge line down-right.
  const shade = new Path2D();
  shade.moveTo(px, top);
  shade.lineTo(px + w * 0.15, top + ht * 0.1);
  shade.lineTo(x + w, y);
  shade.lineTo(px + w * 0.05, y);
  shade.closePath();
  const n = Math.max(2, Math.round(w * 0.9));
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1);
    const sx = px + (x + w - px) * t;
    const sy = top + (y - top) * t;
    ink.moveTo(sx, sy);
    ink.lineTo(sx - w * 0.22, sy + ht * 0.28);
  }
  return { x, y, r: w, body, ink, shade };
}

function hill(x: number, y: number, h: number): Glyph {
  const w = 1.3 + (h - 0.2) * 5;
  const ht = w * 0.55;
  const body = new Path2D();
  body.moveTo(x - w, y);
  body.quadraticCurveTo(x, y - ht * 2, x + w, y);
  body.closePath();
  const ink = new Path2D();
  ink.moveTo(x - w, y);
  ink.quadraticCurveTo(x, y - ht * 2, x + w, y);
  const shade = new Path2D();
  shade.moveTo(x + w * 0.1, y - ht * 0.95);
  shade.quadraticCurveTo(x + w * 0.7, y - ht * 0.7, x + w, y);
  shade.lineTo(x + w * 0.2, y);
  shade.closePath();
  return { x, y, r: w, body, ink, shade };
}
