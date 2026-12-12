/** Which MBS service the person used last. */
import { loadJson, saveJson } from '../lib/storage.ts';

export type Service = 'bi' | 'kanban';
export const SERVICE_KEY = 'ncode_service';
export const LAUNCHER_PATH = '/start';
const EMBEDDED_MBS = import.meta.env?.VITE_MBS_EMBEDDED === '1';

export const SERVICE_HOME: Record<Service, string> = { bi: '/', kanban: '/kanban' };

export const SERVICE_GRADIENT: Record<Service, string> = {
  bi: 'linear(to-br, brand.400, brand.600)',
  kanban: 'linear(to-br, #2dd4bf, #0d9488)',
};

export function loadService(): Service | null {
  const v = loadJson<unknown>(SERVICE_KEY, null);
  return v === 'bi' || v === 'kanban' ? v : null;
}

export function saveService(service: Service): void {
  saveJson(SERVICE_KEY, service);
}

/**
 * Where the home page sends someone who has just opened the app (the first page of this tab's
 * history): in standalone mode, the legacy chooser when nothing was selected; in embedded MBS,
 * the Search home. If Kanban was last used, open it directly. Returning to "/" never redirects.
 */
export function entryTarget(historyIndex: number | null | undefined, last: Service | null): string | null {
  if (historyIndex !== null && historyIndex !== undefined && historyIndex > 0) return null;
  if (last === null && !EMBEDDED_MBS) return LAUNCHER_PATH;
  return last === 'kanban' ? SERVICE_HOME.kanban : null;
}

/** The service a path belongs to. */
export const serviceOf = (path: string): Service => (/^\/kanban(\/|$)/.test(path) ? 'kanban' : 'bi');
