/**
 * Rasters for documents that have no tab.
 *
 * Main asks the renderer for page images by docId, and the renderer normally
 * finds the bytes in the open-tab store. A bulk OCR run has no tab: the file is
 * adopted into the MAIN-process store and never opened on screen, so the lookup
 * comes back empty and every page of the run would fail. This closes that gap by
 * pulling the bytes back over `file:read` and loading a pdfjs document of its
 * own.
 *
 * One document is cached at a time, and that is deliberate: a bulk run walks
 * files strictly one after another, so the cache turns "reparse a 200-page scan
 * for every page" into one parse per file — and never holds more than one
 * document's worth of memory. Moving to the next docId destroys the previous.
 *
 * A redaction is the exception: it names the version it draws, runs beside
 * whatever else is being drawn, and says itself when it is done (`forget`). Its
 * documents are held apart, so neither can take the other's away in mid-page.
 */

import { bytesAtRevision } from '@shared/page-revision';
import { sessionArrived } from './session-arrived';
import type { PDFDocumentProxy } from './pdfjs';
import { loadDocument } from './pdfjs';

async function fetchDocument(docId: string, revision?: number): Promise<PDFDocumentProxy> {
  const session = await window.librarius.file.read(docId);
  // No tab, so the store never saw this session: its pages too large to draw are named here.
  const bytes = revision === undefined ? session.bytes : bytesAtRevision(session, revision);
  sessionArrived(session);
  return loadDocument(bytes);
}

interface CacheEntry {
  version: string | number | undefined;
  docId: string;
  loading: Promise<PDFDocumentProxy>;
}

/** pdfjs 6 tears the worker down through the loading task, not the proxy. */
async function destroy(entry: CacheEntry | null): Promise<void> {
  if (entry === null) return;
  await entry.loading.then((document) => document.loadingTask.destroy()).catch(() => undefined);
}

export class DetachedDocuments {
  private current: CacheEntry | null = null;
  private readonly held = new Map<string, CacheEntry>();
  /** Identifies the newest load, so a slow failure cannot evict a newer entry. */
  private generation = 0;

  /**
   * The pdfjs document for a docId that is open in main but not on screen.
   * The cache slot is claimed BEFORE anything is awaited, so the pages of one
   * file rasterizing at the same time share a single load rather than racing
   * into several.
   */
  open(docId: string, version?: string | number): Promise<PDFDocumentProxy> {
    if (typeof version === 'string') return this.hold(docId, version);
    const cached = this.current;
    if (cached !== null && cached.docId === docId && cached.version === version)
      return cached.loading;
    this.generation += 1;
    const loading = this.replace(cached, docId, this.generation, version);
    this.current = { docId, loading, version };
    return loading;
  }

  private hold(docId: string, version: string): Promise<PDFDocumentProxy> {
    const held = this.held.get(docId);
    if (held?.version === version) return held.loading;
    void destroy(held ?? null);
    const loading = fetchDocument(docId);
    this.held.set(docId, { docId, loading, version });
    return loading;
  }

  async forget(docId: string): Promise<void> {
    const held = this.held.get(docId) ?? null;
    this.held.delete(docId);
    await destroy(held);
    if (this.current?.docId !== docId) return;
    const previous = this.current;
    this.current = null;
    await destroy(previous);
  }

  /** Tears down every document. Safe to call when there is none. */
  async dispose(): Promise<void> {
    const all = [this.current, ...this.held.values()];
    this.current = null;
    this.held.clear();
    await Promise.all(all.map(destroy));
  }

  private async replace(
    previous: CacheEntry | null,
    docId: string,
    generation: number,
    revision?: number
  ): Promise<PDFDocumentProxy> {
    await destroy(previous);
    try {
      return await fetchDocument(docId, revision);
    } catch (error) {
      // A failed load is never left in the cache to fail every later page.
      if (this.generation === generation) this.current = null;
      throw error;
    }
  }
}
