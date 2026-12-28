/** The side panels the right strip offers, top to bottom. Config over code. */

import { Bookmark, Files, MessagesSquare } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { RailPanel } from '../../app/shell/layout-store';

export interface RailEntry {
  id: RailPanel;
  /** The panel's heading, and the icon's tooltip. */
  title: string;
  icon: LucideIcon;
}

export const RAIL_ENTRIES: readonly RailEntry[] = [
  { id: 'pages', title: 'Pages', icon: Files },
  { id: 'bookmarks', title: 'Bookmarks', icon: Bookmark },
  { id: 'comments', title: 'Comments', icon: MessagesSquare },
];
