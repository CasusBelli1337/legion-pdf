// Launches the BUILT app for the release proof and answers the native dialogs
// nothing can click under a virtual screen (Open, Save As, message boxes) from
// queues held in the main process. Everything else is done by real clicks.
import { _electron as electron } from 'playwright-core';
import path from 'node:path';

export const APP_DIR = path.resolve(import.meta.dirname, '..', '..');

// Runs in the main process. Safe to run twice: it only sets the queues and the stand-ins.
function holdDialogs({ dialog }) {
  const qa = { open: [], save: [], box: [], asked: [] };
  globalThis.__releaseProof = qa;
  dialog.showOpenDialog = async () => {
    const next = qa.open.shift();
    return next ? { canceled: false, filePaths: next } : { canceled: true, filePaths: [] };
  };
  dialog.showSaveDialog = async () => {
    const next = qa.save.shift();
    return next ? { canceled: false, filePath: next } : { canceled: true };
  };
  dialog.showMessageBox = async (...args) => {
    const prompt = args.find((arg) => Array.isArray(arg?.buttons)) ?? {};
    const wanted = qa.box.shift();
    const index = (prompt.buttons ?? []).findIndex((label) => wanted && label.includes(wanted));
    qa.asked.push({ message: prompt.message, detail: prompt.detail, buttons: prompt.buttons });
    return { response: index >= 0 ? index : (prompt.cancelId ?? 1), checkboxChecked: false };
  };
}

/**
 * On a busy machine Electron can collect the promise of the first calls into the main process
 * before it answers. Nothing has been checked yet, so that one error is asked again.
 */
async function untilAnswered(call, tries = 8) {
  for (let left = tries; ; left -= 1) {
    try {
      return await call();
    } catch (error) {
      if (left <= 1 || !/promise was garbage collected/i.test(error.message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

export async function launchApp(workDir, files = []) {
  if (!process.env.DISPLAY) {
    throw new Error('No DISPLAY – run under xvfb-run (qa/release-proof.sh does).');
  }
  const app = await electron.launch({
    executablePath: path.join(APP_DIR, 'node_modules/electron/dist/electron'),
    args: [
      '--no-sandbox',
      '--disable-gpu',
      `--user-data-dir=${path.join(workDir, 'udata')}`,
      APP_DIR,
      ...files,
    ],
    env: { ...process.env, LP_NUM_THREADS: process.env.LP_NUM_THREADS ?? '2' },
    timeout: 60000,
  });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await untilAnswered(() => app.evaluate(holdDialogs));
    return { app, page };
  } catch (error) {
    // Nobody else holds this app yet, and left running it would keep the proof from ever ending.
    app.process().kill('SIGKILL');
    throw error;
  }
}

/** Queue the answer to the next native dialog of that kind ('open' | 'save' | 'box'). */
export function answer(app, kind, value) {
  return app.evaluate(
    (_electron, [queue, entry]) => void globalThis.__releaseProof[queue].push(entry),
    [kind, value]
  );
}

/** Every message box the app raised, in order. */
export function asked(app) {
  return app.evaluate(() => globalThis.__releaseProof.asked);
}

/** Close the app; an unsaved-changes question is answered "without saving". */
export async function closeApp(app) {
  await app
    .evaluate(({ dialog }) => {
      dialog.showMessageBox = async (...args) => {
        const prompt = args.find((arg) => Array.isArray(arg?.buttons)) ?? {};
        const without = (prompt.buttons ?? []).findIndex((label) => /without/i.test(label));
        return { response: without >= 0 ? without : 0, checkboxChecked: false };
      };
    })
    .catch(() => undefined);
  const child = app.process();
  await Promise.race([
    app.close().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 12000)),
  ]);
  // Only the process this function's caller launched, by its own handle.
  if (child.exitCode === null) child.kill('SIGKILL');
}
