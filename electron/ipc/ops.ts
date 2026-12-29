// #seam:ipc-contract
/**
 * LANE B (core ops) — every `ops:*` channel, wired to the pure functions in
 * core/ops over the doc store's bytes. This file holds no PDF logic: it reads
 * bytes, calls core, swaps the store's copy on success (which marks the
 * document dirty), and streams page-level progress to the UI. The channels
 * that build a whole new document (combine, split, extract) are in
 * ops-assembly.ts and registered from here.
 */

import { basename } from 'node:path';
import { IPC } from '@shared/ipc';
import type {
  BookmarkNode,
  DeletePagesOptions,
  FillFormDetail,
  FillFormOptions,
  FlattenDetail,
  FlattenOptions,
  InsertBlankOptions,
  InsertFromDetail,
  InsertFromOptions,
  OpResult,
  PageMap,
  ReorderOptions,
  RotateOptions,
  ScrubDetail,
  ScrubMetadataOptions,
} from '@shared/types';
import {
  deletePages,
  fillFormFields,
  flattenAnnotations,
  getBookmarks,
  insertBlankPages,
  insertedPagesMap,
  insertPagesFrom,
  inspectHiddenInformation,
  removedPagesMap,
  reorderedPagesMap,
  reorderPages,
  rotatePages,
  scrubMetadata,
  setBookmarks,
} from '@core/ops';
import { carryBook } from '@core/ops/scrub-render-book';
import { unseenPagesOf } from '../services/export/unseen-pages';
import { unseenOnPages } from '../services/export/unseen-reader';
import { hiddenRenderOf, type HiddenRender } from '../services/hidden-render';
import { ADDS_ONLY, type Touched } from '../services/page-ledger';
import { readPdfFile } from '../services/pdf-intake';
import { explainSourceFailure } from '../services/source-diagnosis';
import type { IpcContext } from './context';
import { handle } from './guard';
import { registerAssemblyHandlers } from './ops-assembly';
import { reporter } from './ops-progress';

/** Swaps the store's bytes for the op's output; the store marks it dirty. */
async function keep<T>(
  context: IpcContext,
  docId: string,
  result: OpResult<T>,
  pageMap?: PageMap,
  touched?: Touched
): Promise<OpResult<T>> {
  await context.store.setBytes(docId, result.bytes, undefined, undefined, pageMap, touched);
  return result;
}

/** Every handler here that renumbers pages says where they went (`#seam:page-moves`). */
async function keepMoved<T>(
  context: IpcContext,
  docId: string,
  result: OpResult<T>,
  pageMapOf: (result: OpResult<T>) => PageMap
): Promise<OpResult<T>> {
  return keep(context, docId, result, pageMapOf(result));
}

function registerPageHandlers(context: IpcContext): void {
  handle(IPC.ops.reorder, async (_event, docId: string, options: ReorderOptions) =>
    keepMoved(
      context,
      docId,
      await reorderPages(
        context.store.bytes(docId),
        options,
        reporter(context, docId, 'Reordering')
      ),
      () => reorderedPagesMap(options.order)
    )
  );
  handle(IPC.ops.rotate, async (_event, docId: string, options: RotateOptions) =>
    keep(
      context,
      docId,
      await rotatePages(context.store.bytes(docId), options, reporter(context, docId, 'Rotating')),
      undefined,
      options.pages
    )
  );
  handle(IPC.ops.delete, async (_event, docId: string, options: DeletePagesOptions) =>
    keepMoved(
      context,
      docId,
      await deletePages(
        context.store.bytes(docId),
        options,
        reporter(context, docId, 'Deleting pages'),
        context.store.session(docId).fileName
      ),
      (result) => removedPagesMap(result.pagesIn, options.pages)
    )
  );
  handle(IPC.ops.insertBlank, async (_event, docId: string, options: InsertBlankOptions) =>
    keepMoved(
      context,
      docId,
      await insertBlankPages(context.store.bytes(docId), options),
      (result) => insertedPagesMap(result.pagesIn, options.atPage, options.count)
    )
  );

  handle(IPC.ops.insertFrom, (_event, docId: string, options: InsertFromOptions) =>
    handleInsertFrom(context, docId, options)
  );
}

async function handleInsertFrom(
  context: IpcContext,
  docId: string,
  options: InsertFromOptions
): Promise<OpResult<InsertFromDetail>> {
  const sourceBytes = await readPdfFile(options.sourceFilePath);
  const settings = {
    atPage: options.atPage,
    sourceBytes,
    sourceName: basename(options.sourceFilePath),
    ...(options.sourcePages === undefined ? {} : { sourcePages: options.sourcePages }),
  };
  const result = await insertPagesFrom(
    context.store.bytes(docId),
    settings,
    reporter(context, docId, 'Inserting pages')
  ).catch(async (error: unknown) => {
    throw await explainSourceFailure(error, [
      { filePath: options.sourceFilePath, bytes: sourceBytes },
    ]);
  });
  return keepMoved(context, docId, result, (done) =>
    insertedPagesMap(done.pagesIn, options.atPage, done.pagesOut - done.pagesIn)
  );
}

/** The render test draws through the same raster bridge OCR and redaction use. */
function hiddenRenderFor(context: IpcContext): HiddenRender {
  return hiddenRenderOf(context, (docId, phase, current, total) =>
    context.emitProgress(IPC.ops.progress, { docId, phase, current, total })
  );
}

function registerDocumentHandlers(context: IpcContext): void {
  handle(IPC.ops.bookmarksGet, (_event, docId: string): Promise<BookmarkNode[]> => {
    return getBookmarks(context.store.bytes(docId));
  });

  handle(IPC.ops.unseenText, (_event, docId: string, pages?: number[]) => {
    const bytes = context.store.bytes(docId);
    return pages === undefined ? unseenPagesOf(bytes) : unseenOnPages(bytes, pages);
  });

  handle(IPC.ops.bookmarksSet, async (_event, docId: string, tree: BookmarkNode[]) =>
    keep(context, docId, await setBookmarks(context.store.bytes(docId), tree), undefined, ADDS_ONLY)
  );

  handle(
    IPC.ops.flatten,
    async (_event, docId: string, options: FlattenOptions): Promise<OpResult<FlattenDetail>> =>
      keep(
        context,
        docId,
        await flattenAnnotations(
          context.store.bytes(docId),
          options,
          reporter(context, docId, 'Flattening markups and form fields')
        ),
        undefined,
        ADDS_ONLY
      )
  );

  handle(
    IPC.ops.fillForm,
    async (_event, docId: string, options: FillFormOptions): Promise<OpResult<FillFormDetail>> => {
      const result = await fillFormFields(
        context.store.bytes(docId),
        options,
        reporter(context, docId, 'Filling form fields')
      );
      // A new answer takes the place of the one a mark may have been drawn over.
      return keep(context, docId, result, undefined, result.detail.areas);
    }
  );
}

/** Remove hidden information: the look, the removal, and the Cancel for either. */
function registerHiddenHandlers(context: IpcContext): void {
  const hidden = hiddenRenderFor(context);

  handle(
    IPC.ops.scrubMetadata,
    async (
      _event,
      docId: string,
      options: ScrubMetadataOptions
    ): Promise<OpResult<ScrubDetail>> => {
      const bytes = context.store.bytes(docId);
      const result = await hidden.with(docId, bytes, (check) =>
        scrubMetadata(bytes, options, check)
      );
      // Pages the removal did not touch keep what drawing found of them.
      carryBook(bytes, result.bytes);
      return keep(context, docId, result);
    }
  );

  handle(IPC.ops.inspectHidden, (_event, docId: string) => {
    const bytes = context.store.bytes(docId);
    return hidden.with(docId, bytes, (check) => inspectHiddenInformation(bytes, check));
  });

  handle(IPC.ops.cancelHidden, (_event, docId: string): void => hidden.cancel(docId));
}

export function registerOpsHandlers(context: IpcContext): void {
  registerHiddenHandlers(context);
  registerAssemblyHandlers(context);
  registerPageHandlers(context);
  registerDocumentHandlers(context);
}
