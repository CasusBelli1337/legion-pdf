// #seam:tool-registry
/**
 * Config over code: a new tool is a new entry here and nothing else. Each
 * feature lane replaces the `panel` import of ITS OWN entry with the real
 * component and touches no other line of this file.
 */

import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import { BadgeInfo, MessageSquareHeart, ShieldCheck, Stamp } from 'lucide-react';
import { AboutPanel, PrivacyPanel } from '@renderer/features/about';
import { CenturionPanel } from '@renderer/features/centurion';
import { CombinePanel } from '@renderer/features/combine';
import { EsignPanel } from '@renderer/features/esign';
import { ExportPanel } from '@renderer/features/export';
import { FeedbackPanel } from '@renderer/features/feedback';
import { FormsPanel } from '@renderer/features/forms';
import { OcrPanel } from '@renderer/features/ocr';
import { OrganizePanel } from '@renderer/features/organize';
import { PropertiesPanel } from '@renderer/features/properties';
import { RedactPanel } from '@renderer/features/redact';
import { BatesPanel, StampsPanel, useStampsTitle } from '@renderer/features/stamps';
import { PRODUCT_NAME } from '@shared/product';
import { catalogEntry } from './tool-catalog';

export interface ToolPanel {
  /** Stable id, also the tool-dock selection key. */
  id: string;
  /**
   * The pane header's words. For a tool on the All tools list it IS that
   * entry's name (`tool-catalog.ts`), so the header never says something else.
   */
  title: string;
  /**
   * The header's words while the panel is open: `title`, except in a panel
   * that holds several jobs (Stamps), which names the one on screen.
   */
  useTitle(): string;
  icon: LucideIcon;
  /** Rendered in the left tool dock — it pushes the document aside, never overlays it. */
  panel: ComponentType;
}

/** A panel that is one All tools job: its name and icon come from the catalog. */
function job(id: string, panel: ComponentType): ToolPanel {
  const entry = catalogEntry(id);
  return { id, title: entry.title, useTitle: () => entry.title, icon: entry.icon, panel };
}

/** A panel that is not a job on a document (Send feedback, About, Privacy). */
function page(id: string, title: string, icon: LucideIcon, panel: ComponentType): ToolPanel {
  return { id, title, useTitle: () => title, icon, panel };
}

export const TOOL_PANELS: readonly ToolPanel[] = [
  job('organize', OrganizePanel),
  job('combine', CombinePanel),
  job('bates', BatesPanel),
  // Five jobs share this panel, one tab each; the header names the tab's job.
  { id: 'stamps', title: 'Stamps', useTitle: useStampsTitle, icon: Stamp, panel: StampsPanel },
  job('forms', FormsPanel),
  job('ocr', OcrPanel),
  job('redact', RedactPanel),
  job('esign', EsignPanel),
  job('export', ExportPanel),
  job('properties', PropertiesPanel),
  job('centurion', CenturionPanel),
  page('feedback', 'Send feedback', MessageSquareHeart, FeedbackPanel),
  page('about', `About ${PRODUCT_NAME}`, BadgeInfo, AboutPanel),
  page('privacy', 'Privacy', ShieldCheck, PrivacyPanel),
];

export function findToolPanel(toolId: string | null): ToolPanel | null {
  return TOOL_PANELS.find((tool) => tool.id === toolId) ?? null;
}
