import { getLang, onLang, tr } from './index';

/**
 * Translates the page in place. Text nodes and the attributes people read (title, placeholder, aria-label, alt)
 * are looked up whole in the dictionary; the English original is kept so the language can be switched back.
 * Anything under `translate="no"` is data (names of realms, towns, houses…) and is never touched.
 *
 * `translateTree` runs at once (cards call it when they are built, so no English flashes by); the observer
 * installed by `watchDom` is the safety net for text set later (toasts, status lines).
 */

const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'] as const;
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CANVAS', 'CODE']);

const textOrig = new WeakMap<Node, { en: string; shown: string }>();
const attrOrig = new WeakMap<Element, Map<string, { en: string; shown: string }>>();

function isData(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) if (e.getAttribute('translate') === 'no') return true;
  return false;
}

function leading(s: string): [string, string, string] {
  const a = s.length - s.trimStart().length;
  const b = s.length - s.trimEnd().length;
  return [s.slice(0, a), s.slice(a, s.length - b), s.slice(s.length - b)];
}

function doText(n: Text): void {
  const parent = n.parentElement;
  if (!parent || SKIP.has(parent.tagName) || isData(parent)) return;
  const prev = textOrig.get(n);
  // Text that was changed since we set it is a new original.
  const en = prev && prev.shown === n.data ? prev.en : n.data;
  if (getLang() === 'en') {
    if (prev && n.data !== en) n.data = en;
    textOrig.delete(n);
    return;
  }
  const [pre, core, post] = leading(en);
  if (!core) return;
  const th = pre + tr(core) + post;
  if (th !== en) {
    if (n.data !== th) n.data = th;
    textOrig.set(n, { en, shown: th });
  } else if (prev) textOrig.delete(n);
}

function doAttrs(el: Element): void {
  if (isData(el)) return;
  for (const a of ATTRS) {
    const cur = el.getAttribute(a);
    if (cur === null) continue;
    let m = attrOrig.get(el);
    const prev = m?.get(a);
    const en = prev && prev.shown === cur ? prev.en : cur;
    if (getLang() === 'en') {
      if (prev && cur !== en) el.setAttribute(a, en);
      m?.delete(a);
      continue;
    }
    const th = tr(en);
    if (th !== en) {
      if (!m) attrOrig.set(el, (m = new Map()));
      m.set(a, { en, shown: th });
      if (cur !== th) el.setAttribute(a, th);
    } else m?.delete(a);
  }
}

/** Translate (or restore) a whole subtree now. */
export function translateTree(root: Node): void {
  if (root.nodeType === 3) return doText(root as Text);
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1) {
    const el = root as Element;
    if (isData(el)) return;
    doAttrs(el); // a textarea's text is the user's, but its placeholder is ours
    if (SKIP.has(el.tagName)) return;
  }
  const walk = (node: Node): void => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) doText(c as Text);
      else if (c.nodeType === 1) {
        const el = c as Element;
        if (el.getAttribute('translate') === 'no') continue;
        doAttrs(el);
        if (!SKIP.has(el.tagName)) walk(el);
      }
    }
  };
  walk(root);
  if (root.nodeType === 9) {
    const d = root as Document;
    if (d.title !== undefined) d.title = translateTitle(d);
  }
}

const titleOrig = new WeakMap<Document, string>();
function translateTitle(d: Document): string {
  const en = titleOrig.get(d) ?? d.title;
  if (!titleOrig.has(d)) titleOrig.set(d, en);
  return getLang() === 'en' ? en : tr(en);
}

let observer: MutationObserver | null = null;
let off: (() => void) | null = null;

/** Keep `root` translated as it changes, and re-translate it when the language is switched. */
export function watchDom(root: Node = document.body): void {
  unwatchDom();
  const run = (n: Node) => translateTree(n);
  off = onLang(() => run(document));
  if (typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(run);
      else if (m.type === 'characterData') doText(m.target as Text);
      else if (m.type === 'attributes' && m.target.nodeType === 1) doAttrs(m.target as Element);
    }
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  run(document);
}

export function unwatchDom(): void {
  observer?.disconnect();
  observer = null;
  off?.();
  off = null;
}
