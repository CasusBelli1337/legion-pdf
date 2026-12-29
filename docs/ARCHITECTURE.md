# Legion PDF — Architecture & Build Contracts

## Zones (hard boundaries — imports are one-way)

```
shared/   Types + IPC channel names. Imported by ALL zones. No app logic —
          only pure rules BOTH src/ and core/ must agree on (tool schemas,
          watermark placement), which have nowhere else to live.
core/     Pure PDF engine. Functions (bytes: Uint8Array, opts) → OpResult.
          Node-safe. NO Electron, NO DOM, NO React. 100% Vitest-covered.
electron/ Main process. File IO, IPC handlers (thin wrappers around core/),
          OCR worker pool, Anthropic client, safeStorage. No business logic.
src/      Renderer. React 19 + Tailwind. Reaches main ONLY via
          window.librarius (typed bridge from preload). No node imports.
```

Dependency rule: `src → shared ← electron → core → shared`. Nothing else.

## Document model

The renderer owns a `DocumentSession` per open tab:

```ts
interface DocumentSession {
  id: string;              // uuid
  filePath: string | null; // null = unsaved (e.g. fresh combine)
  bytes: Uint8Array;       // CURRENT working copy (post-ops, unsaved)
  pageCount: number;
  dirty: boolean;
}
```

- pdfjs renders from `bytes` (renderer side).
- Mutations: renderer calls `window.librarius.ops.X(docId, opts)` → main
  process runs the `core/` function on its copy of the bytes → returns new
  bytes + OpResult → renderer swaps `bytes`, re-renders, sets `dirty`.
- Main process keeps the byte store (`electron/services/doc-store.ts`) —
  single source of truth; renderer holds a structured-clone copy for pdfjs.
- Save/Save As writes the store's bytes to disk; destructive ops (redaction)
  force Save As.

## OpResult (every core/ function returns this shape)

```ts
interface OpResult<T = undefined> {
  bytes: Uint8Array;       // output PDF — MUST be non-empty
  pagesIn: number;
  pagesOut: number;        // caller asserts expected relation
  detail: T;               // op-specific (e.g. batesApplied: string[])
}
```

Rules: validate ranges against real pageCount BEFORE slicing (throw
`RangeCollapseError` on empty windows); never return silently-empty output.
An op that finds nothing to do returns the input bytes themselves; the doc
store takes the same bytes back as no change (not dirty, no Undo step).

## Size limits (hostile files)

`shared/size-limits.ts` holds the numbers and the sentences that quote them:
256 MB the most one stream may unpack to, 50,000 pages the most a document may
have, 2,000 pages the point from which a whole-document job says so first.

- Every stream the engine unpacks goes through `core/streams/decode-capped.ts`
  (`decodeCapped`; `inflateCapped` for zlib found by scanning raw bytes): pdf-lib's
  exact bytes and errors, Flate done natively, `StreamTooLargeError` past the
  limit. A `catch` that turns a broken stream into "unreadable" calls
  `throwIfTooLarge(error)` first, so the refusal stops the operation instead.
  `core/streams/decode-sites.test.ts` fails on a new `decodePDFRawStream(` or
  `inflateSync(` anywhere else.
- pdf-lib unpacks object and cross-reference streams itself while loading:
  `capParserStreams()` (installed in `electron/main.ts`) puts the same ceiling on
  those, and `countPages` / `loadPdf` throw the refusal pdf-lib swallowed
  (`assertUnpackedWhole`).
- `countPages` (every open, every doc-store change) and `loadPdf` (every file
  combined or inserted) refuse a document past the page limit (`TooManyPagesError`).
- pdf.js has no ceiling of its own, so the doc store surveys every version of a
  document in the same load that counts its pages (`readPageFacts` →
  `core/streams/page-unpack.ts`) and sends the pages too large to draw with the
  bytes (`DocumentSession.pagesTooLargeToDraw`). The renderer remembers them
  against those exact bytes (`src/lib/page-guard.ts`, filled by the store), and
  `loadDocument` – the one door to pdf.js – guards those pages: their size comes
  through, drawing or reading them throws `PageTooLargeError`. The viewer says
  `pageTooLargeMessage()` in the page's place; thumbnails say "Not drawn".
  A picture counts at the size its dictionary gives it or, for JPEG, JPEG 2000
  and JBIG2, the larger size its own header claims (`codec-size.ts`); pictures
  written into drawing instructions (BI … ID … EI) are read from the unpacked
  instructions (`inline-images.ts`) – about 0.15 s per 2,000 pages of dense text.
- Print, Find, the redaction search and OCR go on without such a page and say
  so once (`pagesLeftOutMessage()`: "Page 7 was left out: …"); a redaction whose
  marks sit on one is refused before any page is touched (`cannotRedactMessage()`).
- Every whole-document job (`LONG_JOBS` in `src/features/organize/long-job.ts`,
  `#seam:long-job-gate`: Export, Remove hidden information, OCR, Bates numbering,
  applying redactions, page numbers, the watermark, Flatten) asks
  `clearedForLongJob` before it starts: one sentence with the page count in the
  strip above the page, Go on or Cancel. Centurion's approved stamp tools ask it
  before the approval is sent (`centurion/tool-long-job.ts`); bulk OCR, with no
  page open, counts the files' pages (`ocr:bulkPages`) and asks in its panel.
  `long-job-gate.test.ts` fails a listed job whose start goes without it.
- Remove hidden information decides "can anyone see this?" twice: from the
  drawing instructions (`core/ops/scrub-text-*.ts`) and by drawing the page with
  and without the thing (`core/ops/scrub-render-*.ts`, the render test). Pages
  are drawn by the renderer's pdf.js over the raster bridge
  (`electron/services/hidden-render.ts`); every removal is proved by drawing the
  changed page before and after, and a page whose picture changed is put back.
  What drawing found is kept per page under the document's bytes, so exports
  and Copy read the same answer. Rules, thresholds and limits:
  `docs/references/render-test.md`.

Before a document leaves the computer as itself (`DOCUMENT_EXITS` in
`shared/document-exits.ts`, `#seam:document-exits`: the e-sign upload, Print), the renderer
calls `clearedToCarry` (`src/features/leave`) after the redaction-marks gate. Main surveys the
bytes that will go (`core/exits/carried.ts`, the hidden-information checklist's quick read plus
properties, form answers and signatures), the strip lists what they carry – in the sending
panel, or above the page for Print – and main refuses the exit until the attorney has answered
(`electron/services/leave-gate.ts`). Nothing found, nothing said. The rule and its residual
risk: `docs/references/ipc-security.md`.

Pages copied into another document (Delete, Extract, Split, Insert, Combine)
go through `copyPagesWithForm` / `copyPagesAndForm` (`core/ops/form-carry.ts`):
pdf-lib's copier brings the form boxes but not the `/AcroForm`, so the form
entries for the fields those pages show are copied with the same copier and
folded into the result's form (`form-fold.ts`). A later file's top-level field
whose name is taken becomes `<name>_<n>`, and the receipt says how many.

## IPC contract

All channels + payload types live in `shared/ipc.ts` (single source of
truth; `#seam:ipc-contract` marker on every handler registration site).
The `IpcInvokeContract` request/response map is split into the sibling
`shared/ipc-contract.ts` for the 300-line limit and re-exported from
`shared/ipc.ts`, so `@shared/ipc` stays the one import path; compile-time
drift guards in `shared/ipc.ts` hold the two halves to the same channel set.

The renderer is treated as hostile (a crafted PDF may take it over). Every
handler is registered through `electron/ipc/guard.ts`, which checks the sender,
the arguments (`electron/ipc/schemas/`) and the channel's policy row
(`shared/ipc-policy-table.ts`), and the page can name a file only by a token
main issued (`#seam:path-grants`). The rule and the audit of every channel are
in `docs/references/ipc-security.md`.
Channel groups:

- `file:*`   open dialog, read, save, saveAs, saveTo (no dialog), chooseFolder,
             recent list (recent, recentClear, recentForget), undo/redo/undoState
- `ops:*`    merge, split, reorder, rotate, delete, extract, insertBlank,
             insertFrom, bookmarks get/set, scrubMetadata, flatten
- `stamp:*`  bates, exhibit, slipSheet, watermark, pageNumbers, signature
             list/add/addBytes/remove/place, textBox, whiteout, highlight
- `ocr:*`    detect, run (streams `ocr:progress`), cancel, bulk, bulkCancel
- `redact:*` apply (streams progress), verify
- `ai:*`     hasKey, setKey, clearKey, ask (streams `ai:chunk`), toolDecision
- `esign:*`  createRequest (uploads doc + fields to Legion Sign, returns
             per-signer links), emailRequests (Gmail SMTP), status,
             exportFillable (AcroForm copy for Acrobat users), service/mail
             settings (safeStorage; secrets never reach the renderer)
- `app:*`    print, openPath (https links via `external-link.ts`), version (with the
             installed notices file's path), `app:openFiles` push (OS file opens;
             `intent: 'combine'` when Explorer's Combine verb sent them)
- `convert:*` support (which non-PDF types this machine can open as PDFs).
             The conversion itself rides inside `file:open` / `ops:merge`:
             a .docx or .png path comes back as an unsaved PDF session.
             Streams `convert:progress`.
- `export:*` run (png/jpeg/tiff/txt/docx, see `shared/export-formats.ts`),
             cancel; streams `export:progress`
- `edit:*`   inspect (the paragraph under a click), replaceText (rewrite it
             in place, reflowed, in the document's own font when it can),
             setCopies (the bookmarks and tooltips an edit or a cover left
             holding the old words, changed as the attorney chose)
- `layout:*` main ↔ renderer round-trip like `raster:*`: main asks for a
             page's text/image/rule layout (`shared/layout-model.ts`), which
             only the renderer's pdfjs can read. The Word exporter's input.
- `comments:*` list, add, update, remove, exportSummary — comments as real
             annotations Acrobat shows too: sticky notes (/Text) and notes on
             selected words (/Highlight with /Contents, /Popup, an appearance
             stream, and the words in /LegionQuote, which any scan for a
             secret must read like /Contents). List shows every markup
             comment other readers made, replies included. Ids are
             "objectNumber-generation". Changes go through the doc store
             like stamps (dirty flag, Undo); exportSummary writes a separate
             .docx or .pdf and never touches the document.
- `update:*` getState, check, download, install; pushes `update:state` (the
             self-updater, `electron/services/updater/`; see
             `docs/references/updates.md`)
- `leave:*`  survey, allow – the "before it leaves" gate (what the bytes still carry,
             and the attorney's answer, kept in main for the session)
- `feedback:*` preview, send, status (Send feedback: the outbox and the one
             POST to the feedback endpoint, `electron/services/feedback/`; only
             `send` and the retry of a waiting piece reach the network; see
             `docs/references/feedback.md` and `docs/PRIVACY.md`)

Channels whose lane has not landed yet are declared here in full and
registered by `electron/ipc/not-implemented.ts`, so they reject with
`NotImplemented: <channel>` rather than look wired.

Preload exposes these as `window.librarius.<group>.<method>` with full types
(`shared/bridge.ts` defines the `LibrariusBridge` interface).

Progress streaming: long ops emit `{docId, phase, current, total}` on
`<group>:progress`; UI shows "Page 37/214" (UI golden rule: show movement).

### A large document goes to the window in parts

From 32 MB on (`shared/size-limits.ts`), a session reaches the window with EMPTY
`bytes` and `inParts`, the version those bytes stand for (`#seam:document-parts`).
The window fetches that version 8 MB at a time (`file:readPart`), only when pdf.js
is about to parse it, into the buffer pdf.js takes over. So:

- In the window, use `session.bytes` to identify a version or to load it through
  `loadDocument`; never read its contents or its length (`byteLengthOf` has the size).
- `electron/services/document-parts.ts` and `src/lib/document-parts.ts` are the two
  halves; every session enters the window through `sessionArrived`.
- In the engine, `core/streams/load-in-place.ts` parses a file without copying it.
  Nothing may write into a stream's `contents`; replace the stream.

### One change to a document at a time

Every change reads a document's bytes and writes them back, so two at once lose
one of them and a save in the middle writes half a change. Two rules, each in
one place:

- **Main:** `electron/ipc/turn-table.ts` says which channels HOLD a document and
  which WAIT for the holders; `guard.ts` applies it through
  `electron/services/document-turns.ts`. A new channel that changes a document
  must be listed (its test fails otherwise). `file:read` stays free: a running
  change has its pages drawn through it.
- **Renderer:** a change of several requests (an eight-page highlight) runs in
  `whileChanging` and everything that takes the document away awaits
  `whenSettled` (`src/app/document-work.ts`), which says in the footer what it
  is waiting for. The shared op runners already do the first; `readyToSave`,
  `closeDocument` and `clearedToLeave` do the second.

## Viewer overlay API (what stamps/redaction build against)

`src/components/viewer/` exports the React context `ViewerApi`. The interface
itself lives in `src/components/viewer/viewer-types.ts` (with
`PageOverlayContext`, `PageOverlayRenderer`, and `SearchProgress`); import it,
and everything else the lane exposes, from `src/components/viewer` — never from
a file inside.

```ts
interface ViewerApi {
  docId: string;
  pageCount: number;
  currentPage: number;
  goToPage(page: number): void;
  zoom: number;             // 1 = 100%, clamped to 0.1–8 by the store
  setZoom(zoom: number): void;
  // page geometry: convert client coords ↔ PDF user-space coords.
  // Null whenever that page is not currently mounted.
  clientToPdf(page: number, point: ClientPoint): PdfPoint | null;
  pdfToClient(page: number, point: PdfPoint): ClientPoint | null;
  pageSize(page: number): PageSize | null;  // PDF points; null until read
  // overlay mounting: features render into a per-page overlay layer
  registerOverlay(id: string, render: PageOverlayRenderer): () => void;
  // text geometry for search/search-redact; quads are in PDF points
  findText(query: string, onProgress?: SearchProgress): Promise<TextMatch[]>;
}
```

`useViewerApi()` returns `ViewerApi | null` — null whenever no document is open,
so every consumer handles the empty case.

Tool panels register in `src/app/tool-registry.ts`:

```ts
interface ToolPanel {
  id: string;            // 'bates' | 'redact' | ...
  title: string;         // "Bates Stamping"
  icon: LucideIcon;
  panel: React.ComponentType; // rendered in the LEFT tool dock (never overlays doc)
}
```

Config over code: new tool = new entry here, zero shell changes.

## Directory ownership (agent build lanes — do not cross)

| Lane | Owner agent | Paths |
| ---- | ----------- | ----- |
| Foundation | orchestrator | configs, shared/, electron/main.ts, preload, doc-store, src/app/* |
| A Viewer | viewer agent | src/components/viewer/**, src/components/thumbnails/**, src/features/find/** |
| B Core ops | ops agent | core/ops/**, electron/ipc/ops.ts |
| C Stamps | stamps agent | core/stamps/**, src/features/stamps/**, src/features/signature/**, electron/ipc/stamp.ts |
| D OCR | ocr agent | core/ocr/**, electron/services/ocr/**, src/features/ocr/**, electron/ipc/ocr.ts |
| E Redaction | redact agent | core/redact/**, src/features/redact/**, electron/ipc/redact.ts |
| F Centurion | ai agent | electron/services/anthropic.ts, electron/services/keystore.ts, src/features/centurion/**, electron/ipc/ai.ts |
| G E-Sign | esign agent | core/esign/**, src/features/esign/**, electron/services/esign-*.ts, electron/ipc/esign*.ts |
| H Print | print agent | src/components/viewer/print*, electron/ipc/app.ts (print handler only) |
| I Page rail | rail agent | src/components/thumbnails/**, src/features/organize/selection*.ts (shared arithmetic only) |
| J Convert | convert agent | electron/services/convert/**, electron/ipc/convert.ts, electron/services/pdf-intake.ts, electron/services/native-dialogs.ts (filters), electron/services/doc-store.ts (openFile), electron/ipc/ops.ts (merge sources) |
| K Explorer combine | combine agent | build/installer.nsh, electron-builder.yml, electron/services/open-files.ts, electron/main.ts (argv only), src/features/combine/** |
| L Export | export agent | electron/services/export/**, electron/ipc/export.ts, core/image/** (TIFF encoder), src/features/export/** |
| M Word export | word agent | core/export/**, src/lib/layout/**, electron/services/layout-bridge.ts, electron/services/export/docx-exporter.ts |
| N Text edit | text-edit agent | core/edit/**, electron/ipc/edit.ts, src/features/text/**, src/features/stamps/text-section.tsx |
| P Pleading + Word corpus | orchestrator (Fable) | core/export/** (except T and S rows), src/lib/layout/**, qa/word-export/**, qa/fixtures/word-export/** |
| T Tables | tables agent | core/export/tables.ts, core/export/table-grid.ts, core/export/docx-table.ts |
| S Scans + export panel | scan agent | core/export/images.ts, core/export/docx-image.ts, core/export/scan-appendix.ts, electron/services/export/**, electron/ipc/export.ts, electron/services/ocr/ocr-service.ts (confidence only), src/features/export/** |

Shared files (`shared/ipc.ts`, `tool-registry.ts`, `package.json`) are
owned by the orchestrator; agents REQUEST additions in their final report
instead of editing them (pre-declared stubs exist for each lane).

## Shell layout and theming

```
TabBar                            (full width, only when a document is open)
MainToolbar                       (full width: file | All tools, Edit, Convert, E-signatures | undo | find box)
ToolsPane | QuickTools | ViewerSlot | side panel | RailStrip
 (shut by |  floating  |  document  | Pages /    | panel icons
  default)|  icon bar  |            | Bookmarks /| page + zoom
          |            |            | Comments   | at the foot
StatusFooter                      (fields | notice + Undo link | error | Legion credit)
```

Acrobat's "new experience" arrangement, because that is what an attorney coming
from Acrobat already knows. `ToolsPane` (`src/app/shell/tools-pane.tsx`) is shut
until "All tools" is pressed; it lists every job by full name from
`src/app/tool-catalog.ts` (`#seam:tool-catalog`) and, once one is picked, shows
that tool's panel from `tool-registry.ts` with a way back. `QuickTools`
(`quick-tools-config.ts`, `#seam:quick-tools`) is the everyday set in its own
gutter, so it never covers the page. On the right, `RailStrip` never goes away;
the panel beside it is open or shut (`layout-store.ts`, remembered in
localStorage, shut by default). Page and zoom controls belong to the viewer but
are portalled into the strip's foot (`components/viewer/view-nav-slot.ts`).
What each list entry does lives in `src/app/tool-actions.ts`.

There is exactly ONE chrome row above the document, `MainToolbar`
(`src/app/shell/toolbar/main-toolbar.tsx`), identical with or without a
document so the bar does not
move when the first PDF arrives. The native menu bar is hidden
(`autoHideMenuBar` + `setMenuBarVisibility(false)`) but the MENU is still
installed: it is what registers every accelerator, and `electron/menu-template.ts`
is a pure function so `menu-template.test.ts` can prove each one still exists.
Keys that must give way to a text box (Home/End, F4, Esc, Ctrl+F) are handled in
the renderer instead. A tool's shortcut is written once, as `shortcut` +
`menuAction` on its catalog entry; the All tools rows, the find box and every
tooltip read it from there, and `tool-catalog.test.ts` proves each one is the key
the menu registers. The View menu's zoom, fit and go-to-page keys reach the
viewer through `components/viewer/view-commands.ts`.

The toolbar's find box (`src/features/find/find-box.tsx`) finds text AND tools:
typing lists matching catalog entries (with their shortcuts) and the hit count in
the document; Enter with no tool highlighted is the text search, whose hits show
in the strip under the toolbar (`find-bar.tsx`, `isFindOpen`). Both halves share
`find-store.ts`.

With no document open, the centre is the home screen (`src/app/shell/home-screen.tsx`,
rendered by `viewer-slot.tsx`, which stays the drop target around it): the three ways in,
the common jobs (`home-jobs.ts`, config over code – a job asks for a file first if none is
open, then opens its tool), and the recent files (`recent-files.tsx`). The recent list is
kept by the main process (`electron/services/recent-files.ts`); a row can be removed by hand
or the whole list cleared, and a file that has gone missing is forgotten (`file:recentForget`)
so it does not come back on the next launch.

The quick-tools bar's "…" button opens its customise panel (`quick-tools-customize.tsx`)
in the left pane, the place every other panel opens (`isQuickCustomizing` in
`layout-store.ts`; a tool opened from anywhere replaces it, as one tool replaces another).
One place means the attorney's eye never hunts for a panel, the page is never squeezed by
two panels at once, and the bar it edits sits right beside the list, so each tick shows up
on the bar at once. In it: tick tools from the whole of All tools, reorder them (drag, or
arrow buttons from the keyboard), hide the bar, or reset it. The choice is remembered
(`quick-tools-layout.ts`, a persisted setting that drops ids it does not know). Exactly one
bar button reads as on: Select only while nothing is armed and no tool panel is open.
Double-clicking a tool that stays armed on the page (Highlight, Comment, Add text, Edit text,
or a signature in the signature panel) keeps it on after each use: `tool-lock.ts` holds the
one lock, the tool's "one use done" step asks `isToolLocked` before putting itself away, and
the lock lets go by itself when its tool stops being the armed one (Esc, Select, another
tool). The armed tool is named in the footer (`armed-tool.ts`, `armed-tool-hint.tsx`).

First-use hints replace a tour (`first-hints.ts`, config over code, keyed by tool id): the
first time a tool is turned on, one sentence about it appears in a strip just above the
footer (`first-hint.tsx`), never over the page; seen hints are remembered, and "Show hints
again" at the foot of All tools forgets them.

Some left-pane panels are not jobs on a document and open from elsewhere: Document
Properties (Ctrl+D, `src/features/properties`, read-only facts re-read from the tab's bytes
after every edit), Send feedback (F8 and the foot of All tools, `src/features/feedback`; the
panel shows the literal message, and only `feedback:send` – or the retry of a waiting piece –
reaches the network), About and Privacy (`src/features/about`: the version, the source-code
link the AGPL asks for, the installed `THIRD-PARTY-NOTICES.txt`, and `docs/PRIVACY.md` itself,
bundled at build time). Like every tool panel they push the document aside.

Every tool panel and side panel is laid out with one kit, `src/components/panel`
(`#seam:panel-kit`): the type scale (`TYPE` – 12px help and labels as `text-xs`, 13px
body, rows, buttons and inputs as `text-ui`, a token in `tokens.css`, 14px pane title),
one control height, `Button` (primary, secondary, danger – at most one primary per
panel), `CheckRow`, `Notice` (note, warning, error, success), `PanelState` (no document,
a scan with no text) and `Working` (phase, "Page 12 / 65", a bar). A panel renders
`<PanelBody actions={<PanelActions …>}>`: the action bar is pinned to the foot of the
pane (the pane's header stays and its body scrolls), so a panel's main button is on
screen at the 960x540 minimum, in the same place in every tool; its first button is
the primary one and fills the row. `panel-drift.test.ts` fails a panel file that sets a
font size of its own. Rows of buttons or choices use `FIT_ROW` / `FIT_ITEM`: two (or
three) share a row while every label fits its share, and a longer label takes the whole
row – a label never breaks onto a second line and every row is one height. Where a mark
goes on the page (Exhibit, slip sheet, Bates, page numbers) is one `PositionPicker`: a
little page, three by three, with each place on offer in its true spot. With no document
a panel shows `NoDocumentState` (`app/shell/no-document-state.tsx`, with an Open button);
a tool that works on words shows `ScanNotice` (`app/shell/scan-notice.tsx`) when pages
have no text behind them. On a document that is ALL scan, Redact's search gives way to
that notice with its two ways round (draw a box, recognize the text), and Edit text opens
the Add or cover text panel with the notice instead of arming.

The tools pane is 280–520px wide (`DOCK_SIZE`), dragged or set from the keyboard on its
handle and remembered; until the attorney sets it, it follows the window (420px from a
2,200px-wide window, 320px below). The Stamps panel's five tabs stay on one row: by name
when they fit, else the tab on screen by name and the others by their All tools icon
(`stamps-tabs-fit.ts` measures the names).

One name per tool: the catalog entry's `title` is the name on every surface – All
tools, the find box, the pane header (`tool-registry.ts` takes it from the catalog;
the Stamps panel names the tab on screen), tooltips, the quick-tools bar, the home
screen's jobs, the hidden menu and receipts. A place too narrow for it uses the
entry's `short` name, which may only leave words out ("Exhibit" for "Exhibit stamps",
"Convert" for "Export or convert"). `tool-names.test.ts` holds the rule and that no two
tools, or a tool and a side panel, share an icon; `shared/ui-wording.test.ts` catches
old names in strings.

Tooltips: a control carries `data-tip` (`tipProps` / `shortcutProps` in
`app/shortcuts.ts`), and the one `TooltipLayer` (`components/tooltip-layer.tsx`) shows
it after a short hover and at once on keyboard focus, beside the control and kept
inside the window (`tooltip-place.ts`). It never covers another control near its own or
the one with focus (a banner's Close button beside a strip icon): it tries the other
sides, then slides along a side, before it would. Text boxes keep a plain `title`, because a tip
would sit over what is being typed. Motion is one 150ms entrance (`.panel-enter`,
`.tooltip-enter` in `index.css`), off under reduced motion. The viewer keeps the line
being read in place when a banner or the find strip opens above the page
(`components/viewer/use-anchored-scroll.ts`).

A file that cannot be opened, read or saved is told in one sentence from one table,
`shared/plain-errors.ts` (missing, a folder, open in another program, no permission, a path
over 260 characters, a network drive gone, disk full, over 2 GB, empty, not really a PDF,
locked, damaged). The main process applies it at its file doors – `pdf-intake.ts`, `file:open`
(`plain-open.ts`), the atomic write – while Node's code and the path are in hand; the
renderer's `describeError` runs the same table over raw text as the net under every other
path. The technical message goes to the log only.

The footer's notice or error line is a button when the text is cut off: its tooltip holds
the whole message and a click opens it in a strip above the footer
(`footer-message.tsx`), which pushes the page up rather than covering it.

After a change that added a step to the document's history, the footer's notice
carries an "Undo" link for about eight seconds (`src/features/undo`). Each history
step has a mark (`UndoState.undoMark`, from `electron/services/doc-history.ts`);
the two op runners read it before and after the work (`trackChange`), so the link
only appears when a step was really added, disappears when the document changes
again, and takes back exactly that step (`undoChange` in `src/app/undo-actions.ts`).
A receipt retires itself after ten seconds (`footer-timing.ts`): the clock stops while
the pointer or keyboard is on it or it is open in full, and it waits for its Undo link.
An error stays until it is dismissed with the × beside it. The maker's credit hides
while a message (or a busy line) shows and waits 1.5 s before it comes back, so it
never flashes between one receipt and the next.

Theming is one attribute. `src/index.html` sets `<html data-theme>` from
localStorage before React loads (no flash); `src/app/theme.ts` owns the key, the
default (LIGHT), and the toggle. `src/styles/tokens.css` declares every colour
in Tailwind's `@theme` with the LIGHT values and re-points the same variables
under `:root[data-theme='dark']` — unlayered, so it outranks Tailwind's
`@layer theme`. Components never name a colour, only a token:

| Token family | Use |
| ------------ | --- |
| `armory-base/surface/elevated/interactive` | surfaces, in rising elevation |
| `armory-canvas` | behind the document only |
| `armory-border`, `armory-border-strong`, `armory-focus` | lines and focus |
| `armory-splitter` | the draggable line between a side pane and the page |
| `control-fill`, `control-border`, `slider-accent` | checkboxes, radio buttons (drawn in `index.css`) and sliders |
| `text-primary/secondary/muted/inverse` | text on a surface |
| `text-on-brand` | text on a brand fill — the ONLY colour allowed there |
| `brand-50…900` | interactive: 300–500 accent, 600–700 solid fills |
| `status-*`, `success/warning/danger/info` | meaning, identical in both themes |

A control that cannot be used yet dims by one variable, `--opacity-disabled`
(`disabled:opacity-(--opacity-disabled)`); `src/styles/tokens-contrast.test.ts` holds
the contrast of every one of these in both themes.

`bg-white` survives in exactly three places and all three are correct in both
themes: the PDF page, signature tiles, and whiteout previews — paper is paper.

## Window security

The window runs with `contextIsolation`, `sandbox` and no `nodeIntegration`; the
renderer reaches main only through the preload bridge. `electron/services/navigation-guard.ts`,
installed on every web contents (`web-contents-created` in `electron/main.ts`), refuses every
navigation away from the app page and every new window; an http(s) link the attorney clicks
(in a PDF, the credit) goes to the browser through `external-link.ts`, never `file:`,
`javascript:` or a protocol handler, and a hidden conversion window's links go nowhere. Every
permission prompt is refused but clipboard writes. The renderer's CSP is in `src/index.html`;
`electron/production-csp.ts` tightens it for the shipped build (the theme boot script by hash
instead of `'unsafe-inline'`, no localhost in `connect-src`). `style-src` keeps
`'unsafe-inline'`: React's `style` attributes need it.

## Marks and the version they were made on (`#seam:page-moves`)

A page number means something only in one version of a document. Three parts keep
a redaction mark on its page:

- **The window** reads page numbers with a `PagesRead` (`src/features/page-moves/pages-now.ts`):
  `pagesLoaded` for a search of the open PDF, `pageShown` for a page on screen, which is null from
  a change until that page's picture and text layer are drawn again (or the text has failed), and
  `whyNotMarked` for a selection, which no page it touches may hold back. The marks store takes nothing
  read from another version, and writes version and page into the mark (`made`).
- **The store in main** keeps a ledger of every change (`electron/services/page-ledger.ts`): where
  pages went and which were rewritten. An operation names the pages it touched, or areas of
  them (the boxes of the form fields it answered), when it calls `setBytes`; one that does not say
  is taken to have rewritten them all.
- **`redact:apply`** follows each mark's page through that ledger itself and refuses a mark whose
  page is not where the mark is, or has changed since. It takes the version written in the mark on
  trust: only the window's own guard keeps a mark off a page that has not been redrawn.

`qa/redraw-proof.mjs` proves the screen half in the built app: `npm run build && xvfb-run -a node
qa/redraw-proof.mjs`.

Every way a document's bytes leave it asks about its marks first, refuses, or leaves the marked
text out: `src/features/redact/marks-ask-first.test.ts` (`#seam:marks-ask-first`) lists them and fails
on a call it does not know. A page that is squeezed on screen maps points through the box it stands
in (`shownTransform`); `qa/mixed-width-proof.mjs` proves that in the built app.

## Pages that share content

pdf-lib adds to a page's list of instructions in place, and a page can share its list or its streams
with others. Call `privatizePageContents(page)` before drawing; `applyStreamEdits` gives a page its
own copy of a shared stream. `core/shared-contents.test.ts` runs every operation on such files.

## Visible page (`#seam:visible-frame`)

`core/page-frame.ts` owns the page a reader sees: the intersection of the sorted,
inherited boxes in PDF user space, the displayed rotation and the page's own
UserUnit. Use `shownFrame(page)` to place anything on a page; like the viewer it
takes the whole sheet when the crop box is empty or off it, and it never refuses.
Use `visibleSize(page)` for a new sheet in physical points. `visibleFrame(page)`
is for redaction alone: empty, disjoint and non-finite boxes stop it.
The drift guard in `core/page-frame.test.ts` lists the raw dictionary exceptions.

A marked page must also have unambiguous keys: a frame key pdf-lib does not
recognize (`/Cr#6fpBox`), an explicit null or a nonnumeric turn stops the
redaction. On a page nobody marked only the misspelled key does, because a copy
would lose it. New sheets pin their own full crop and zero turn. Imported pages
keep their original effective frame.

Redaction holds the source document's turn through verification and adoption.
The renderer reads the held version and sends the actual page reference, view,
turn, unit and fractional viewport beside the picture (`RasterResponse.frame`).
The bridge refuses a redaction's picture that comes without them. Core checks every photograph before
burning. Pixel positions use the requested resolution and unit, even when the
canvas has a spare row.

After rebuilding and again after re-OCR, every saved frame must still match.
The independent corner projection must find opaque black across each entire
mark in the saved image and one pixel inside it on a fresh drawing. Thin marks
without an interior still require the complete image check. Drawing copies
live outside the list of open documents, cannot be saved, and are released in
both processes when drawing ends.

## Rasterization note (OCR + redaction both need page→PNG)

pdfjs render-to-canvas happens in the RENDERER (it needs canvas). The
renderer exposes a rasterize helper (`src/lib/rasterize.ts`, foundation-
owned): given docId + page + DPI, returns PNG bytes via OffscreenCanvas.
Main-process flows that need rasters (OCR, redaction apply) request them
from the renderer over IPC (`raster:request` → `raster:response`). This
keeps one rendering engine (pdfjs) for screen and pipeline both.

How many pages OCR reads at once is decided from the machine's cores, free
memory and current load: see `docs/references/hardware.md`.

## Testing

- `core/` — Vitest, node env, fixture PDFs generated in-test with pdf-lib
  (no binary fixtures in git). Every op: happy path + count verification +
  collapsed-window error case.
- `electron/services/` — Vitest where node-testable (keystore mocked).
- UI — smoke-level component tests only; real verification is the Windows
  live-QA pass (CDP-driven against the packaged app).
