# IPC security: what the page can ask the main process to do

Legion PDF opens files from opposing counsel. The page that draws them (the
renderer, with pdf.js) is therefore treated as hostile: assume a crafted PDF
has taken it over and can send any message the preload can send. This document
is the rule that holds in that case, and the audit of every channel against it.

Handles: `#seam:ipc-contract` (channels, policy, schemas, handlers),
`#seam:path-grants` (tokens and the ledger), `#seam:dev-overrides` (environment),
`#seam:document-exits` (every way a document leaves, and the gate before it).

## The rule

**The main process owns every path.** A handler may touch a file or folder only
when main obtained that path itself:

- from a native dialog main showed (Open, Save As, choose folder);
- from the command line, a file association or a second launch;
- from its own recent list;
- because it is the file an open document was opened from or saved to;
- because main wrote it at a place the attorney picked;
- from a drop, after the page proved it holds the file's content (below).

The page never sends a path. Main gives each such path an opaque token
(`electron/services/path-grants.ts`) and announces it with the reply that first
shows the path; the preload swaps the path for its token on the way out. A
token is good for one use (`source`, `output` or `open`), and the token for a
file picked in a save dialog works for one successful write.

## Where it is enforced

| Layer | File | What it refuses |
| --- | --- | --- |
| Registration | `electron/ipc/guard.ts` | a channel with no policy row (start-up error) |
| Sender | `electron/ipc/guard.ts` | anything but the top frame of the app's own window |
| Arguments | `electron/ipc/schemas/` | unknown fields, over-long strings, over-size lists, a path where a token belongs |
| Paths | `electron/ipc/guard.ts` + `shared/ipc-policy-table.ts` | a token main did not issue, or issued for another use |
| Read door | `electron/services/pdf-intake.ts`, `doc-store.ts` | reading any file the ledger does not hold as a source |
| Write door | `electron/services/atomic-write.ts` | writing anywhere not chosen; any type the OS runs; any type the app does not produce |
| Open door | `electron/ipc/app.ts`, `electron/services/shell-targets.ts` | opening anything but a document or picture main saved; folders are shown, not opened |

The last three are deliberate repeats. A new handler that takes a string and
hands it to the disk is stopped at the door even if its author forgot the rule.

## Writes

- The extension is forced to the operation's own (`checkedSaveTarget`): a name
  typed as `run.bat` in a Save dialog is saved as `run.bat.pdf`.
- A type the OS runs (`.bat`, `.cmd`, `.hta`, `.lnk`, `.ps1`, `.desktop` and
  the rest of the list in `safe-file-names.ts`) is never written, anywhere.
- Outside the app's own folders only `.pdf .docx .txt .png .jpg .jpeg .tif
  .tiff` are written.
- On Windows a name with a colon (an alternate data stream), a trailing dot or
  space, or a device name (`CON`, `LPT1`, `CONIN$`, `CON .pdf`) is refused.
- A save dialog opens on a bare, cleaned name (`safeSuggestedName`), never on
  a folder the page or a document's name supplied: a suggestion of
  `\\server\share\x.pdf` would make Windows log in to that server just to list
  it. Main may add a folder of its own (beside the document). One dialog is
  not yet cleaned: the fillable copy's (`electron/ipc/esign.ts`) opens on the
  document's own name, which main holds and which carries no folder.
- A NEW name may not carry a hidden character (a direction override such as
  U+202E, a zero-width space, a byte-order mark and the like), and on Windows
  the folder and name together must stay under 260 characters. An existing
  file keeps its own name: Save never refuses a document for how it is called.
- An existing file is replaced only when the attorney picked that very name in
  the dialog, or it is the document's own file.
- There is no "save to this path" channel. `file:saveTo` was removed.
- Writes are atomic and durable: temp file, fsync, rename, fsync of the folder.
  In-flight temp files are journalled in userData and only journalled files are
  cleaned at start-up (`write-journal.ts`, `orphaned-writes.ts`).

## Network paths

Attorneys work from shares, so a `\\server\share` path main was handed (picked
in a dialog, double-clicked, on the recent list) works like any other. What
cannot happen is the page or a document causing a network access: neither can
mint a token, so `file:open('\\\\evil\\share\\x.pdf')` is refused before any
disk or network call. Device paths (`\\.\`, `\\?\` other than a drive) are
refused from every source.

## Dropped files

Electron tells the main process nothing about a drop, so a drop is the one
place a path arrives from the page. It is not taken on trust
(`electron/services/drop-claims.ts`): the preload sends the path together with
the SHA-256 of the file's content, which only a page that was really handed the
file can compute, and main grants the path only when its own hash matches.

The grant is for that content, not for whatever the path holds later
(`PathGrants.grantDropped`). When the file is opened the hash is checked again
on the very bytes that were read, so there is no gap between the check and the
use: other content written to the name, another file renamed onto it, or a
link put in its place is refused ("changed after it was dropped here"). The
tie follows the app's own saves, moves when the file is dropped again, and
ends when the attorney picks the file in a dialog or opens it from the OS. The
recent list does not end it.

Residual risk, accepted: a hostile page can confirm that a PDF it names has
content it already knows, and for a `.pdf` it knows byte for byte it can then
save over that file. It learns nothing it did not have. From the next run the
file is on the recent list like any other the attorney opened.

Limits: PDFs only (what the window takes as a drop); ordinary files only, read
through one open handle so a folder, pipe or device swapped in is seen for
what it is and a pipe cannot hang the app; nothing over 2 GB is hashed; on
Windows no stream, device name or wildcard; every refusal looks the same. A
dropped file on a network share is not touched until the attorney says yes in
a native prompt (once per share, and at most three new questions a minute).

The guessing budget is 120 wrong or refused claims a minute. It is one count
for the whole run, held in the main process: a reload, a new renderer process
or a new window gets what is left of it, never a fresh one. Claims that prove
true are not counted, so a real drop of any size arrives whole.

## Path rules proven in the main process

No channel takes a path from the page, so these cannot be reached from a
taken-over page and are tested where they live. Windows shapes are tested on
Linux by passing the platform to the pure function.

| Rule | Where enforced | Test |
| --- | --- | --- |
| A dropped file is opened only as the content that was dropped | `path-grants.ts` (`grantDropped`, `assertDroppedContent`), `pdf-intake.ts` | `electron/ipc/file-drops.test.ts`, `path-grants.test.ts` |
| The guessing budget belongs to the run; true claims are free | `drop-claims.ts`, `rate-limit.ts`, `electron/ipc/file.ts` | `file-drops.test.ts`, `drop-claims.test.ts` |
| A claim is a PDF by full path: no folder, device, pipe, junction, stream, device name or over-large file | `drop-claims.ts` (`isDroppablePath`, `hashOrdinaryFile`) | `drop-claims.test.ts`, `file-drops.test.ts` |
| A network path is asked about before it is touched; three questions a minute | `drop-claims.ts` | `drop-claims.test.ts` |
| A save dialog opens on a bare, cleaned name | `safe-file-names.ts` (`safeSuggestedName`), `native-dialogs.ts`, `electron/ipc/redact-report.ts` | `safe-file-names-hostile.test.ts`, `native-dialogs.test.ts` |
| A dialog's answer ends in the operation's own type and is inert: one row per trick | `safe-file-names.ts` (`checkedSaveTarget`) | `safe-file-names-hostile.test.ts` |
| Every write passes the name rules, whoever built the name | `safe-file-names.ts` (`assertWritableName`) via `atomic-write.ts` | `safe-file-names-hostile.test.ts`, `safe-file-names.test.ts` |
| Saving over a link replaces the link, never what it points at | `atomic-write.ts` (rename) | `file-drops.test.ts` |
| A launch argument is never a stream or a device name | `open-files.ts` (`isLaunchablePath`) | `open-files-hostile.test.ts` |
| Show in folder: granted for opening, still there, plain name; runs nothing | `electron/ipc/app.ts`, `shell-targets.ts` | `shell-targets.test.ts`, `electron/ipc/app.test.ts` |
| Open: an ordinary file of a document type, never a link; a folder is shown | `electron/ipc/app.ts`, `shell-targets.ts` | `shell-targets.test.ts`, `electron/ipc/app.test.ts` |

Every path that writes a file, and the rule it goes through:

| Write | Name comes from | Goes through |
| --- | --- | --- |
| Save | the document's own file | `atomic-write.ts` |
| Save As, Save a copy, saving a redacted, combined, split or extracted document | save dialog | `checkedSaveTarget`, `atomic-write.ts` |
| Export to Word, text or one TIFF | save dialog | `checkedSaveTarget`, `atomic-write.ts` |
| Export pages as pictures | main, inside a folder from a folder dialog | `atomic-write.ts` |
| Comments summary, redaction report, fillable copy | save dialog | `checkedSaveTarget`, `atomic-write.ts` |
| Bulk OCR | main: "name (searchable).pdf" beside the source or in a chosen folder | `atomic-write.ts` |
| Feedback outbox, install id | fixed names in userData | `atomic-write.ts` |
| Signature library, recent list, settings, key file, write journal, updater notes | fixed names or minted ids in userData | direct write; no name from outside |
| OCR page pictures, converted web pages | the app's own temp folder | direct write; no name from outside |

## E-sign

- A request is uploaded only after a native prompt that names the server,
  every recipient and what the PDF still carries (`electron/services/esign-requests.ts`;
  see "Before a document leaves"). One prompt per
  request; it also covers the first email run when the attorney's own mailbox
  is the courier.
- `esign:emailRequests` takes only the request id. Recipients, links and
  wording come from the receipt main kept. Links must be https on the service's
  own address. Three runs a minute.
- The service address and the mail relay address must be https (http only to
  localhost in a development run). Changing either asks the attorney in a
  native prompt that shows the address. An http address stored by an older
  version is refused, not used.
- Defaults shipped in `electron/services/esign-settings.ts`: the service is
  `https://sign.legionarmory.net` (Legion Sign; nothing goes there without an
  account key the attorney enters). The mail relay and its from-mailbox have
  NO default, so no install sends as, or through, someone else's mailbox;
  settings an install already stored are used as stored.

## Before a document leaves

`shared/document-exits.ts` lists every way an open document leaves the computer (the e-sign
upload, Print, Export, Centurion's page text) and, beside it, every channel that reaches the
network or writes a file without being one (Save and Save a copy are local). A new channel of
either kind fails `document-exits.test.ts` until it is put in one list. There is no drag-out of a
document and no channel that emails one.

For the exits that send the PDF itself or put it on paper, main is the gate
(`electron/services/leave-gate.ts`):

- `leave:survey` reads the document's bytes from the store and answers what they still carry:
  counts, pages, and the author and title. A quick structural read, no page is drawn.
- `leave:allow` records the attorney's "send as it is" for those exact bytes, and "do not ask
  again for this document" for the session. Memory only. It is refused unless that question was
  put for those bytes.
- `esign:createRequest` and `app:print` call `leaveGate.answered` with the bytes about to go and
  refuse when they carry something nobody answered for. The e-sign upload then sends the bytes it
  surveyed, read once, whatever happens to the document while the prompt is up.

Residual risk, accepted: a taken-over page can call `leave:survey` and `leave:allow` itself. So
the native Send prompt, which the page cannot draw over or answer, lists what main found in the
bytes every time there is something to list. Print has no such second line: what prints is the
window, so a taken-over page could print anything it draws; the system print dialog is the
attorney's say-so there.

## Environment and launch

- Every environment override goes through `devOverride()`
  (`electron/services/dev-overrides.ts`) and answers `undefined` in an
  installed build. The Anthropic address is fixed to `https://api.anthropic.com`
  in an installed build.
- Programs are started by full path: PowerShell from the Windows folder, Tesseract
  from the app's own folder. An installed copy never runs one found by name, because
  a bare name is looked for first in the opened document's folder.
- PowerShell (Word conversion) runs one fixed script; paths travel in
  environment variables, never in script text. Tesseract's language must be an
  installed one.
- Command line: after `--` every argument is a file; before it, anything
  starting with `-` is ignored except `--combine`. URLs and device paths are
  never files. The installer's verbs pass `-- "%1"`.
- Switches Chromium or Node would act on before our code runs: an installed
  release build refuses to start with any debugging switch
  (`--remote-debugging-port`, `--remote-debugging-pipe`, `--remote-allow-origins`,
  `--inspect*`, `--log-net-log`) or one that weakens the sandbox or starts other
  programs (`--no-sandbox`, `--disable-web-security`, `--renderer-cmd-prefix`, ...):
  a message box, then exit, before the single-instance lock
  (`refuseUnsafeLaunch`, `electron/services/launch-hardening.ts`). Only a test
  build (`build-win-vm.sh --test-version`, marked inside the app, refused by the
  release script) keeps the debugging and net-log switches for Windows QA. The
  `enableNodeCliInspectArguments: false` fuse switches the Node inspector off in
  every build.
- No custom protocol is registered. Permissions are denied by default on every
  session. No webview, no new windows. Developer tools are off in an installed
  build. External links: https only from the app, http(s) from a clicked link.

## Adding a channel

1. Add it to `shared/ipc.ts` and `shared/ipc-contract.ts`.
2. Add its row to `shared/ipc-policy-table.ts`. Until you do, it does not compile.
3. Add its schema under `electron/ipc/schemas/`. Until you do, it does not compile.
4. Register it with `handle()` or `listen()` from `electron/ipc/guard.ts`, never
   `ipcMain` directly.
5. If it needs a file, take a token: declare the position in the policy row and
   the schema, and let a dialog or an existing grant supply the path.
6. Refresh the table below: `UPDATE_IPC_DOC=1 npx vitest run shared/ipc-policy.test.ts`.

## Every channel

<!-- ipc-policy-table:start (rendered from shared/ipc-policy-table.ts) -->

| Channel | Can read | Can write | Network | Who supplies paths | Checked how | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| `file:openDialog` | file names in the open dialog | nothing | none | main – open dialog; each result becomes a source grant | argument schema; nothing further needed | ok |
| `file:open` | the granted file; for a web page, its companion folder (`<name>_files`) and the files beside it named in `1.includeLocalFiles` | the recent list | none | main – dialog, command line, drop, recent list (`1.includeLocalFiles` holds plain file names with no folder, drive or `..`, never paths); token at `0` (source) | argument schema; token redeemed for source use; reads refused for any path without a grant; an included name loads only a file main itself finds directly beside the page with links followed (`services/convert/page-folder.ts`) | residual: a hard link beside the page or in its companion folder cannot be told from an ordinary file (`convert-to-pdf.md`, Hard links) |
| `file:read` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `file:readPart` | the open document, by id | nothing | none | no path – document id | argument schema; the version must be one the open document still holds; at most 8 MB an answer | ok |
| `file:save` | the open document, by id | the file the document was opened from or last saved to | none | main – the document’s own path | argument schema; .pdf only; atomic write | ok |
| `file:saveAs` | the open document, by id | the document, at the place picked in a save dialog | none | main – save dialog | argument schema; the dialog opens on a bare, cleaned name; extension forced to .pdf; file-name rules; no overwrite unless picked | ok |
| `file:claimDrops` | each claimed file, to compare its SHA-256 | nothing | none | renderer names the path AND proves it holds the content | argument schema; hash must match the file; .pdf only; an ordinary file the app can open, read through one handle; no device path, stream or device name; the grant is for that content and is checked again on the bytes read at open; a network path asks the attorney first (3 questions a minute); 120 wrong claims a minute for the whole run | residual: confirms whether a local .pdf has content the renderer already knows; a .pdf it knows byte for byte becomes a Save target |
| `file:chooseFolder` | nothing | nothing | none | main – folder dialog; the result becomes an output grant | argument schema; nothing further needed | ok |
| `file:recent` | the recent list | nothing | none | main – its own list; each entry becomes a source grant | argument schema; nothing further needed | ok |
| `file:recentClear` | nothing | the recent list (emptied) | none | no path | argument schema; nothing further needed | ok |
| `file:recentForget` | nothing | the recent list (one entry removed) | none | main – recent list; token at `0` (source) | argument schema; the path is only compared with the list, never opened | ok |
| `file:close` | the open document, by id | drops the document from memory | none | no path – document id | argument schema; nothing further needed | ok |
| `file:undo` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `file:redo` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `file:undoState` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `file:signatures` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `file:underway` | whether a change is under way | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `file:settled` | nothing; answers once no change is under way | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:merge` | open documents by id, and each granted file | a new document in memory | none | main – dialog, command line, drop; token at `0.sources[].filePath` (source) | argument schema; every source token redeemed for source use | ok |
| `ops:split` | the open document, by id | new documents in memory | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:reorder` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:rotate` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:delete` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:extract` | the open document, by id | a new document in memory | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:insertBlank` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:insertFrom` | the open document and the granted file | the open document in memory (Undo keeps the old bytes) | none | main – dialog; token at `1.sourceFilePath` (source) | argument schema; token redeemed for source use; PDF only | ok |
| `ops:bookmarksGet` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:unseenText` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:bookmarksSet` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:scrubMetadata` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:inspectHidden` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:cancelHidden` | nothing | nothing | none | no path | argument schema; nothing further needed | ok |
| `ops:flatten` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `ops:fillForm` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:bates` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:exhibit` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:slipSheet` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:watermark` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:pageNumbers` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:signatureList` | the signature library in userData | nothing | none | main – a fixed folder; file names are ids main minted | argument schema; nothing further needed | ok |
| `stamp:signatureAddBytes` | nothing | one PNG and the index in the signature library | none | main – a fixed folder; the name is a new id | argument schema; bytes must be a PNG of sane size | ok |
| `stamp:signatureRemove` | nothing | removes one PNG from the signature library | none | main – a fixed folder; the id must be in the index | argument schema; the file removed is rebuilt from the id, never read from the index | ok |
| `stamp:signaturePlace` | the open document and a library signature | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:textBox` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:whiteout` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `stamp:highlight` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `ocr:detect` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `ocr:run` | the open document, by id | the open document in memory; page pictures in a temp folder, removed after | none | no path – document id | argument schema; language must be installed; Tesseract arguments are numbers and fixed words | ok |
| `ocr:cancel` | nothing | nothing | none | no path | argument schema; nothing further needed | ok |
| `ocr:bulk` | each granted PDF | one searchable .pdf per input, beside it or in the granted folder | none | main – open dialog and folder dialog; token at `0[]` (source), token at `1.outputDir` (output) | argument schema; tokens redeemed; output names built by main; .pdf only | residual: with Overwrite on, replaces an earlier searchable copy of the same name |
| `ocr:bulkPages` | each granted PDF, to count its pages | nothing | none | main – open dialog; token at `0[]` (source) | argument schema; tokens redeemed for source use; only a page count is returned | ok |
| `ocr:bulkCancel` | nothing | nothing | none | no path | argument schema; nothing further needed | ok |
| `redact:apply` | the open document, by id | a new, redacted document in memory | none | no path – document id | argument schema; nothing further needed | ok |
| `redact:verify` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `redact:saveReport` | the open document, by id | the redaction report, at the place picked in a save dialog | none | main – save dialog | argument schema; the dialog opens on a bare, cleaned name; extension forced to .pdf; file-name rules; no overwrite unless picked | ok |
| `ai:settings` | which providers have a stored API key, and the chosen model | nothing | none | no path | argument schema; nothing further needed | ok |
| `ai:setKey` | nothing | one provider's API key | none | no path | argument schema; held by safeStorage; never returned, logged or put in an error | ok |
| `ai:clearKey` | nothing | removes one provider's API key | none | no path | argument schema; nothing further needed | ok |
| `ai:setModel` | nothing | the chosen model | none | no path | argument schema; a model on the built-in list | ok |
| `ai:ask` | the open document and the text the renderer sends | nothing | the chosen model’s provider only: api.anthropic.com or api.openai.com | no path – document id | argument schema; stop reason checked; tools run only after the attorney confirms each one | ok |
| `ai:toolDecision` | nothing | nothing | none | no path | argument schema; matched to a pending request id | ok |
| `ai:cancel` | nothing | nothing | none | no path | argument schema; ends the request in flight; pending cards never run | ok |
| `esign:createRequest` | the open document, by id | nothing | the signing service the attorney connected (https) | no path – document id | argument schema; signers and fields validated; refused until the attorney has answered what the file still carries; the native prompt lists it; the receipt is kept in main | ok |
| `esign:emailRequests` | the receipt main kept for that request | nothing | the mail relay the attorney connected (https) | no path | argument schema; recipients, links and wording come from main’s receipt; links must be https on the service host; the attorney confirms the recipients in a native prompt; 3 sends a minute | ok |
| `esign:status` | nothing | nothing | the signing service (https) | no path | argument schema; nothing further needed | ok |
| `esign:exportFillable` | the open document, by id | a fillable copy, at the place picked in a save dialog | none | main – save dialog | argument schema; the dialog opens on a bare, cleaned name; extension forced to .pdf; file-name rules; no overwrite unless picked | ok |
| `esign:serviceStatus` | the service address (never the key) | nothing | none | no path | argument schema; nothing further needed | ok |
| `esign:setService` | nothing | the service address and key | none | no path | argument schema; https only; the attorney confirms the address in a native prompt; held by safeStorage; never returned, logged or put in an error | ok |
| `esign:clearService` | nothing | removes the service settings | none | no path | argument schema; nothing further needed | ok |
| `esign:mailStatus` | the relay address and mailbox (never the token) | nothing | none | no path | argument schema; nothing further needed | ok |
| `esign:setMail` | nothing | the relay address, token and mailbox | none | no path | argument schema; https only; the attorney confirms the address in a native prompt; held by safeStorage; never returned, logged or put in an error | ok |
| `esign:clearMail` | nothing | removes the mail settings | none | no path | argument schema; nothing further needed | ok |
| `app:print` | the window as shown | the system print dialog | none | no path | argument schema; refused until the attorney has answered whether the comments should print | ok |
| `app:openPath` | nothing | asks the operating system to open a file or show a folder | none | main – files it saved after a dialog, folders picked in a dialog, its own notices; token at `0` (open) | argument schema; the ledger is asked again; safe file types only (.pdf .docx .txt .png .jpg .tif); an ordinary file that is still there, never a link; folders are shown, not opened | ok |
| `app:showInFolder` | nothing | asks the file manager to show a file or folder | none | main – files it saved after a dialog, folders picked in a dialog; token at `0` (open) | argument schema; the ledger is asked again; the item must still be there; no device path, stream or device name; selected in its folder, never opened | ok |
| `app:openExternal` | nothing | nothing | the default browser or mail program opens the link | no path | argument schema; parsed URL; https only; no user name in the address | residual: can open any web address in the browser, as a link in a PDF can |
| `app:version` | version numbers; the path of the notices file | nothing | none | no path | argument schema; nothing further needed | ok |
| `app:confirmClose` | nothing | nothing | none | no path | argument schema; the file name is shown as text in a native prompt | ok |
| `convert:support` | whether Word and the other converters are installed | nothing | none | no path | argument schema; nothing further needed | ok |
| `export:chooseOutput` | nothing | nothing | none | main – save or folder dialog; the result becomes an output grant | argument schema; the dialog opens on a bare, cleaned name; extension forced to the format’s own | ok |
| `export:plan` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `export:run` | the open document, by id | the exported file, or page files inside the granted folder | none | main – save or folder dialog; token at `1.outputPath` (output) | argument schema; token redeemed (a file grant works once); extension must match the format | ok |
| `export:cancel` | nothing | nothing | none | no path | argument schema; nothing further needed | ok |
| `edit:inspect` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `edit:blocks` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `edit:replaceText` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `edit:setCopies` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `comments:list` | the open document, by id | nothing | none | no path – document id | argument schema; nothing further needed | ok |
| `comments:add` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `comments:update` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `comments:remove` | the open document, by id | the open document in memory (Undo keeps the old bytes) | none | no path – document id | argument schema; nothing further needed | ok |
| `comments:exportSummary` | the open document, by id | the comments summary, at the place picked in a save dialog | none | main – save dialog | argument schema; the dialog opens on a bare, cleaned name; extension forced to .docx or .pdf; file-name rules; no overwrite unless picked | ok |
| `update:getState` | nothing | nothing | none | no path | argument schema; nothing further needed | ok |
| `update:check` | nothing | nothing | the release feed (fixed in an installed build) | no path | argument schema; nothing further needed | ok |
| `update:download` | nothing | the installer, in the updater’s own cache | the release feed | no path | argument schema; publisher signature verified by the updater | ok |
| `update:install` | nothing | runs the verified installer | none | no path | argument schema; refused with unsaved work | ok |
| `feedback:preview` | nothing | nothing | none | no path | argument schema; nothing further needed | ok |
| `feedback:send` | nothing | the feedback outbox in userData | the feedback address (fixed in an installed build) | no path | argument schema; the preview shows exactly what is sent | ok |
| `feedback:status` | the feedback outbox | nothing | none | no path | argument schema; nothing further needed | ok |
| `raster:response` | nothing | nothing | none | no path | argument schema; matched to a pending request id main issued | ok |
| `layout:response` | nothing | nothing | none | no path | argument schema; matched to a pending request id main issued | ok |
| `app:exitResponse` | nothing | nothing | none | no path | argument schema; matched to the pending exit question | ok |
| `app:closeWindow` | nothing | nothing | none | no path | argument schema; raises the same unsaved-work question as the X | ok |
| `leave:survey` | the open document, by id | nothing | none | no path – document id | argument schema; only counts, pages, and the author and title come back | ok |
| `leave:allow` | the open document, by id | the attorney’s answer for those bytes, in memory until the app closes | none | no path – document id | argument schema; refused unless those bytes were surveyed first | residual: a taken-over page can answer for the attorney, so the native Send prompt lists what the file carries whatever was answered here |

<!-- ipc-policy-table:end -->
