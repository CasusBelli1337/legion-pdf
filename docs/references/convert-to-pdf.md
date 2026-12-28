# Opening Word documents, images, spreadsheets and text as PDFs

Legion PDF opens more than PDFs. A `.docx`, a scan, a spreadsheet or a `.txt`
is converted to PDF in the main process and adopted as an **unsaved** document,
so Save raises Save As and the attorney's original file is never written over.

There is no "convert" command and no convert panel. The conversion rides inside
the two doors a file already comes through:

- `file:open(path)` — every extension in `shared/convert-inputs.ts`
- `ops:merge` — a `MergeSource.filePath` that is not a PDF

`convert:support` reports what this particular computer can do, and
`convert:progress` streams `{ docId: null, phase: 'Converting letter.docx', … }`
while it happens.

## Where the code lives

| File | What it does |
| --- | --- |
| `shared/convert-inputs.ts` | The extension lists. One source of truth (orchestrator-owned). |
| `electron/services/convert/registry.ts` | Extension → engine, in preference order. The routing table. |
| `electron/services/convert/convert-file.ts` | Runs the engine and PROVES the result (non-empty, opens, ≥ 1 page). |
| `electron/services/convert/office-com.ts` | Word / Excel / PowerPoint over COM from PowerShell. |
| `electron/services/convert/builtin-word.ts` | mammoth → HTML → Chromium, when Word is absent. |
| `electron/services/convert/image-engine.ts` | Pictures. |
| `electron/services/convert/tiff-decode.ts` | Multi-page TIFF → PNG pages, DPI carried across. |
| `electron/services/convert/text-engine.ts` | `.txt` and `.html`. |
| `electron/services/convert/chromium-print.ts` | Hidden BrowserWindow → `printToPDF`; one request filter for every hidden window. |
| `electron/services/convert/offline-requests.ts` | What a hidden window may load: the request decision. |
| `electron/services/convert/companion-folders.ts` | The one table of "Save page as" folder endings (`_files`, `-Dateien`, …). |
| `electron/services/convert/page-folder.ts` | Where a path sits: the page's companion folder, beside the page, or outside – by name, then with links followed. |
| `electron/services/convert/refused-links.ts` | Counts what was refused and words the receipt. |
| `electron/services/convert/local-files.ts` | Names every local file loaded, and every file beside the page left out. |
| `src/features/convert/` | The notice above the footer: the names, "Include these N local files", Convert again. |
| `electron/services/convert/windows-shell.ts` | PowerShell resolution, `wslpath`, spawn-with-timeout. |
| `core/ops/image-to-pdf.ts` | Pure: pictures → pages, with the sizing rule. |
| `core/ops/text-to-pdf.ts` | Pure: text → wrapped, paginated Letter pages. |
| `electron/ipc/convert.ts` | `convert:support`, and wiring the progress sink. |

## The engine table

Tried top to bottom; the first engine that claims the extension **and** is
available on this computer gets the job.

| Engine | Handles | Available when |
| --- | --- | --- |
| `word` | `.docx .doc .rtf .txt` (never `.html`) | `Word.Application` is in the registry |
| `excel` | `.xlsx .xls` | `Excel.Application` is in the registry |
| `powerpoint` | `.pptx .ppt` | `PowerPoint.Application` is in the registry |
| `builtin-word` | `.docx` | Word is NOT installed (it steps aside when Word is) |
| `image` | `.png .jpg .jpeg .tif .tiff .bmp .gif .webp` | always |
| `text` | `.txt .html .htm` | always |

Consequences worth knowing:

- **`.doc` and `.rtf` need Word.** There is no pure-JS fallback for them, and
  the failure says so and tells the attorney to save as `.docx` instead.
- **Spreadsheets and decks need Office.** Same shape of message.
- **Nothing else needs anything installed.** Pictures, `.txt` and `.html` work
  on a bare machine.
- **Web pages never go to Word**, even when it is installed. Word fetches what a
  page links under its own settings (the internet, `\\server\share`, anywhere on
  the disk); only the hidden window below holds a page to its own companion
  folder.

Availability is probed once per engine per session and cached
(`resetAvailabilityCache()` / `resetOfficeCache()` exist for tests).

## The Office COM recipe

One PowerShell script per conversion, written to a temp directory, run as
`powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File <script.ps1>`,
with a **120 second** hard timeout. The temp directory is removed in a `finally`
either way — a client's document never stays in the temp folder.

```powershell
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject Word.Application
$app.Visible = $false
$app.DisplayAlerts = 0
$doc = $null
try {
  # FileName, ConfirmConversions:=false, ReadOnly:=true, AddToRecentFiles:=false
  $doc = $app.Documents.Open('<in>', $false, $true, $false)
  $doc.ExportAsFixedFormat('<out>', 17)   # wdExportFormatPDF
} finally {
  if ($doc -ne $null) { $doc.Close(0) }   # wdDoNotSaveChanges
  $app.Quit()
}
Write-Output 'LEGION_CONVERT_OK'
```

Excel is `Workbooks.Open(file, 0, $true)` + `ExportAsFixedFormat(0, out)`
(`xlTypePDF = 0`); PowerPoint is `Presentations.Open(file, $true, $false, $false)`
(read-only, window-less — PowerPoint refuses to be made invisible) +
`ExportAsFixedFormat(out, 2)` (`ppFixedFormatTypePDF = 2`).

**The sentinel is the proof, not the exit code.** `LEGION_CONVERT_OK` is printed
only after the export returns, so a script that died halfway cannot be mistaken
for one that worked.

**Availability is a registry read**, not a launch: `HKLM:\SOFTWARE\Classes\<ProgID>`
or `HKCU:\SOFTWARE\Classes\<ProgID>` (per-user installs live in HKCU). All three
ProgIDs are probed in one PowerShell call and cached.

**Paths are translated, once.** On Windows a path is already a Windows path. In
WSL (dev and the Vitest suite) `wslpath -w` turns `/home/…` into the
`\\wsl.localhost\…` UNC path Office can open, which is what lets the Word engine
be integration-tested on this machine rather than only on the packaged build.
`powershell.exe` is found on the PATH when interop provides it and at
`/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe` when it does not.

A file name is never written into script text or onto the command line. Each
Office app has one fixed script (`officeScript`), run with `-EncodedCommand`,
and the two paths reach it as the environment variables `LEGION_CONVERT_INPUT`
and `LEGION_CONVERT_OUTPUT` (`powerShellInvocation` in `windows-shell.ts` says
why: PowerShell ends a single-quoted string on curly quotes too, so no quoting
of a name is safe). Under WSL the two names are added to `WSLENV` so they cross
to the Windows side.

## The fallbacks

**`builtin-word` (.docx without Word).** mammoth reads the document's own XML and
emits semantic HTML — headings, lists, tables, embedded pictures as data: URIs —
which a hidden `BrowserWindow` prints with
`printToPDF({ pageSize: 'Letter', margins: { marginType: 'default' } })`. It
cannot reproduce Word's pagination, exact fonts, or pleading-paper line numbers,
because none of that is in the file; Word computes it at layout time. The
`ConvertSupport` note says exactly that, in plain English.

**`.html`** is the same hidden window, `loadFile` + `printToPDF`.

**JavaScript and plugins are switched off** in that window
(`webPreferences.javascript: false`, `plugins: false`) and every asset we generate
is inlined as a `data:` URI. A converted document is someone else's file: it must
render, not run, and not reach anything else on the disk.

## What a hidden window may load (red team R4-S1, R6-M1)

All hidden windows share one in-memory session (`legion-pdf-convert`), and
Electron keeps ONE `onBeforeRequest` filter per session, so the filter is
installed once and looks each request's window up by `webContentsId`. Each
window is registered with its page's folder BEFORE it loads anything; a request
from an unregistered window is cancelled.

**The page's folder is not the page's own.** A .html saved to Downloads sits
among other files, and a hostile page can name any of them
(`<img src="other-client-scan.png">`). So the only place a page reads from
without the attorney being asked is its **companion folder**: the folder a
browser writes beside a page on "Save page as – Web page, complete", named
after the page (`Exhibit A.html` → `Exhibit A_files`). The endings are one
table, `companion-folders.ts`:

- `_files` – Chrome, Edge and every Chromium browser, in every language.
- The Windows "connected files" endings (Microsoft Learn, *Managing the File
  System*), which Explorer, Internet Explorer and Office's "Save as Web Page"
  use: `_archivos _arquivos _bestanden _bylos -Dateien _datoteke _dosyalar
  _elemei _failid _fails _fajlovi _ficheiros _fichiers -filer .files _files
  _file _fitxers _fitxategiak _pliki _soubory _tiedostot`.
- `_dateien` – German Firefox (Firefox localizes the ending per language pack;
  its other endings seen so far are on the Windows list).
- Safari saves one `.webarchive` file and writes no folder.

The folder name is matched exactly on Linux and macOS and without regard to
case on Windows. A page whose companion folder uses an ending not on the list
loses nothing silently: its files are refused and counted, and the fix is one
line in the table.

| Request | Decision |
| --- | --- |
| `subFrame`, `object` (iframe, frame, object, embed) | always refused, from anywhere |
| `mainFrame` | only the page itself (a refresh or redirect to anything else is refused) |
| `data:` | allowed |
| `http(s)`, `ws(s)`, `ftp` | refused, counted as from the internet |
| `file:` naming a host, UNC, `\\?\UNC`, an encoded `/` or `\` | refused, counted as outside |
| `file:` outside the page's folder by name (`..` resolved) | refused, counted; never touched on disk (a mapped network drive is not contacted) |
| `file:` inside by name, but outside once symlinks are followed | refused, counted |
| `file:` inside by name that does not exist, or the page itself | refused, not counted (nothing lost) |
| `file:` in the companion folder or below it, by name AND with links followed | allowed, and **named** on the receipt |
| `file:` directly beside the page, by name AND with links followed | refused and **named**; allowed only when the attorney included that name |
| `file:` anywhere else in the page's folder (another subfolder, another page's `_files` folder, a link from the companion folder to a file beside the page or the other way round) | refused, counted |

Windows compares paths case-insensitively; the platform and the link resolver
are parameters, so both rule sets run in `page-folder.test.ts` on any machine.

### The receipt, and "Include these N local files"

The printed result carries, in this order: the files beside the page that were
left out, by name (`2 files beside the page were asked for and not loaded:
hard.png, other-client-scan.png.`); one sentence per kind of refusal, counted
by address (`3 linked items elsewhere on this computer were not loaded.`); and
every local file that IS in the PDF, by name (`1 local file was loaded into
this PDF: Exhibit A_files/seal.png.`). A file is named by its real name
relative to the page's folder, so a link beside the page is listed as the file
it leads to.

`file:open` returns the sentences as `notes` (the footer line) and the same
files as `localFiles: { used, offered }`. The renderer keeps that per document
(`src/features/convert/conversion-store.ts`) and shows it in a strip above the
footer (`conversion-notice.tsx`): the names, an **unticked** "Include these N
local files" box, and "Convert again". Convert again calls
`file:open(page, { includeLocalFiles: [names] })`; the first conversion's tab
is closed if nothing was done to it, and left open (and said so) if it was.

Inclusion never widens the rule. The names come back from the renderer, so:

- the schema (`electron/ipc/schemas/file.ts`) takes plain file names only – no
  `/`, `\`, `:`, `.` or `..`;
- main does not open anything by those names. It still places each request
  itself (`placementOf`), and a name only turns a file that is already
  *directly beside the page with links followed* from "named" to "loaded";
- so a link leading out, a subfolder, a `..`, a frame, an object, an embed, a
  `<base href>` elsewhere and every network form stay refused with the box
  ticked (`companion-rule.test.ts`, "cannot be talked into…").

`ops:merge` (Combine) carries the same sentences, each led by its file's name,
but has no include step: to include files beside a page, open the page by
itself, convert again, and combine the result.

### Hard links

A hard link cannot be detected by path: it is a second name for the same
contents and has no target to follow, so `realpath` returns the link's own
path. (A link count above one proves nothing either – ordinary files have
them.) The companion-folder rule is what bounds it:

- a hard link **beside the page** is treated like every other file there: not
  loaded, named in the notice, loaded only if the attorney includes it;
- a hard link **inside the companion folder** is loaded and named on the
  receipt. Creating one there takes write access to the attorney's disk and,
  for a hard link, to the file itself – a .html arriving by email or download
  cannot do it. An archive that unpacks a page together with a `_files` folder
  delivers those files itself; it cannot hard-link to a file it does not hold.

## Pictures: the sizing rule

`core/ops/image-to-pdf.ts`, one page per picture:

- The file records its own resolution (PNG `pHYs`, JPEG JFIF density, TIFF
  `XResolution`/`YResolution`) → **the page is the picture's real size**. A 600 ×
  900 px image at 300 DPI becomes a 2 × 3 inch page. This is what makes a 300 DPI
  scan of a letter come out 8.5 × 11.
- It records nothing, or something absurd (under 3 pt or over the PDF format's
  14 400 pt ceiling) → **fitted to a Letter page**, centred, aspect preserved.

PNG and JPEG are embedded by pdf-lib with no re-encode, so a 40 MB scan stays
exactly the picture the attorney was given.

**TIFF** is decoded page by page with `utif` (they are routinely multi-page:
fax servers and document scanners) and re-encoded as PNG with the repo's own
`core/redact/png-encode.ts`. The re-encode drops the resolution, so the TIFF's
own DPI is read out of the tags and passed alongside the bytes.

**BMP, GIF and WebP go to Chromium.** Electron's `nativeImage` was measured
first, on this machine (2026-09-15, Electron 43, a 200 × 140 fixture of each
format written by Pillow):

| Format | `nativeImage.createFromPath(...).isEmpty()` |
| --- | --- |
| `.png` | false — 200 × 140, 1 083 byte PNG |
| `.jpg` | false — 200 × 140, 5 956 byte PNG |
| `.bmp` | **true (empty)** |
| `.gif` | **true (empty)** |
| `.webp` | **true (empty)** |

nativeImage reads PNG and JPEG and nothing else, which is also what Electron's
own documentation says. Since PNG and JPEG never reach it (they are embedded
directly), a nativeImage step would be dead code, so there is none: those three
formats go straight to a hidden window as an `<img>` on a Letter page.

## Text

`core/ops/text-to-pdf.ts`: Letter, 1 inch margins, Courier 11 pt (Times is an
option), wrapped at the column, long unbroken words broken by character, a form
feed on its own line starts a page. The page count is verified against the saved
bytes like every other core op.

The built-in PDF fonts speak WinAnsi only. A character outside it (an emoji, a
Chinese name) is replaced with `?` and **counted** in `detail.unprintable` —
refusing to open a whole file over one stray glyph would be worse, and a silent
substitution nobody could count would be worse still. When Word is installed
`.txt` goes there instead and this does not arise.

## Verification proof

Everything below is verified in the suite; the rows marked *real app* were also
driven through the built Electron app on 2026-09-15 (`run-legion-pdf` driver,
tmux session `lpdf-convert`).

| Route | Evidence |
| --- | --- |
| `.docx` → Word COM | `office-com.test.ts` (runs for real when Word is reachable; text pulled back out with `pdftotext`). *Real app*: `letter.pdf`, 1 page, `filePath: null`, `dirty: true`, 48 705 bytes. |
| `.xlsx` → Excel COM | *Real app*: `damages.pdf`, 1 page, 56 914 bytes. |
| `.txt` → Word | *Real app*: `notes.pdf`, 1 page. |
| `.txt` → built-in | `core/ops/text-to-pdf.test.ts`, `text-engine.test.ts` |
| `.png` / `.jpg` | `image-to-pdf.test.ts`, `image-engine.test.ts`. *Real app*: 1 page each. |
| multi-page `.tif` | `image-engine.test.ts` (3-page fixture). *Real app*: 3-page TIFF → 3-page PDF. |
| `.bmp` / `.gif` / `.webp` | *Real app only* (needs Chromium): 1 page each. |
| `.html` folder rule | `offline-requests.test.ts`, `page-folder.test.ts`, `chromium-print.test.ts` (filter replayed through a stubbed window). *Real app* (2026-12-14): the red team's hostile page converted with no `/etc/passwd` line and no canary in the PDF, and the receipt shown. |
| `.html` companion folder, include (R6-M1) | `companion-folders.test.ts`, `companion-rule.test.ts` (a real folder with symlinks and a hard link), `local-files.test.ts`, `chromium-print.test.ts`, `src/features/convert/convert-again.test.ts`, `schemas.test.ts`. *Real app* (2026-12-15): the red team's `statement.html` and `based.html` converted with neither `other-client-scan.png` nor `hard.png` in the PDF (`pdfimages -list`) and both named in the notice; ticking the box and Convert again brought in exactly those two pictures; a saved page with an `Exhibit A_files` folder kept its pictures and listed them. |
| `ops:merge` mixed list | `electron/ipc/ops-convert.test.ts` — PDF(3) + PNG + PDF(2) = 6 pages. |
| unsaved / Save As | `electron/services/doc-store-convert.test.ts` |
| `.docx` without Word (mammoth half) | `builtin-word.test.ts` — a real .docx read into HTML; only `printToPDF` is left to the real app. |
| unsupported type | *Real app*: "Legion PDF cannot open .xyz files." |
| `convert:progress` | `convert-file.test.ts`. *Real app*: `Converting scan.tif 0/1 → 1/3 → 2/3 → 3/3 → 3/3`. |

## Not covered by Vitest

`.bmp`, `.gif`, `.webp`, `.html` and the printing half of `builtin-word` all need
a Chromium window, which does not exist in a Node test run. They are exercised in
the real app and in the Windows live QA pass.

`builtin-word` also only fires on a machine with no Word, which this one is not.
Its reading half runs under Vitest (`builtin-word.test.ts`) and its routing and
wording are covered by `registry.test.ts`; the end-to-end path wants one QA pass
on a Word-less machine.
