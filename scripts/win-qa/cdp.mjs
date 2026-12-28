#!/usr/bin/env node
// One action on a running Legion PDF over the Chrome DevTools Protocol, then let go (the app keeps
// running). For QA of the INSTALLED app on the Windows VM (docs/references/updates.md, "Proving an
// update on Windows"): the app is started in the VM's desktop session with
// --remote-debugging-port=<port>, and `ssh -N -L <port>:127.0.0.1:<port> word-vm` brings that
// port to this machine.
//
//   node scripts/win-qa/cdp.mjs <port> ss <file.png>          picture of the app's window
//   node scripts/win-qa/cdp.mjs <port> click-text <label>     button by title, aria-label or text
//   node scripts/win-qa/cdp.mjs <port> click <css>
//   node scripts/win-qa/cdp.mjs <port> mouseclick <x> <y>     a real click at window coordinates
//   node scripts/win-qa/cdp.mjs <port> wait <css>             up to 60 s
//   node scripts/win-qa/cdp.mjs <port> js <expression>        prints the JSON result
//   node scripts/win-qa/cdp.mjs <port> text [css]
//   node scripts/win-qa/cdp.mjs <port> press <key> | type <text>

// The functions handed to page.evaluate run inside the app's window, where `document` exists.
/* global document */
import { chromium } from 'playwright-core';

const ACTIONS = {
  ss: async (page, [file]) => {
    await page.screenshot({ path: file });
    return `screenshot: ${file}`;
  },
  'click-text': (page, words) =>
    page.evaluate((text) => {
      const label = (e) => e.title || e.getAttribute('aria-label') || e.textContent?.trim() || '';
      const all = [...document.querySelectorAll('button, a, [role="button"], [role="menuitem"]')];
      const hit = all.find((e) => label(e) === text) ?? all.find((e) => label(e).includes(text));
      if (!hit) return `NOT_FOUND: ${text}`;
      hit.click();
      return `clicked: ${label(hit)}`;
    }, words.join(' ')),
  click: (page, [css]) =>
    page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return `NOT_FOUND: ${s}`;
      el.click();
      return `clicked: ${s}`;
    }, css),
  mouseclick: async (page, [x, y]) => {
    await page.mouse.click(Number(x), Number(y));
    return `mouseclick ${x},${y}`;
  },
  wait: async (page, [css]) => {
    await page.waitForSelector(css, { timeout: 60_000 });
    return `found: ${css}`;
  },
  js: async (page, words) => JSON.stringify(await page.evaluate(words.join(' '))),
  text: (page, [css]) =>
    page.evaluate(
      (s) => (s ? document.querySelector(s) : document.body)?.innerText ?? '(none)',
      css
    ),
  press: async (page, [key]) => {
    await page.keyboard.press(key);
    return `pressed ${key}`;
  },
  type: async (page, words) => {
    await page.keyboard.type(words.join(' '), { delay: 20 });
    return 'typed';
  },
};

async function main([port, action, ...rest]) {
  const run = ACTIONS[action];
  if (!port || !run) {
    process.stdout.write(`usage: cdp.mjs <port> ${Object.keys(ACTIONS).join('|')} ...\n`);
    return 2;
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 15_000 });
  try {
    const pages = browser.contexts().flatMap((context) => context.pages());
    const page = pages.find((p) => p.url().includes('index.html')) ?? pages[0];
    if (!page) throw new Error('no window to drive');
    process.stdout.write(`${await run(page, rest)}\n`);
    return 0;
  } finally {
    // Disconnects only: the app goes on running.
    await browser.close();
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    process.stdout.write(`ERROR: ${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  }
);
