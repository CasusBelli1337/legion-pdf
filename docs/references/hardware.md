# Sizing heavy work to the machine

Legion PDF runs on anything from a 4-core, 8 GB laptop to a large workstation.
Text recognition (OCR) is the one job that uses many cores at once, so it is the
one job that sizes itself. Everything else has a fixed ceiling, listed under
"Fixed limits" below.

## How many pages are read at once

Every OCR run (one document, multiple files, a Word export of a scan, a
searchable redaction) measures the machine just before its pages start, and
again about once a second while they run. A file that has just been opened finds
memory at its shortest, and a number fixed then held a 304-page scan on an 8 GB
laptop to one page at a time for its whole length.

| File | Role |
| ---- | ---- |
| `electron/services/ocr/worker-plan.ts` | `planOcrWorkers(facts)` before the run, `replanOcrWorkers(facts)` during it: pure decisions, and their constants |
| `electron/services/ocr/live-size.ts` | `keepSized()`, which re-measures and resizes the pool |
| `electron/services/ocr/machine.ts` | `measureMachine()`, the measuring |

The first answer is the smallest of these, and never below 1:

- **Cap:** 16, or the number of pages if that is fewer.
- **Cores:** all logical cores, less one for the window when there are more than 2.
- **Load:** the cores idle right now, but at least a quarter of the machine. The
  reading lasts 200 ms, and a passing spike must not slow a whole run to one
  page at a time.
- **Memory:** (free memory - 512 MB) / 400 MB. During the run, when a page's cost has
  been seen rather than guessed: one more from 700 MB free, one fewer below 450 MB.

During the run the pages being read already show in the measurement, so the same
memory rule says how many MORE fit, or how many too many there are. The number
grows by one at a time, once two measurements in a row agree (a page that has just
started has not taken its memory yet), and shrinks at once. A busy processor stops
it growing but does not shrink it, because recognition runs below normal priority.

An explicit `workers` count in `OcrOptions` replaces the last three and is not
changed during the run. The cap and the page count still apply.

Load comes from two `os.cpus()` readings, because `os.loadavg()` is always 0 on
Windows.

## Where 400 MB comes from

Peak memory of one Tesseract process, measured 2026-12-27 on Linux with
Tesseract 5.3.4 and an English data file the same size as the bundled one
(4,113,088 bytes), on synthetic text pages at 300 DPI, the DPI every OCR run in
the app uses:

| Page | Peak |
| ---- | ---- |
| Letter, normal, dense and noisy | 124-157 MB |
| Legal, noisy | 163-166 MB |
| 11x17, normal and noisy | 249-253 MB |

The page's bitmap in the window adds 32 MB (Letter) to 64 MB (11x17). The
bundled Windows build (5.4.0) has not been measured; the margin is for that.

## One thread per process

Tesseract is started with `OMP_THREAD_LIMIT=1`. The Linux build used for
development has OpenMP and otherwise kept two to three cores busy per page, finished no
sooner, and produced byte-identical output. The bundled Windows build does not
link OpenMP, so the setting changes nothing there.

Each process also runs below normal priority, so the attorney's other programs
stay responsive. If the system refuses, the page is read at normal priority.

## Drawing the pages

- **One parsed document.** Pages of an open tab (OCR, redaction, export, the
  Organize grid) are drawn from the pdf.js document the viewer already has
  (`src/lib/raster-lender.ts`), kept five seconds between pages for a tab that is
  not on screen. Parsing it again for each page cost several copies of a large
  scan at once. A document with no tab is loaded once per file
  (`detached-raster.ts`).
- **Leaving no trace in it** (`src/lib/shared-page.ts`). A draw that hides notes
  empties the document's annotation storage for the moment pdf.js reads it, then
  puts it back, so typed form answers never reach the picture. A page's decoded
  pictures are freed after its draw unless a layout read still needs them.
- **A line in front of the window** (`electron/services/raster-bridge.ts`). Half
  the cores, and at most four pages, are being drawn at once. Only the oldest one
  is timed, at two minutes, so waiting in line never fails a page and a page that
  hangs always does.

A 30-page scan on the workstation (16 of its threads, 2026-12-27) took 2.7 s
with this and 5.5 s before, with the same words and characters found.

## A scan larger than the free memory

| File | Role |
| ---- | ---- |
| `electron/services/ocr/memory-plan.ts` | `memoryToWrite(scan)`: what the last step needs. Pure, with its constants |
| `electron/services/ocr/memory-gate.ts` | Asks before the first page and again before the write, for up to five seconds – longer while the app's own work holds the memory |
| `electron/services/heavy-work.ts` | Which big jobs are running or have just finished (the guard runs them as jobs) |
| `electron/services/ocr/kept-pages.ts` | Pages read so far, kept against the exact bytes they came from |
| `shared/ocr-memory.ts` | The sentences the attorney reads |

The last step ("Adding the searchable text") needs **two times the file, plus
0.25 MB a page, plus 300 MB left over**: 930 MB for a 304-page, 286 MB scan. The two
copies are the new version in the main process and the window's copy while it swaps
versions. Reading in batches would not lower that, because each batch would write
the whole file again; keeping the pages read does the same job.

- **The app itself is about to give memory back:** a document opened, or another big job
  ended, less than two minutes ago, or a job is still running. The run waits, says why, and
  can be canceled; it goes on by itself when there is room. It does not wait when even all the
  app's own memory would not be enough. (Measured on an 8 GB laptop: a 304-page scan refused
  seconds after opening ran 90 seconds later with nothing closed.)
- **It will not fit:** nothing is started, and the panel says how much is needed
  and how much is free.
- **It no longer fits once the pages are read,** or memory runs out while they are
  (under 200 MB free, three measurements in a row, with one page being read): the run
  stops, says how far it got, and keeps the pages while the document stays open. Try
  again goes on from there. A canceled run is kept the same way. A bulk run and a
  redaction keep nothing, and say so.

### Where the memory went

Measured 2026-12-27 on an 8 GB laptop (Dell Precision 5510, Linux) with memory
taken away until 2.4 GB was free before the app started, as on an ordinary 8 GB
Windows laptop. App memory is all its processes, without Tesseract.

| Pages (file) | App at its peak, before | after | Least free in the last step, before | after | Time, before | after |
| --- | --- | --- | --- | --- | --- | --- |
| 32 (9 MB) | 1,203 MB | 1,117 MB | 1,344 MB | 1,317 MB | 28 s | 21 s |
| 100 (94 MB) | 1,921 MB | 1,419 MB | 500 MB | 1,068 MB | 148 s | 78 s |
| 200 (188 MB) | 2,744 MB | 1,839 MB | 289 MB | 613 MB | 535 s | 155 s |
| 304 (286 MB) | 3,129 MB | 2,253 MB | 195 MB | 295 MB | 819 s | 339 s |

The word lists were never the problem (about 10 MB for 304 pages). Whole copies of
the file were:

- **Parsing copied it.** pdf-lib cuts every stream out with `slice()`. The write, the
  signature check, the page count and the next look for text each left a copy.
  `core/streams/load-in-place.ts` parses a view of the file instead.
- **The window was sent it twice** after a run, each time in one message. A document
  of 32 MB or more now goes in 8 MB parts, once, straight to pdf.js, and the window
  keeps one copy instead of two (`#seam:document-parts`, `docs/ARCHITECTURE.md`).
- **170 MB of drawing instructions** waited as objects for the save. Each page's are
  now packed as they are made; the file written is the same, byte for byte.

### The window while it runs

Every click goes through the main process, so a loop over all pages there freezes the
window. `core/streams/turn.ts` gives way between pages; the text writer, the
clean-up before a save, the look for text and the unseen-text check use it. The
longest wait for an answer in the last step of the 304-page run went from 6.3 s to
0.2 s.

## The same picture on every monitor

pdf.js smooths an enlarged picture or not depending on the monitor's display
scaling, and Chromium fits letters to the pixel grid only at 100%. Both leaked into
page pictures nobody sees: one scan gave 518 words at 125% and 515 at 250%.
`src/lib/fixed-scale.ts` draws every picture for recognition, redaction, image export
and a Word export's handwriting as at 100% scaling, with letters placed exactly.
Pictures of four documents were identical at 100%, 125% and 250% (2026-12-27).

## Fixed limits

| What | Limit | File |
| ---- | ----- | ---- |
| Undo | 10 steps and 400 MB a document; the latest step is always kept | `electron/services/doc-history.ts` |
| Canvas of a page on screen | 32 million pixels (128 MB); CSS scales it up past that | `src/components/viewer/canvas-budget.ts` |
| First window | 1400x900, or the screen's work area if smaller | `electron/window-size.ts` |
| Smallest window | 960x540, or the work area if smaller | `electron/window-size.ts` |

When undo steps were let go for their size, the Undo button and Ctrl+Z say so
once nothing is left to undo. A change made of several steps, some of them gone,
is refused by the footer's Undo rather than taken back in part.

## What the attorney sees

The panel shows the count of finished pages ("Page 12 of 65") and, under the
bar, how many are being read at that moment ("Reading 3 pages at once"), which
follows the live number and falls as the last pages finish.

"Recognition complete" waits until the new text can be searched and selected on
the pages in view (`src/components/viewer/text-on-screen.ts`). It used to appear
while the viewer was still loading the new version, and a search made at that
moment said "No matches".

## Two related settings

- `backgroundThrottling: false` in `electron/main.ts`. pdfjs draws on animation
  frames, and Chromium stops those in a hidden window, so OCR, redaction and
  export would time out while the window was minimized.
- `core/redact/image-pages.ts` compresses each redacted page as it is added.
  Left to pdf-lib, every page's decoded pixels (25 MB at 300 DPI) stay in memory
  until the file is saved.
