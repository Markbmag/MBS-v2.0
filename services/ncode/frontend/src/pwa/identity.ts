/**
 * Which MBS service the phone puts on its home screen: MBS Kanban on /kanban pages, MBS Search elsewhere.
 */
export type AppService = 'bi' | 'kanban';

export interface AppIdentity {
  manifest: string;
  icon: string;
  title: string; // the name under the icon on an iPhone
  documentTitle: string;
}

export function identityOf(service: AppService): AppIdentity {
  return service === 'kanban'
    ? { manifest: '/ncode/kanban.webmanifest', icon: '/ncode/icons/kanban-180.png', title: 'MBS Kanban', documentTitle: 'MBS Kanban' }
    : { manifest: '/ncode/manifest.webmanifest', icon: '/ncode/icons/ncode-180.png', title: 'MBS Search', documentTitle: '' };
}

let originalTitle: string | null = null;

export function setAppIdentity(service: AppService): void {
  if (typeof document === 'undefined') return;
  const id = identityOf(service);
  if (originalTitle === null) originalTitle = document.title;
  document.querySelector('link[data-pwa="manifest"]')?.setAttribute('href', id.manifest);
  document.querySelector('link[data-pwa="icon"]')?.setAttribute('href', id.icon);
  document.querySelector('meta[data-pwa="title"]')?.setAttribute('content', id.title);
  document.title = id.documentTitle || originalTitle;
}
