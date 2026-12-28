// #seam:ipc-contract
/**
 * feedback:* handlers – "Send feedback" (electron/services/feedback/). The
 * network call happens here in the main process, through Electron's own
 * fetch so an office proxy is respected; the renderer never talks to the
 * endpoint and never sees the install id except inside the payload preview.
 */

import { arch, release } from 'node:os';
import { join } from 'node:path';
import { app, net } from 'electron';
import { IPC } from '@shared/ipc';
import { FEEDBACK_ENDPOINT } from '@shared/product';
import type { FeedbackContext, FeedbackDraft } from '@shared/options-feedback';
import { devOverride } from '../services/dev-overrides';
import { describeOs } from '../services/feedback/payload';
import { FeedbackService } from '../services/feedback/service';
import { handle } from './guard';

/** Development only: point a dev build at a local endpoint (docs/references/feedback.md). */
const DEV_ENDPOINT_VARIABLE = 'LEGION_PDF_DEV_FEEDBACK_ENDPOINT';

function endpoint(): string {
  return (devOverride(DEV_ENDPOINT_VARIABLE) ?? FEEDBACK_ENDPOINT).trim();
}

export function registerFeedbackHandlers(): void {
  const service = new FeedbackService({
    dir: join(app.getPath('userData'), 'feedback'),
    endpoint: endpoint(),
    appVersion: app.getVersion(),
    os: describeOs(process.platform, release(), arch()),
    fetch: (url, init) => net.fetch(url, init),
  });

  handle(IPC.feedback.preview, (_event, draft: FeedbackDraft, context: FeedbackContext) =>
    service.preview(draft, context)
  );
  handle(IPC.feedback.send, (_event, draft: FeedbackDraft, context: FeedbackContext) =>
    service.send(draft, context)
  );
  handle(IPC.feedback.status, () => service.status());

  service.start();
}
