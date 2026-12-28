/**
 * Main's half of the exit round-trip (shared/exit-work.ts). Before a quit or a
 * window close, the quit guard asks the renderer what unsaved work it holds, and
 * then has it save each of its documents through its own Save – the only place
 * the redaction, signature and form questions can be asked. Same request and
 * response shape as the layout and raster bridges.
 *
 * Asking what the renderer holds has a deadline; saving does not. The inventory
 * is answered straight from the stores, so a window that cannot answer in ten
 * seconds is hung or gone, and the guard falls back on the byte store rather
 * than leaving the attorney with an app that will not close. A save may sit on
 * a dialog for as long as the attorney reads it.
 */

import { randomUUID } from 'node:crypto';
import type { BrowserWindow, WebContents } from 'electron';
import { IPC } from '@shared/ipc';
import { listen } from '../ipc/guard';
import type { ExitAnswer, ExitStep, RendererWork } from '@shared/exit-work';

const INVENTORY_TIMEOUT_MS = 10_000;

/** Null = no answer: no window, a renderer that went away, or (for the inventory) a timeout. */
type Settle = (answer: ExitAnswer | null) => void;

export class MainExitBridge {
  private readonly pending = new Map<string, Settle>();

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly inventoryTimeoutMs: number = INVENTORY_TIMEOUT_MS
  ) {
    listen(IPC.app.exitResponse, (response) => {
      const { requestId, ...answer } = response;
      this.pending.get(requestId)?.(answer);
    });
  }

  /** Every tab the renderer has open and what it holds; null when it cannot answer. */
  async inventory(): Promise<RendererWork[] | null> {
    const answer = await this.ask({ kind: 'inventory' }, this.inventoryTimeoutMs);
    return answer?.kind === 'inventory' ? answer.documents : null;
  }

  /** The renderer's own Save. Throws when it could not be asked, so the quit stops loudly. */
  async save(docId: string): Promise<boolean> {
    const answer = await this.ask({ kind: 'save', docId }, null);
    if (answer === null) throw new Error('The window closed before the document was saved.');
    if (answer.kind === 'failed') throw new Error(answer.message);
    return answer.kind === 'save' && answer.saved;
  }

  private contents(): WebContents | null {
    const contents = this.getWindow()?.webContents;
    if (contents === undefined || contents.isDestroyed() || contents.isCrashed()) return null;
    // A page still loading has not subscribed yet; it would never hear the question.
    return contents.isLoadingMainFrame() ? null : contents;
  }

  private ask(step: ExitStep, timeoutMs: number | null): Promise<ExitAnswer | null> {
    const contents = this.contents();
    if (contents === null) return Promise.resolve(null);
    const requestId = randomUUID();
    return new Promise<ExitAnswer | null>((resolve) => {
      let timer: NodeJS.Timeout | null = null;
      const settle: Settle = (answer) => {
        this.pending.delete(requestId);
        if (timer !== null) clearTimeout(timer);
        contents.off('render-process-gone', gone);
        contents.off('destroyed', gone);
        resolve(answer);
      };
      function gone(): void {
        settle(null);
      }
      if (timeoutMs !== null) timer = setTimeout(gone, timeoutMs);
      contents.once('render-process-gone', gone);
      contents.once('destroyed', gone);
      this.pending.set(requestId, settle);
      contents.send(IPC.app.exitRequest, { requestId, step });
    });
  }
}
