import type { ComponentType } from 'react';
import type { IconProps } from '@chakra-ui/react';
import {
  BookIcon, HomeIcon, LayoutIcon, SearchIcon, TableIcon, UploadIcon,
} from '../icons';
import { t } from '../i18n/index.ts';

export interface NavItem {
  to: string;
  label: string;
  /** one line in plain words: the menu's tooltip and the text on the home page */
  hint: string;
  icon: ComponentType<IconProps>;
  milestone?: string; // set while the section is still a placeholder
  adminOnly?: boolean;
  end?: boolean; // active only on exactly this path (saved questions live under /questions/:id)
  /** another way to do what the item above does (SQL editor, Combine under New question): shown indented */
  sub?: boolean;
}

export interface NavGroup {
  id: string;
  /** null: no heading (Home at the top, Admin at the bottom) */
  label: string | null;
  items: NavItem[];
}

/**
 * The menu, grouped by what people want to do (M11, "a calmer menu"). Every section of the
 * app stays one click away; the variants of asking a question sit under "New question".
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'home',
    label: null,
    items: [{ to: '/search-engine', label: t('Home'), icon: HomeIcon, end: true, hint: t('Where to start: your dashboards and what you opened last.') }],
  },
  {
    id: 'lookup',
    label: t('Look up'),
    items: [
      { to: '/search', label: t('Search'), icon: SearchIcon, hint: t('Find a value in every table of a database at once.') },
      { to: '/browse', label: t('Browse'), icon: TableIcon, hint: t('Page through any table, sort, filter and export it to CSV.') },
      { to: '/glossary', label: t('Glossary'), icon: BookIcon, hint: t('What the business terms and numbers mean.') },
    ],
  },
  {
    id: 'answer',
    label: t('Answer questions'),
    items: [
      { to: '/datasets', label: t('Uploads'), icon: UploadIcon, hint: t('Upload CSV, Excel or Parquet files.') },
    ],
  },
  {
    id: 'share',
    label: t('Saved and shared'),
    items: [
      { to: '/questions', label: t('Saved questions'), icon: BookIcon, hint: t('Version history') },
      { to: '/dashboards', label: t('Dashboards'), icon: LayoutIcon, hint: t('Saved dashboards and their version history.') },
    ],
  },
  {
    id: 'admin',
    label: null,
    items: [
    ],
  },
];

/** Every section, in menu order. */
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

/** The groups a person sees (admins also see Admin); empty groups are left out. */
export function visibleGroups(isAdmin: boolean): NavGroup[] {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((item) => isAdmin || !item.adminOnly) })).filter((g) => g.items.length > 0);
}

/** A stable test id for a menu entry: "nav-home", "nav-search", "nav-questions" ... */
export const navTestId = (to: string): string => `nav-${to.replace(/^\//, '') || 'home'}`;
