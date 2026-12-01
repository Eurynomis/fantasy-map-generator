export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function rgbToCss([r, g, b]: RGB, a = 1): string {
  return a >= 1 ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a})`;
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Piecewise-linear colour ramp. Stops must be sorted by position. */
export function gradient(stops: [number, string][]): (t: number) => RGB {
  const pos = stops.map((s) => s[0]);
  const cols = stops.map((s) => hexToRgb(s[1]));
  return (t: number) => {
    if (t <= pos[0]) return cols[0];
    for (let i = 1; i < pos.length; i++) {
      if (t <= pos[i]) return mix(cols[i - 1], cols[i], (t - pos[i - 1]) / (pos[i] - pos[i - 1]));
    }
    return cols[cols.length - 1];
  };
}
