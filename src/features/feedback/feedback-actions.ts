/**
 * Opening the feedback panel and pressing Send. The context is taken at the
 * moment the panel is asked for – which tool and side panel were open then –
 * because once the panel is showing, "the tool that is open" is feedback itself.
 */

import { currentTheme } from '@renderer/app/theme';
import { useLayoutStore } from '@renderer/app/shell/layout-store';
import { useAppStore } from '@renderer/app/store';
import { describeError } from '@renderer/lib/describe-error';
import type { FeedbackContext } from '@shared/options-feedback';
import { isHandedOver } from './feedback-copy';
import { draftOf, useFeedbackStore } from './feedback-store';

export const FEEDBACK_TOOL_ID = 'feedback';

/** Window facts only. Nothing about the open document is read here, on purpose. */
export function captureContext(): FeedbackContext {
  const tool = useAppStore.getState().activeToolId;
  return {
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
    theme: currentTheme(),
    tool: tool === FEEDBACK_TOOL_ID ? null : tool,
    panel: useLayoutStore.getState().railPanel,
  };
}

export async function refreshFeedbackStatus(): Promise<void> {
  try {
    useFeedbackStore.getState().setStatus(await window.librarius.feedback.status());
  } catch {
    useFeedbackStore.getState().setStatus(null);
  }
}

const WATCH_EVERY_MS = 3_000;

/**
 * Keeps the panel's count true while it is open: saved pieces are sent in the
 * background, so the count is asked for again while any are on their way.
 * Returns the call that stops it.
 */
export function watchFeedbackStatus(): () => void {
  void refreshFeedbackStatus();
  const timer = window.setInterval(() => {
    const status = useFeedbackStore.getState().status;
    if (status !== null && status.endpointSet && status.waiting > 0) void refreshFeedbackStatus();
  }, WATCH_EVERY_MS);
  return () => window.clearInterval(timer);
}

/** The foot of All tools, Help > Send Feedback, and F8. Asking again shuts it. */
export function openFeedback(): void {
  const app = useAppStore.getState();
  if (app.activeToolId === FEEDBACK_TOOL_ID) {
    app.setActiveTool(null);
    return;
  }
  const feedback = useFeedbackStore.getState();
  feedback.setContext(captureContext());
  feedback.setResult(null);
  app.setActiveTool(FEEDBACK_TOOL_ID);
  void refreshFeedbackStatus();
}

/**
 * The window and theme as they are now; the tool and side panel as they were
 * when the panel was asked for (now, "the open tool" is feedback itself).
 */
export function contextOf(): FeedbackContext {
  const opened = useFeedbackStore.getState().context;
  const now = captureContext();
  return opened === null ? now : { ...now, tool: opened.tool, panel: opened.panel };
}

export async function sendFeedback(): Promise<void> {
  const feedback = useFeedbackStore.getState();
  if (feedback.isSending) return;
  feedback.setSending(true);
  feedback.setResult(null);
  try {
    const result = await window.librarius.feedback.send(draftOf(feedback), contextOf());
    feedback.setResult(result);
    if (isHandedOver(result)) feedback.clearDraft();
  } catch (error) {
    feedback.setResult({
      kind: 'not-saved',
      message: `Your feedback was not sent. ${describeError(error)} Your words are still here.`,
    });
  } finally {
    feedback.setSending(false);
    void refreshFeedbackStatus();
  }
}
