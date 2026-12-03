import type { Renderer } from '../render/renderer';

export interface CameraHooks {
  /** Called on pointer move with world coordinates (or null when leaving). */
  onHover?(wx: number, wy: number): void;
  onLeave?(): void;
  /**
   * Return true to take over a primary-button drag (e.g. a brush tool);
   * the camera then won't pan for that gesture.
   */
  onPointerDown?(wx: number, wy: number, e: PointerEvent): boolean;
  onPointerDrag?(wx: number, wy: number, e: PointerEvent): void;
  onPointerUp?(e: PointerEvent): void;
  /** A tool gesture cut short (a second finger came down): finish strokes, but place nothing. */
  onPointerCancel?(e: PointerEvent): void;
  /** A press-and-release without dragging that no tool claimed. */
  onClick?(wx: number, wy: number, e: PointerEvent): void;
}

/**
 * Wheel zoom (anchored at the cursor), drag to pan, two-finger pinch on touch,
 * and keyboard (+ / − / 0 to fit, arrows to pan).
 */
export function attachCamera(renderer: Renderer, hooks: CameraHooks = {}): void {
  const canvas = renderer.canvas;
  const pointers = new Map<number, { x: number; y: number; mouse?: boolean }>();
  let panning = false;
  let toolDrag = false;
  let lastPinch = 0;
  let downAt: { x: number; y: number } | null = null;
  let dragged = false;

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const zoomAt = (sx: number, sy: number, factor: number) => {
    const cam = renderer.camera;
    const fit = renderer.fitZoom();
    const zoom = Math.min(fit * 60, Math.max(fit * 0.5, cam.zoom * factor));
    const k = zoom / cam.zoom;
    cam.x = sx - (sx - cam.x) * k;
    cam.y = sy - (sy - cam.y) * k;
    cam.zoom = zoom;
    renderer.requestView();
  };

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = local(e);
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(p.x, p.y, Math.exp(-delta * 0.0015));
    },
    { passive: false },
  );

  canvas.addEventListener('pointerdown', (e) => {
    // A mouse has one pointer: an entry still held from an earlier press lost its
    // pointerup (an Alt+click the window manager kept, a release outside the window).
    // Finish that gesture first, or this press would be read as a second finger.
    for (const [id, q] of pointers) if (q.mouse && e.pointerType === 'mouse') end(e, id);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already released pointer */
    }
    const p = { ...local(e), mouse: e.pointerType === 'mouse' };
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      downAt = p;
      dragged = false;
      const [wx, wy] = renderer.screenToWorld(p.x, p.y);
      // Middle/right button always pans; left button may be claimed by a tool.
      toolDrag = e.button === 0 && !!hooks.onPointerDown?.(wx, wy, e);
      panning = !toolDrag;
    } else {
      // Second finger: switch to pinch, cancel tools.
      if (toolDrag) (hooks.onPointerCancel ?? hooks.onPointerUp)?.(e);
      toolDrag = false;
      panning = false;
      lastPinch = pinchDistance();
    }
    canvas.classList.toggle('panning', panning);
  });

  const pinchDistance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  canvas.addEventListener('pointermove', (e) => {
    const prev0 = pointers.get(e.pointerId);
    // The button is up but no pointerup arrived: end the gesture rather than keep dragging.
    if (prev0?.mouse && e.buttons === 0) end(e, e.pointerId);
    const p = { ...local(e), mouse: e.pointerType === 'mouse' };
    const prev = pointers.get(e.pointerId);
    if (prev) {
      if (pointers.size === 2) {
        const [a0, b0] = [...pointers.values()];
        const before = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
        pointers.set(e.pointerId, p);
        const [a, b] = [...pointers.values()];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        renderer.camera.x += mid.x - before.x;
        renderer.camera.y += mid.y - before.y;
        const d = pinchDistance();
        if (lastPinch > 0) zoomAt(mid.x, mid.y, d / lastPinch);
        lastPinch = d;
        renderer.requestView();
        return;
      }
      pointers.set(e.pointerId, p);
      if (downAt && Math.hypot(p.x - downAt.x, p.y - downAt.y) > 4) dragged = true;
      if (panning) {
        renderer.camera.x += p.x - prev.x;
        renderer.camera.y += p.y - prev.y;
        renderer.requestView();
      } else if (toolDrag) {
        const [wx, wy] = renderer.screenToWorld(p.x, p.y);
        hooks.onPointerDrag?.(wx, wy, e);
      }
    }
    const [wx, wy] = renderer.screenToWorld(p.x, p.y);
    hooks.onHover?.(wx, wy);
  });

  function end(e: PointerEvent, id = e.pointerId): void {
    if (!pointers.has(id)) return;
    pointers.delete(id);
    if (toolDrag && pointers.size === 0) hooks.onPointerUp?.(e);
    else if (panning && pointers.size === 0 && !dragged && e.button === 0 && e.type === 'pointerup') {
      const p = local(e);
      const [wx, wy] = renderer.screenToWorld(p.x, p.y);
      hooks.onClick?.(wx, wy, e);
    }
    if (pointers.size === 0) {
      panning = false;
      toolDrag = false;
    }
    if (pointers.size < 2) lastPinch = 0;
    if (pointers.size === 0) downAt = null;
    canvas.classList.remove('panning');
  }
  canvas.addEventListener('pointerup', (e) => end(e));
  canvas.addEventListener('pointercancel', (e) => end(e));
  canvas.addEventListener('lostpointercapture', (e) => end(e));
  canvas.addEventListener('pointerleave', () => hooks.onLeave?.());
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const { width, height } = renderer.viewSize;
    const step = 80;
    switch (e.key) {
      case '+':
      case '=':
        zoomAt(width / 2, height / 2, 1.25);
        break;
      case '-':
      case '_':
        zoomAt(width / 2, height / 2, 0.8);
        break;
      case '0':
        renderer.fit();
        break;
      case 'ArrowLeft':
        renderer.camera.x += step;
        break;
      case 'ArrowRight':
        renderer.camera.x -= step;
        break;
      case 'ArrowUp':
        renderer.camera.y += step;
        break;
      case 'ArrowDown':
        renderer.camera.y -= step;
        break;
      default:
        return;
    }
    renderer.requestView();
  });
}

