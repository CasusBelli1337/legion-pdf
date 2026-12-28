// REPL driver for Legion PDF. Run it under `xvfb-run` (a private virtual X
// display) and pipe commands in, one per line; they run strictly in order and
// screenshots and evals come back on stdout.
// Build first: `npm run build` (the driver launches the built app in out/).
import { _electron as electron } from 'playwright-core';
import * as readline from 'node:readline';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const APP_DIR = path.resolve(import.meta.dirname, '../../..');
const WORK_DIR = process.env.DRIVER_WORK_DIR || path.join(os.tmpdir(), 'legion-pdf-driver');
const SHOT_DIR = process.env.SCREENSHOT_DIR || path.join(WORK_DIR, 'shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

let app = null;
let page = null;

const CLICKABLE = 'button, a, [role="button"], [role="menuitem"], [role="tab"], [role="option"]';

// Runs inside the page (Playwright serialises it), so it must stay
// self-contained. Clickable elements win; failing those, the innermost match,
// because a wrapper shares its child's text but clicking it misses the child.
function clickExactInPage({ label, clickable }) {
  const norm = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const labelsOf = (e) =>
    [e.textContent, e.getAttribute('aria-label'), e.getAttribute('title')].map(norm);
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const isHit = (e) => labelsOf(e).includes(label) && visible(e);
  const preferred = [...document.querySelectorAll(clickable)].filter(isHit);
  const hits = preferred.length
    ? preferred
    : [...document.body.querySelectorAll('*')]
        .filter(isHit)
        .filter((e) => ![...e.children].some(isHit));
  if (hits.length) {
    hits[0].click();
    return { ok: true, tag: hits[0].tagName.toLowerCase(), label, count: hits.length };
  }
  const want = label.toLowerCase();
  const isNear = (l) => {
    const low = l.toLowerCase();
    return l && l.length <= 80 && (low.includes(want) || want.includes(low));
  };
  const near = new Set();
  for (const e of document.querySelectorAll(`${clickable}, [title], [aria-label]`)) {
    if (near.size >= 10) break;
    if (visible(e))
      labelsOf(e)
        .filter(isNear)
        .forEach((l) => near.add(l));
  }
  return { ok: false, near: [...near].slice(0, 10) };
}

/**
 * `launch` arguments, split the way a shell would: "a b.pdf" and 'a b.pdf' are
 * one path each. An unquoted line that names an existing file as a whole is
 * that one file, so a path pasted with its spaces still opens.
 */
function splitPaths(rest) {
  const text = (rest ?? '').trim();
  if (text === '') return [];
  if (!/["']/.test(text) && fs.existsSync(text)) return [text];
  return [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

/**
 * The app's quit guard asks with a NATIVE message box that nothing can click
 * under xvfb, so a plain close waits forever. This answers that box instead:
 * 'cancel' keeps the work and the app open, 'discard' presses the "… without
 * saving" (or "… without applying") button. Every question asked is recorded.
 */
function answerQuitPrompts(answer) {
  return app.evaluate(({ dialog }, wanted) => {
    globalThis.__driverRealMessageBox ??= dialog.showMessageBox;
    globalThis.__driverAsked = [];
    dialog.showMessageBox = async (...args) => {
      const prompt = args.find((arg) => Array.isArray(arg?.buttons)) ?? {};
      const buttons = prompt.buttons ?? [];
      globalThis.__driverAsked.push(`${prompt.message ?? ''} [${buttons.join(' | ')}]`);
      const without = buttons.findIndex((label) => /without/i.test(label));
      const response = wanted === 'discard' ? (without >= 0 ? without : 1) : (prompt.cancelId ?? 2);
      return { response, checkboxChecked: false };
    };
  }, answer);
}

function restoreQuitPrompts() {
  return app.evaluate(({ dialog }) => {
    if (globalThis.__driverRealMessageBox)
      dialog.showMessageBox = globalThis.__driverRealMessageBox;
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks the app to quit; resolves whether it closed and the questions its guard asked. */
async function requestQuit(answer, waitMs) {
  const closed = new Promise((resolve) => app.once('close', () => resolve('closed')));
  await answerQuitPrompts(answer);
  await app.evaluate(({ app: electronApp }) => electronApp.quit()).catch(() => {});
  let asked = [];
  for (let waited = 0; waited < waitMs; waited += 200) {
    const done = await Promise.race([closed, sleep(200).then(() => null)]);
    if (done) return { closed: true, asked };
    asked = await app.evaluate(() => globalThis.__driverAsked).catch(() => asked);
    // Cancel was answered, so the app stays open: report the question now.
    if (answer === 'cancel' && asked.length > 0) return { closed: false, asked };
  }
  return { closed: false, asked };
}

function forget() {
  app = null;
  page = null;
}

/** quit (keep work: refuse when the guard asks) or quit! (discard and exit). */
async function quitWith(answer) {
  if (!app) return 'closed';
  const outcome = await requestQuit(answer, answer === 'discard' ? 20000 : 10000);
  if (outcome.closed) {
    forget();
    // The guard may answer and the app exit between two looks, so quit! cannot always say.
    console.log(
      answer === 'discard' ? 'app closed (unsaved changes, if any, discarded)' : 'app closed'
    );
    return 'closed';
  }
  if (answer === 'cancel' && outcome.asked.length > 0) {
    await restoreQuitPrompts().catch(() => {});
    console.log('quit refused: unsaved changes – use quit! to discard');
    outcome.asked.forEach((question) => console.log(`  the app asked: ${question}`));
    return 'refused';
  }
  // Nothing asked and still running: end the process this driver started, by its own handle.
  console.log('quit: the app did not close in time – ending the process the driver launched');
  app.process().kill();
  forget();
  return 'closed';
}

const COMMANDS = {
  // launch [pdfPath...] – extra args are files to open, like a double-click.
  // Quote a path with spaces: launch "/a b/c.pdf" or launch '/a b/c.pdf'.
  async launch(rest) {
    if (app) return console.log('already launched');
    // No fallback display: `:0` is usually a person's own desktop session.
    if (!process.env.DISPLAY) {
      return console.log('ERROR: no DISPLAY – run the driver under xvfb-run (see SKILL.md)');
    }
    const files = splitPaths(rest);
    for (const file of files) {
      if (!fs.existsSync(file)) console.log(`note: no file at ${file} – opening it anyway`);
    }
    app = await electron.launch({
      executablePath: path.join(APP_DIR, 'node_modules/electron/dist/electron'),
      args: [
        '--no-sandbox',
        '--disable-gpu',
        // Own profile dir: keeps the single-instance lock and recent-files
        // list away from any real instance of the app.
        `--user-data-dir=${path.join(WORK_DIR, 'udata')}`,
        APP_DIR,
        ...files,
      ],
      timeout: 30000,
    });
    page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await new Promise((r) => setTimeout(r, 2500));
    console.log(
      'launched.',
      app
        .windows()
        .map((w) => w.url())
        .join(' ')
    );
  },

  async ss(name) {
    if (!page) return console.log('ERROR: launch first');
    const f = path.join(SHOT_DIR, (name || `ss-${Date.now()}`) + '.png');
    await page.screenshot({ path: f });
    console.log('screenshot:', f);
  },

  // drag x1 y1 x2 y2 – TRUSTED mouse drag via Playwright (viewport px).
  // Synthetic PointerEvents from eval fail on pointer-capture surfaces
  // (added 2026-08-25 for the text-box draw surface).
  async drag(rest) {
    if (!page) return console.log('ERROR: launch first');
    const [x1, y1, x2, y2] = (rest || '').split(/\s+/).map(Number);
    if ([x1, y1, x2, y2].some((n) => !Number.isFinite(n))) {
      return console.log('usage: drag x1 y1 x2 y2');
    }
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move(x2, y2, { steps: 8 });
    await page.mouse.up();
    console.log(`drag ${x1},${y1} -> ${x2},${y2} done`);
  },

  // size w h – resize the window (outer size, as the app's 960x540 minimum is
  // stated); the xvfb screen must be at least that big.
  async size(rest) {
    if (!app) return console.log('ERROR: launch first');
    const [width, height] = (rest || '').split(/\s+/).map(Number);
    if (![width, height].every(Number.isFinite)) return console.log('usage: size w h');
    const got = await app.evaluate(
      ({ BrowserWindow }, [w, h]) => {
        const win = BrowserWindow.getAllWindows()[0];
        win.setSize(w, h);
        return [...win.getSize(), ...win.getContentSize()];
      },
      [width, height]
    );
    await sleep(500);
    console.log(`size: window ${got[0]}x${got[1]}, page ${got[2]}x${got[3]}`);
  },

  // mouseclick x y – trusted single click at viewport coordinates.
  async mouseclick(rest) {
    if (!page) return console.log('ERROR: launch first');
    const [x, y] = (rest || '').split(/\s+/).map(Number);
    if ([x, y].some((n) => !Number.isFinite(n))) return console.log('usage: mouseclick x y');
    await page.mouse.click(x, y);
    console.log(`mouseclick ${x},${y} done`);
  },

  // DOM click, not coordinates – reliable regardless of window stacking.
  async click(sel) {
    if (!page) return console.log('ERROR: launch first');
    const r = await page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return 'NOT_FOUND';
      el.click();
      return 'OK';
    }, sel);
    console.log('click', sel, '->', r);
  },

  // Toolbar/dock buttons carry `title` attributes ("Save (Ctrl+S)", "Fill
  // Forms", "Next page"...). Matches title, aria-label, or text content, and
  // falls back to a SUBSTRING match, so it can hit the wrong button ("Word"
  // clicked Convert, whose title mentions Word). Kept for old scripts; new
  // ones use click-exact.
  async 'click-text'(text) {
    if (!page) return console.log('ERROR: launch first');
    const r = await page.evaluate((t) => {
      const els = [...document.querySelectorAll('button, a, [role="button"]')];
      const labelOf = (e) => e.title || e.getAttribute('aria-label') || e.textContent?.trim() || '';
      const el = els.find((e) => labelOf(e) === t) ?? els.find((e) => labelOf(e).includes(t));
      if (!el) return 'NOT_FOUND';
      el.click();
      return 'OK: ' + labelOf(el);
    }, text);
    console.log('click-text', JSON.stringify(text), '->', r);
  },

  // click-exact <label> – clicks the first VISIBLE element whose text, aria-label
  // or title is exactly <label> (case-sensitive, whitespace collapsed). A near
  // miss is listed, never clicked.
  async 'click-exact'(label) {
    if (!page) return console.log('ERROR: launch first');
    if (!label) return console.log('usage: click-exact <label>');
    const r = await page.evaluate(clickExactInPage, { label, clickable: CLICKABLE });
    const head = `click-exact ${JSON.stringify(label)} ->`;
    if (r.ok) {
      const of = r.count > 1 ? ` (first of ${r.count} matches)` : '';
      return console.log(head, `OK: <${r.tag}> ${JSON.stringify(r.label)}${of}`);
    }
    console.log(head, 'ERROR: nothing matched exactly; nothing was clicked');
    console.log(
      r.near.length
        ? `  near misses: ${r.near.map((n) => JSON.stringify(n)).join(', ')}`
        : '  near misses: none'
    );
  },

  async type(text) {
    if (page) await page.keyboard.type(text, { delay: 20 });
    console.log('typed');
  },
  async press(key) {
    if (page) await page.keyboard.press(key);
    console.log('pressed', key);
  },

  // menu <accelerator> – fires the hidden application menu's item for that key
  // (e.g. `menu CmdOrCtrl+Shift+D`) in the main process. `press` cannot reach
  // menu accelerators here: the window never has OS focus.
  async menu(accel) {
    if (!app) return console.log('ERROR: launch first');
    const r = await app.evaluate(({ Menu, BrowserWindow }, wanted) => {
      const norm = (s) =>
        s
          .split('+')
          .map((p) =>
            /^(cmdorctrl|commandorcontrol|control|ctrl)$/i.test(p) ? 'ctrl' : p.toLowerCase()
          )
          .sort()
          .join('+');
      const walk = (menu) => {
        for (const item of menu?.items ?? []) {
          if (item.accelerator && norm(item.accelerator) === norm(wanted)) return item;
          const found = walk(item.submenu);
          if (found) return found;
        }
        return null;
      };
      const item = walk(Menu.getApplicationMenu());
      if (!item) return 'NOT_FOUND';
      const win = BrowserWindow.getAllWindows()[0];
      item.click(undefined, win, win?.webContents);
      return 'OK: ' + item.label;
    }, accel);
    console.log('menu', accel, '->', r);
  },

  async wait(sel) {
    if (!page) return console.log('ERROR: launch first');
    try {
      await page.waitForSelector(sel, { timeout: 15000 });
      console.log('found:', sel);
    } catch {
      console.log('TIMEOUT:', sel);
    }
  },

  async eval(expr) {
    if (!page) return console.log('ERROR: launch first');
    try {
      console.log(JSON.stringify(await page.evaluate(expr)));
    } catch (e) {
      console.log('ERROR:', e.message);
    }
  },

  async text(sel) {
    if (!page) return console.log('ERROR: launch first');
    console.log(
      await page.evaluate(
        (s) => (s ? document.querySelector(s) : document.body)?.innerText ?? '(null)',
        sel || null
      )
    );
  },

  // quit – close the app and the REPL; refused (app left open) when the app
  // asks about unsaved changes. quit! – answer "without saving" and close.
  async quit() {
    return quitWith('cancel');
  },
  async 'quit!'() {
    return quitWith('discard');
  },
  help() {
    console.log('commands:', Object.keys(COMMANDS).join(', '));
  },
};

// Raw fd read keeps Electron from stealing the REPL's stdin.
const stdin = fs.createReadStream(null, { fd: fs.openSync('/dev/stdin', 'r') });
const rl = readline.createInterface({ input: stdin, output: process.stdout, prompt: 'driver> ' });

/** Runs one line; true when it was a quit that closed the app. */
async function runLine(line) {
  // The rest of the line is passed as typed: quotes and runs of spaces intact.
  const [, cmd, rest = ''] = /^(\S+)\s*(.*)$/s.exec(line.trim()) ?? [];
  if (!cmd) return false;
  const fn = COMMANDS[cmd];
  if (!fn) {
    console.log('unknown:', cmd);
    return false;
  }
  try {
    const result = await fn(rest);
    return cmd.startsWith('quit') && result === 'closed';
  } catch (e) {
    console.log('ERROR:', e.message);
    return false;
  }
}

// Input can end while a command still runs; prompting a closed readline throws.
let inputEnded = false;
rl.on('close', () => (inputEnded = true));

console.log('legion-pdf driver ready');
rl.prompt();
// Strictly one command at a time: lines that arrive while a command runs wait
// in readline's buffer, so a burst runs in order, and end of input still runs
// every queued line before the app is closed.
for await (const line of rl) {
  if (await runLine(line)) break;
  if (!inputEnded) rl.prompt();
}
// A script that ends without quitting is over: nobody is left to answer the guard.
if (app && (await quitWith('cancel')) === 'refused') {
  console.log('end of input: discarding the unsaved changes to close the app');
  await quitWith('discard');
}
process.exit(0);
