---
name: run-legion-pdf
description: Build, launch, and drive the Legion PDF Electron app on Linux, headless under xvfb-run. Use when asked to run the app, screenshot it, open a PDF in it, or verify a change works in the real app (not just tests). Drives via a Playwright REPL – no visible window needed.
---

Legion PDF is an Electron app. For agent use, drive it through the REPL at
`.claude/skills/run-legion-pdf/driver.mjs`: run under `xvfb-run` (a private
virtual X display), it launches the built app and takes line commands
(screenshot, click, type, eval) on stdin, one per line, **strictly in order**.
Proven flows: opened encrypted Judicial Council forms, filled fields, saved,
verified bytes (2026-08-22); exact clicks, ordered bursts and the tmux path
re-proven on native Ubuntu 24.04 (2026-12-14).

All paths relative to the repo root.

## Prerequisites

Proven on native Ubuntu 24.04. An agent shell usually has no display
(`DISPLAY` is unset), so the driver always runs under `xvfb-run`
(`/usr/bin/xvfb-run`). The driver refuses to `launch` without a `DISPLAY`
rather than guess one: `:0` is usually a person's own desktop session. `playwright-core` is a
devDependency. If `npx vitest` or `npx tsc` are missing, devDependencies were
pruned – run `npm install --include=dev` (see Gotchas).

## Build

```bash
npm run build   # electron-vite build -> out/  (the driver launches out/)
```

Rebuild after every code change – the driver runs the BUILT app, not dev mode.

## Run (agent path): pipe a script in

```bash
{
  echo "launch /abs/path/to/some.pdf"   # args = files to open (argv path)
  sleep 12                              # let the document render
  echo "click-exact All tools"
  echo "ss after-all-tools"
  echo quit
} | DRIVER_WORK_DIR=<scratch dir> LP_NUM_THREADS=2 timeout 180 \
    xvfb-run -a -s "-screen 0 1600x1000x24" node .claude/skills/run-legion-pdf/driver.mjs
```

- **Commands run strictly one after another.** A line waits until the
  previous command (including `launch`, `ss`, `eval`) has finished, so a burst
  without sleeps runs in order. End of input runs every queued line, then
  closes the app – discarding unsaved changes if it has to, and saying so. A `sleep` between lines is only a minimum gap: use it (or
  `wait <css-sel>`) to let the UI settle, e.g. after `launch` (which itself
  waits for the page plus 2.5 s) or a click that animates.
- `-a` picks a free display number, so parallel runs do not collide.
  `LP_NUM_THREADS=2` caps the software renderer's threads (it otherwise
  starts one per core in every instance).
  `timeout 180` ends a hung run; raise it for long scripts.
- `DRIVER_WORK_DIR` holds `shots/` (screenshots; `SCREENSHOT_DIR` overrides)
  and `udata/` (the app's own profile). Default:
  `<os tmpdir>/legion-pdf-driver`. Use a scratchpad folder.

**Always Read the screenshot** – a blank frame means the launch failed.

## Run (agent path): interactive, in tmux

For look-then-decide work without relaunching each time:

```bash
tmux new-session -d -s lpdf-<unique> -x 220 -y 50
tmux send-keys -t lpdf-<unique> "cd <repo> && DRIVER_WORK_DIR=<scratch dir> LP_NUM_THREADS=2 exec xvfb-run -a -s '-screen 0 1600x1000x24' node .claude/skills/run-legion-pdf/driver.mjs" Enter
timeout 20 bash -c 'until tmux capture-pane -t lpdf-<unique> -p | grep -q "driver ready"; do sleep 0.4; done'
tmux send-keys -t lpdf-<unique> 'launch /path/to/some.pdf' Enter
timeout 45 bash -c 'until tmux capture-pane -t lpdf-<unique> -p | grep -q "launched\."; do sleep 0.5; done'
tmux send-keys -t lpdf-<unique> 'ss first-look' Enter
sleep 2; tmux capture-pane -t lpdf-<unique> -p | tail -5
```

Typed lines show twice in the pane (terminal echo plus readline); harmless.

### Commands

| command | what it does |
|---|---|
| `launch [pdf ...]` | launch the app; extra args open like a double-clicked file. Quote a path with spaces: `launch "/a b/c.pdf"` or `launch '/a b/c.pdf'` (an unquoted line that names one existing file as a whole also works). A path that does not exist is noted and passed on anyway, for testing the app's own "cannot find" message |
| `ss [name]` | screenshot -> `<work dir>/shots/<name>.png` |
| `size <w> <h>` | resize the window, e.g. `size 960 540` for the app's minimum (start xvfb with a screen at least that big) |
| `click <css-sel>` | DOM click (never coordinates) |
| `click-exact <label>` | **preferred.** Clicks the first VISIBLE element whose text, aria-label or title is exactly `<label>` (case-sensitive; whitespace runs count as one space). Buttons, links and `role=button/menuitem/tab/option` win; otherwise the innermost matching element. No exact match: prints `ERROR: nothing matched exactly; nothing was clicked` plus up to 10 near misses, and clicks nothing |
| `click-text <label>` | legacy: exact match on the FIRST of title / aria-label / text, then a SUBSTRING match – `click-text Word` clicked Convert (its title mentions Word). Use `click-exact` |
| `mouseclick x y` | trusted click at viewport coordinates |
| `drag x1 y1 x2 y2` | trusted mouse drag (viewport px) – for pointer-capture surfaces where synthetic events fail |
| `type <text>` / `press <key>` | keyboard into the focused element |
| | **Gotcha (2026-08-22):** `type` can silently TRUNCATE long strings (a ~230-char chat message lost its tail mid-word). For anything long or load-bearing, set the value via `eval` with the native setter instead: `Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, text); el.dispatchEvent(new Event("input", {bubbles: true}))` |
| `menu <accelerator>` | fire the hidden menu's item for that key, e.g. `menu CmdOrCtrl+Shift+D` |
| `wait <css-sel>` | wait for element, 15 s |
| `eval <js>` | evaluate an expression in the page (promises are awaited), print JSON |
| `text [css-sel]` | print innerText |
| `help` | list the commands |
| `quit` | close the app and exit the REPL. When the app asks about unsaved changes, the driver answers Cancel and prints `quit refused: unsaved changes – use quit! to discard` plus the question the app asked; the app and the REPL stay up |
| `quit!` | close the app, answering its unsaved-changes question with "… without saving" (or "… without applying" for redaction marks), and exit the REPL |

Useful eval idioms:

- Focus a form field by AcroForm name, then `type`:
  `eval (() => { const i = [...document.querySelectorAll(".annotationLayer input")].find(e => e.name.endsWith(".Name[0]")); i.focus(); return i.name; })()`
- Count rendered form widgets: `eval document.querySelectorAll(".annotationLayer section").length`

## Run (human path)

```bash
npm run dev   # hot-reload window on the shell's display
```

Run it from a terminal inside a desktop session; an agent shell has no
display, so agents use the driver.

## Gotchas (all hit for real)

- **The unsaved-changes question is a native message box** (`dialog.showMessageBox`
  in the main process); nothing can click it under xvfb, and before 2026-12-14
  `quit` hung there until the outer `timeout`. `quit` and `quit!` now answer it
  from the main process (Cancel, or "without saving"). Any other native box the
  app raises still cannot be clicked: avoid flows that end in one.

- **Restart cycles in tmux: kill the session, never reuse the pane.** After
  `quit`, greps against `capture-pane` match STALE scrollback ("launched."
  from the previous run) and commands land in bash instead of the REPL.
  Fresh `tmux kill-session` + `new-session` per launch cycle.
- **`--ozone-platform=headless` dumps core** (re-checked natively 2026-12-14,
  exit 139). Use `xvfb-run`; `--no-sandbox` is required (the driver passes it
  and `--disable-gpu`).
- **Menu accelerators (Ctrl+S) don't fire from `press`.** Re-checked under
  xvfb 2026-12-14: `press Control+1` left the zoom alone, `menu CmdOrCtrl+1`
  set it to 100%. Click the toolbar buttons with `click-exact`, or fire the
  menu item with `menu CmdOrCtrl+S`. Keys the renderer handles itself
  (Ctrl+F, Home/End, F4, Esc) do work with `press`.
- **Single-instance lock:** the app quits instantly (exit 0, no output) if
  another instance shares its user-data dir. The driver passes
  `--user-data-dir=<work dir>/udata`; give each parallel run its own
  `DRIVER_WORK_DIR`.
- **`NODE_ENV=production` in the environment makes `npm install` silently
  delete devDependencies.** If electron/vitest vanish, check the shell's
  environment, then `npm install --include=dev`.
- **pdf.js layers collapse to zero size** without `--scale-factor` AND
  `--scale-round-x/y` CSS vars – already handled in
  `annotation-layer-draw.ts` / `annotation-layer.css`; symptom is widgets
  stacked as a dot at the page corner.

## Troubleshooting

- **`ERROR: no DISPLAY`:** the driver was started without `xvfb-run`.
- **Launch timeout:** `out/` missing or stale -> `npm run build`.
- **App exits instantly, exit 0:** single-instance lock (see Gotchas) or a
  stale app still holding the work dir's `udata`. Simplest: a fresh
  `DRIVER_WORK_DIR`. To clear it instead, find it with
  `pgrep -af "user-data-dir=<work dir>/udata"`, confirm each PID with
  `ps -o pid,ppid,comm,args -p <pid>`, and stop only those PIDs.
- **Blank screenshot:** window still loading – re-`ss` after 2 s; if still
  blank, `eval document.body.childElementCount` to see if the renderer died.
