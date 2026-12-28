/**
 * The files on this computer a converted page asked for, BY NAME: every one
 * that went into the PDF, and every one beside the page that did not. A count
 * is not enough here – "2 pictures were loaded" does not tell the attorney
 * that one of them was another client's scan (red team R6-M1).
 *
 * Each name once, however often Chromium asked for it, in name order so the
 * same page reads the same way twice.
 *
 * Plain Node on purpose: no `electron` import (#seam:convert-electron-lazy).
 */

import type { ConversionLocalFiles } from '@shared/types';
import { countOf } from '@shared/plural';

function inNameOrder(names: ReadonlySet<string>): string[] {
  return [...names].sort((left, right) => left.localeCompare(right));
}

export class LocalFiles {
  private readonly used = new Set<string>();
  private readonly offered = new Set<string>();

  /** A local file the window loaded. */
  use(name: string): void {
    this.used.add(name);
  }

  /** A file beside the page the window was refused. */
  offer(name: string): void {
    this.offered.add(name);
  }

  report(): ConversionLocalFiles {
    return { used: inNameOrder(this.used), offered: inNameOrder(this.offered) };
  }
}

/** Names the files beside the page that were left out; nothing when there are none. */
export function offeredNote({ offered }: ConversionLocalFiles): string[] {
  if (offered.length === 0) return [];
  const asked = offered.length === 1 ? 'was asked for and' : 'were asked for and';
  return [
    `${countOf(offered.length, 'file')} beside the page ${asked} not loaded: ${offered.join(', ')}.`,
  ];
}

/** Names every local file that is in the PDF; nothing when there are none. */
export function usedNote({ used }: ConversionLocalFiles): string[] {
  if (used.length === 0) return [];
  const loaded = used.length === 1 ? 'was loaded' : 'were loaded';
  return [`${countOf(used.length, 'local file')} ${loaded} into this PDF: ${used.join(', ')}.`];
}
