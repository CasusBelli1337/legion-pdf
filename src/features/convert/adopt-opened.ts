/**
 * What the renderer does with the answer to `file:open`: the session becomes a
 * tab, the conversion's receipt sentences become the footer line, and a web
 * page's local files are kept for the notice that names them. One function,
 * so opening a page and converting it again cannot drift apart.
 */

import type { OpenedDocument } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { useConversionStore } from './conversion-store';

/** Opens the tab and returns its document id. `extraNote` follows the receipt. */
export function adoptOpened(
  sourcePath: string,
  opened: OpenedDocument,
  extraNote?: string
): string {
  const { notes, localFiles, ...session } = opened;
  const store = useAppStore.getState();
  store.openSession(session);
  const conversions = useConversionStore.getState();
  conversions.keepOnly(useAppStore.getState().sessions.map((item) => item.id));
  conversions.remember(session.id, sourcePath, localFiles);
  const sentences = [...(notes ?? []), ...(extraNote === undefined ? [] : [extraNote])];
  // A converted web page says what it loaded and what is missing from the PDF.
  if (sentences.length > 0) store.setNotice(sentences.join(' '), session.id);
  return session.id;
}
