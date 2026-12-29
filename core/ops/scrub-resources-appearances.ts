/**
 * The appearance streams of a page's notes and form fields. Each is a small
 * drawing with resources of its own, and a producer may point those at the
 * page's shared dictionary (LibreOffice does it for pages), which would keep
 * a removed page's pictures reachable through a kept page's form field. So
 * they are trimmed like any other reusable graphic (scrub-resources-walk.ts).
 */

import { PDFArray, PDFDict, PDFName, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFPageLeaf } from 'pdf-lib';

/** Normal, rollover and down appearances; each a stream or a stream per state. */
const KINDS = { AP: ['N', 'R', 'D'], MK: ['I', 'RI', 'IX'] } as const;

function streamsOf(context: PDFContext, annotation: PDFDict, key: keyof typeof KINDS): PDFStream[] {
  const appearance = annotation.lookup(PDFName.of(key));
  if (!(appearance instanceof PDFDict)) return [];
  return KINDS[key].flatMap((kind) => {
    const entry = context.lookup(appearance.get(PDFName.of(kind)));
    if (entry instanceof PDFStream) return [entry];
    if (!(entry instanceof PDFDict)) return [];
    return entry
      .values()
      .map((state) => context.lookup(state))
      .filter((state): state is PDFStream => state instanceof PDFStream);
  });
}

/** Every appearance stream with a /Resources of its own on one page. */
export function appearanceStreams(context: PDFContext, node: PDFPageLeaf): PDFStream[] {
  const annotations = context.lookup(node.get(PDFName.of('Annots')));
  if (!(annotations instanceof PDFArray)) return [];
  return annotations
    .asArray()
    .map((entry) => context.lookup(entry))
    .flatMap((annotation) => {
      if (!(annotation instanceof PDFDict)) return [];
      return [...streamsOf(context, annotation, 'AP'), ...streamsOf(context, annotation, 'MK')];
    })
    .filter((stream) => context.lookup(stream.dict.get(PDFName.Resources)) instanceof PDFDict);
}
