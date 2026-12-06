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

/** CIE L*a*b* of an sRGB colour (D65), for judging how different two colours look. */
export function labOf([r, g, b]: number[]): [number, number, number] {
  const lin = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

/** How far apart two colours look (CIE76 ΔE: about 2 is just noticeable, 10 plain to see). */
export function deltaE(a: number[], b: number[]): number {
  const p = labOf(a);
  const q = labOf(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
