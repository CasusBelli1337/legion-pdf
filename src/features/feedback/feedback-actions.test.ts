import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FeedbackContext,
  FeedbackDraft,
  FeedbackSendResult,
  FeedbackStatus,
} from '@shared/options-feedback';
import { useLayoutStore } from '@renderer/app/shell/layout-store';
import { useAppStore } from '@renderer/app/store';
import { contextOf, openFeedback, sendFeedback, watchFeedbackStatus } from './feedback-actions';
import { useFeedbackStore } from './feedback-store';

const sent: Array<{ draft: FeedbackDraft; context: FeedbackContext }> = [];
let answer: FeedbackSendResult = { kind: 'sent', number: 344 };
const NOTHING_WAITS: FeedbackStatus = {
  waiting: 0,
  endpointSet: true,
  sentLater: [],
  refusedLater: 0,
  problem: null,
};
let status: FeedbackStatus = NOTHING_WAITS;
let asked = 0;
const page = { innerWidth: 1440, innerHeight: 900, theme: 'light' };

beforeEach(() => {
  sent.length = 0;
  status = NOTHING_WAITS;
  asked = 0;
  answer = { kind: 'sent', number: 344 };
  Object.assign(page, { innerWidth: 1440, innerHeight: 900, theme: 'light' });
  vi.stubGlobal('document', {
    documentElement: {
      dataset: {
        get theme() {
          return page.theme;
        },
      },
    },
  });
  vi.stubGlobal('window', {
    get innerWidth() {
      return page.innerWidth;
    },
    get innerHeight() {
      return page.innerHeight;
    },
    setInterval: (work: () => void, ms: number) => setInterval(work, ms),
    clearInterval: (timer: number) => clearInterval(timer),
    librarius: {
      feedback: {
        status: () => {
          asked += 1;
          return Promise.resolve(status);
        },
        send: (draft: FeedbackDraft, context: FeedbackContext) => {
          sent.push({ draft, context });
          return Promise.resolve(answer);
        },
      },
    },
  });
  useAppStore.getState().setActiveTool(null);
  useLayoutStore.setState({ railPanel: null });
  useFeedbackStore.setState({ context: null, result: null, isSending: false, wantsContact: false });
  useFeedbackStore.getState().clearDraft();
});

describe('opening the feedback panel', () => {
  it('remembers which tool and side panel were open, then shows itself', () => {
    useAppStore.getState().setActiveTool('redact');
    useLayoutStore.setState({ railPanel: 'pages' });
    openFeedback();
    expect(useAppStore.getState().activeToolId).toBe('feedback');
    expect(contextOf()).toEqual({
      windowWidth: 1440,
      windowHeight: 900,
      theme: 'light',
      tool: 'redact',
      panel: 'pages',
    });
  });

  it('shuts on a second ask (F8 toggles)', () => {
    openFeedback();
    openFeedback();
    expect(useAppStore.getState().activeToolId).toBeNull();
  });

  it('reports the window and theme as they are at Send, not as they were when it opened', () => {
    openFeedback();
    Object.assign(page, { innerWidth: 1000, innerHeight: 700, theme: 'dark' });
    expect(contextOf()).toMatchObject({ windowWidth: 1000, windowHeight: 700, theme: 'dark' });
  });

  it('reads nothing about the open document', () => {
    openFeedback();
    expect(Object.keys(contextOf()).sort()).toEqual([
      'panel',
      'theme',
      'tool',
      'windowHeight',
      'windowWidth',
    ]);
  });
});

describe('pressing Send', () => {
  it('hands main the draft and the context, shows the number and empties the form', async () => {
    openFeedback();
    useFeedbackStore.getState().setRating(4);
    useFeedbackStore.getState().setWords('Bates numbering was quick.');
    await sendFeedback();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.draft).toEqual({
      rating: 4,
      topic: null,
      words: 'Bates numbering was quick.',
      contactEmail: null,
    });
    expect(useFeedbackStore.getState().result).toEqual({ kind: 'sent', number: 344 });
    expect(useFeedbackStore.getState().words).toBe('');
    expect(useFeedbackStore.getState().isSending).toBe(false);
  });

  it('keeps the words on the panel when the piece was not taken', async () => {
    answer = { kind: 'refused', message: 'That topic is not one we know.' };
    openFeedback();
    useFeedbackStore.getState().setWords('Keep me.');
    await sendFeedback();
    expect(useFeedbackStore.getState().words).toBe('Keep me.');
  });
});

describe('while the panel is open', () => {
  it('keeps the count true as saved pieces go, and stops asking once none wait or it is shut', async () => {
    vi.useFakeTimers();
    try {
      status = { ...NOTHING_WAITS, waiting: 2 };
      const stop = watchFeedbackStatus();
      await vi.advanceTimersByTimeAsync(0);
      expect(useFeedbackStore.getState().status?.waiting).toBe(2);

      status = { ...NOTHING_WAITS, sentLater: [4, 5] };
      await vi.advanceTimersByTimeAsync(3_000);
      expect(useFeedbackStore.getState().status).toEqual(status);
      const askedWhenDone = asked;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(asked).toBe(askedWhenDone);

      status = { ...NOTHING_WAITS, waiting: 1 };
      useFeedbackStore.getState().setStatus(status);
      stop();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(asked).toBe(askedWhenDone);
    } finally {
      vi.useRealTimers();
    }
  });
});
