// #seam:ipc-contract
/**
 * LANE B (core ops) — the `ops:*` channels that build a WHOLE NEW document:
 * combine, split, and extract. registerOpsHandlers in ops.ts registers them
 * with the rest; like the rest, they hold no PDF logic of their own.
 */

import { basename } from 'node:path';
import { IPC } from '@shared/ipc';
import type {
  ExtractDetail,
  ExtractOptions,
  MergeDetail,
  MergeOptions,
  MergeSource,
  OpResult,
  SplitDetail,
  SplitOptions,
} from '@shared/types';
import type { MergeSourceDocument } from '@core/ops';
import { extractPages, mergeDocuments, removedPagesMap, splitByRanges } from '@core/ops';
import { readOpenableFile } from '../services/pdf-intake';
import { explainSourceFailure, type DiskSource } from '../services/source-diagnosis';
import type { IpcContext } from './context';
import { handle } from './guard';
import { reporter } from './ops-progress';

/**
 * Ops that produce a WHOLE NEW document (combine, split parts, extract) adopt it
 * into the store here; the id travels back in the op's `detail` and the renderer
 * opens it in a fresh tab.
 */
async function adopt(context: IpcContext, bytes: Uint8Array, fileName: string): Promise<string> {
  const session = await context.store.adopt(bytes, fileName);
  return session.id;
}

function stem(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '');
}

function partName(fileName: string, range: string, index: number): string {
  const label = range.trim().replace(/[^0-9a-z-]+/gi, '_');
  return `${stem(fileName)} ${label.length > 0 ? label : `part ${index + 1}`}.pdf`;
}

/** A combine input, with what converting it had to say (nothing for a PDF or an open tab). */
type ResolvedSource = MergeSourceDocument & { notes: string[] };

async function resolveSource(context: IpcContext, source: MergeSource): Promise<ResolvedSource> {
  if (source.docId !== undefined) {
    return {
      name: context.store.session(source.docId).fileName,
      bytes: context.store.bytes(source.docId),
      notes: [],
    };
  }
  if (source.filePath !== undefined) {
    // Not necessarily a PDF: a Word document or a scan dropped into Combine is
    // converted here on the way in, so merge only ever sees PDF bytes.
    return { name: basename(source.filePath), ...(await readOpenableFile(source.filePath)) };
  }
  throw new Error('One of the files to combine has no open document and no path on disk.');
}

/** Each converted file's receipt sentences, led by its name: a combine has several files. */
function conversionNotes(sources: readonly ResolvedSource[]): string[] {
  return sources.flatMap(({ name, notes }) => notes.map((note) => `${name}: ${note}`));
}

/** The files read off disk for this combine, so a damaged one can be named. */
function fromDisk(
  requested: readonly MergeSource[],
  resolved: readonly MergeSourceDocument[]
): DiskSource[] {
  return requested.flatMap(({ docId, filePath }, index) => {
    const bytes = resolved[index]?.bytes;
    if (docId !== undefined || filePath === undefined || bytes === undefined) return [];
    return [{ filePath, bytes }];
  });
}

async function handleMerge(
  context: IpcContext,
  options: MergeOptions
): Promise<OpResult<MergeDetail>> {
  const sources = await Promise.all(
    options.sources.map((source) => resolveSource(context, source))
  );
  const result = await mergeDocuments(
    sources,
    { preserveBookmarks: options.preserveBookmarks, bookmarkEachFile: options.bookmarkEachFile },
    reporter(context, null, 'Combining files')
  ).catch(async (error: unknown) => {
    throw await explainSourceFailure(error, fromDisk(options.sources, sources));
  });
  const docId = await adopt(context, result.bytes, 'Combined.pdf');
  const notes = [...result.detail.notes, ...conversionNotes(sources)];
  return { ...result, detail: { ...result.detail, docId, notes } };
}

async function handleSplit(
  context: IpcContext,
  docId: string,
  options: SplitOptions
): Promise<OpResult<SplitDetail>> {
  const fileName = context.store.session(docId).fileName;
  const result = await splitByRanges(
    context.store.bytes(docId),
    options.ranges,
    reporter(context, docId, 'Splitting'),
    fileName
  );
  const partDocIds: string[] = [];
  for (const [index, part] of result.detail.parts.entries()) {
    partDocIds.push(
      await adopt(context, part, partName(fileName, options.ranges[index] ?? '', index))
    );
  }
  return {
    bytes: result.bytes,
    pagesIn: result.pagesIn,
    pagesOut: result.pagesOut,
    detail: {
      partDocIds,
      partPageCounts: result.detail.partPageCounts,
      notes: result.detail.notes,
    },
  };
}

async function handleExtract(
  context: IpcContext,
  docId: string,
  options: ExtractOptions
): Promise<OpResult<ExtractDetail>> {
  const fileName = context.store.session(docId).fileName;
  const result = await extractPages(
    context.store.bytes(docId),
    options,
    reporter(context, docId, 'Extracting pages'),
    fileName
  );
  // The source is only touched when the pages were MOVED out; `sourceBytes` is
  // the rebuilt document in that case and the untouched input otherwise.
  if (options.removeFromSource) {
    // The moved-out pages are gone from the source: say so (`#seam:page-moves`).
    const moved = removedPagesMap(result.pagesIn, options.pages);
    await context.store.setBytes(docId, result.detail.sourceBytes, undefined, undefined, moved);
  }
  return {
    bytes: result.bytes,
    pagesIn: result.pagesIn,
    pagesOut: result.pagesOut,
    detail: {
      docId: await adopt(context, result.bytes, `${stem(fileName)} extracted.pdf`),
      extractedPages: result.detail.extractedPages,
      sourceRebuilt: options.removeFromSource,
      sourcePageCount: result.detail.sourcePageCount,
      notes: result.detail.notes,
    },
  };
}

export function registerAssemblyHandlers(context: IpcContext): void {
  handle(IPC.ops.merge, (_event, options: MergeOptions) => handleMerge(context, options));

  handle(IPC.ops.split, (_event, docId: string, options: SplitOptions) =>
    handleSplit(context, docId, options)
  );

  handle(IPC.ops.extract, (_event, docId: string, options: ExtractOptions) =>
    handleExtract(context, docId, options)
  );
}
