import type { World } from '../gen/world';
import { parseProject, serializeProject } from './project';

const KEY = 'fmg.autosave.v1';

export interface AutosaveInfo {
  savedAt: string;
  title: string;
}

/**
 * Crash/refresh safety net, stored as a normal project in localStorage.
 * Everything is try/caught: storage can be disabled, full (a huge map can
 * exceed the ~5 MB quota) or blocked in private windows.
 */
export const autosave = {
  async save(world: World, style: string): Promise<{ ok: true; at: Date } | { ok: false; reason: string }> {
    try {
      const project = await serializeProject(world, style);
      localStorage.setItem(KEY, JSON.stringify(project));
      return { ok: true, at: new Date(project.savedAt) };
    } catch (e) {
      const quota = e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
      return { ok: false, reason: quota ? 'the browser storage is full — use “Save project” instead' : 'browser storage is unavailable' };
    }
  },

  /** Cheap peek (no decoding) for the restore banner. */
  peek(): AutosaveInfo | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const o = JSON.parse(raw) as { savedAt?: unknown; title?: unknown; format?: unknown };
      if (o.format !== 'fantasy-map-generator') return null;
      return { savedAt: typeof o.savedAt === 'string' ? o.savedAt : '', title: typeof o.title === 'string' ? o.title : 'Untitled map' };
    } catch {
      return null;
    }
  },

  async load(): Promise<{ world: World; style?: string } | null> {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? await parseProject(raw) : null;
    } catch {
      return null;
    }
  },

  clear(): void {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};
