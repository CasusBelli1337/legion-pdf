import { PageNotReadyError } from '@shared/page-revision';

const RETRY_MS = 100;
const WAIT_MS = 2500;

/** Only a version mismatch is temporary. Give each attempt its own request id and drawing slot. */
export async function whenPageReady<T>(ask: () => Promise<T>): Promise<T> {
  const until = Date.now() + WAIT_MS;
  for (;;) {
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof PageNotReadyError) || Date.now() >= until) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}
