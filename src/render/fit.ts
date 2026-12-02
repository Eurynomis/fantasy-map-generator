/**
 * Where the camera goes when the map is fitted to the screen. `insets` are
 * CSS px kept clear above and below (toolbar, status bar). Normally the whole
 * map shows ("contain"). With `fillHeight` (a phone held upright, where a
 * whole wide map would be a thin strip) the map fills the free height instead
 * and its middle is centred; the sides are a swipe away.
 */
export interface FitInsets {
  top: number;
  bottom: number;
  /** CSS px kept clear on the left (the tool rail on a wide screen). */
  left?: number;
}

/** Zoom at which the whole map fits between the insets. */
export function containZoom(cssW: number, cssH: number, W: number, H: number, insets: FitInsets): number {
  const avail = Math.max(40, cssH - insets.top - insets.bottom);
  const availW = Math.max(40, cssW - (insets.left ?? 0));
  return Math.min(availW / (W + 8), avail / (H + 8)) * 0.96;
}

export function fitCamera(cssW: number, cssH: number, W: number, H: number, insets: FitInsets, fillHeight: boolean): { zoom: number; x: number; y: number } {
  const avail = Math.max(40, cssH - insets.top - insets.bottom);
  let zoom = containZoom(cssW, cssH, W, H, insets);
  // Only when "contain" leaves a lot of the height empty.
  if (fillHeight && H * zoom < avail * 0.8) zoom = (avail / (H + 2)) * 0.99;
  return {
    zoom,
    x: (insets.left ?? 0) + (cssW - (insets.left ?? 0) - W * zoom) / 2 + 0.5 * zoom,
    y: insets.top + (avail - H * zoom) / 2 + 0.5 * zoom,
  };
}
