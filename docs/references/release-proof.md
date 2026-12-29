# The release proof: ordinary files, the real app, then an attack

Handle: `qa/release-proof.sh`, `qa/release-proof/`. Run it before every release.

```bash
npm run build
npm run release:proof          # = bash qa/release-proof.sh
```

Exit code 0 means every required check held on all five documents. Anything
else means no release until the table at the end has been read. A run takes
about three minutes on the rig (target: under ten).

Before every release, also run the Word export gate on that build with
`LP_NUM_THREADS=2 xvfb-run -a -s "-screen 0 1400x1000x24" npm run word:gate`.
It drives the real Export panel and reads the saved DOCX files to check text,
that every picture's own data is untouched (not its size on the page), and rules on scanned pages. It requires Tesseract for the scanned
pleading and runs without Word. Any failed check blocks the release.

## What it proves

The unit tests prove each operation on its own. The red team attacks files
built to break the app. This proof is the third thing: **the ordinary job, on
ordinary files, through the built app, the way an attorney does it** – and then
the saved file is examined the way opposing counsel's expert would.

Five FICTIONAL documents shaped like real work:

| # | Document | Where it comes from |
| --- | --- | --- |
| 1 | A pleading on 28-line paper with a caption, printed by Microsoft Word | Committed fixture `qa/fixtures/word-export/pleading-word.pdf` (real Word, made for the Word-export suite). The proof never needs Word. |
| 2 | An attorney declaration with two exhibits and bookmarks, printed by LibreOffice | Printed fresh by `soffice` in each run when LibreOffice is installed (`make-declaration.mjs` writes the .docx); otherwise the committed print `qa/release-proof/fixtures/declaration-libreoffice.pdf`. The report says which. |
| 3 | A scanned deposition (page pictures, no text) | Committed scan `fixtures/deposition-scan.pdf` (`make-scan.mjs`). The proof runs **the app's own text recognition** on it through the OCR panel. If the app cannot run Tesseract on the machine, it opens the committed `fixtures/deposition-scan-ocr.pdf` instead (the same scan after the app's OCR, `make-scan-ocr.mjs`). The report says which. |
| 4 | A filled-in Judicial-Council-style form (AcroForm text fields and check boxes) | Built by pdf-lib in each run (`make-form.mjs`). |
| 5 | A mixed production: e-mail, ledger, landscape spreadsheet page, cover memo – with comments, an attachment, author metadata in Info and XMP, a switched-off layer, and a layer that is hidden on screen but set to print | Built by pdf-lib in each run (`make-production.mjs`). |

On each one the proof drives the built app by real clicks:

1. open the file (as a double-click does);
2. for the scan: All tools ▸ Recognize text (OCR);
3. Redact ▸ search each of two terms ▸ Mark all ▸ Redact and destroy ▸ Destroy
   and redact. If the report says copies were left unmarked, it presses Mark
   something else and searches again, as the report tells the attorney to
   (at most three passes). If the app refuses because a filled-in form field
   shows a marked term, it goes back to the marks, presses Draw a box on the
   page, drags a box over each field the app named, and applies again;
4. Remove hidden information ▸ Remove, **with every tick left as the app set
   it** (when there is nothing to choose the app clears the properties and
   shows its receipt at once);
5. All tools ▸ Bates numbering ▸ prefix `LGN` ▸ Apply Bates numbers;
6. Save (the redacted copy has never been saved, so this is Save As);
7. close the app, start it again on the saved file.

The pictures of every page, exactly as the app's own pdf.js canvas showed
them, are taken three times: when opened, just before Save, and after
reopening.

Then the saved file is attacked (next section), and the run ends with a count
check: 5 documents in, 5 proved, pages in = pages out for each.

## The required checks

A document is PROVED only when every one of these holds. Each is one row of
the report.

| Row | What must be true | What a failure means |
| --- | --- | --- |
| `flow: pages in = pages out` | The app showed N pages at open, N after reopening, and the saved file has N. | A page was lost or added. Stop. |
| `flow: Search found every instance` | Over all passes the app's search found as many copies of each term as a reader can see on the pages (the number is known for each fixture). | Search missed a visible copy (a wrapped number, a heading, OCR that misread). The attorney would send out a file with the term still on a page. |
| `flow: redaction applied, the app reports no copy left` | Every pass applied and the last report counts 0 copies left. | Redaction refused, or left copies after three passes. Read the report text in the row. |
| `flow: Bates number on every page of the saved file` | Each page of the saved file carries its own number, in order. | Bates skipped or doubled a page. |
| `control: the byte scan finds the terms in the untouched original` | The same scanner, pointed at the input, finds the terms. | The scanner is blind to this file, so its clean result on the saved file proves nothing. A bug in the proof, not in the app. |
| `bytes: zero copies of "<term>"` | The term is nowhere in the saved file. See "Where the scan looks". | The redacted term can be recovered. The row lists where and in what encoding. Release blocker. |
| `bytes: a tool failed on this file` | (only shown on failure) | An outside tool crashed on the saved file – the file may be malformed. |
| `structure: exactly one revision` | One `%%EOF`, one `startxref`, no `/Prev`. | The file carries an earlier revision (an incremental update): the pre-redaction state may be inside. |
| `structure: no unreachable objects` | Every object can be reached from the trailer. | Orphaned objects are in the file – the classic place deleted content survives. |
| `metadata: no properties and no XMP in the saved file` | The Info dictionary has no Title, Author, Subject, Keywords, Creator, Producer or dates, and there is no XMP packet. | Author or tool history is going out with the file after Remove hidden information. |
| `receipts: the app's own claims hold in the bytes` | Each checkable sentence of the redaction report and of the hidden-information receipt ("Removed: Document properties (…)", "Not carried into the redacted copy: …", "Bookmarks (3)" kept) is true of the bytes. | The app told the attorney something that is not so. |
| `receipts: every comment that left the file was reported` | A comment that is in the original and not in the saved file was named by a report. | A comment vanished silently. |
| `layers: the switched-off layer's text is out of the file` | (document 5) | Text on a layer that was switched off is still in the file – or, worse, now shows. Look at page 4 in `app/reopened-p4.png`. |
| `layers: the layer that is hidden on screen but prints was NOT removed` | (document 5) Its text is still in the file. | The default removed something a reader of the paper copy would have seen (red team R6-H1). |
| `layers: the printing layer's checklist line is unticked by default` | (document 5, once the app lists that layer on its own line) | The line exists but is ticked by default. Until the app offers the line this row is a NOTE, not a failure. |
| `pictures: reopened file = what the app showed before Save` | pdf.js, every page, bit-exact. | What the attorney looked at is not what was written. |
| `pictures: saved file = document before Save (<reader>)` | poppler, Ghostscript and MuPDF each draw the saved file exactly as they draw the bytes the app held just before Save. | Save changed the document. |
| `pictures: every reader draws the saved pages alike` | The app, poppler, Ghostscript and MuPDF agree on every page (see "How pictures are compared"). | Another reader shows something the app does not, or the reverse. Each difference is listed with page, reader pair, pixel count and a picture. |
| `pictures: nothing a reader saw was taken or added` | Each page at the end is what it was when opened, apart from the black boxes and the Bates number. | The flow removed something visible, or made something hidden visible, without that being its job. |

`WARN` rows are optional tools that were not on the machine: the check they
would have made did not run. A warning is never counted as a pass. `NOTE` rows
are for reading: the ticks Remove hidden information offered, a second
redaction pass, which OCR was used, a known difference between readers.

## Where the scan looks

The repo's own scanner (`scan-bytes.mjs`, Node and pdf-lib only) always runs:

- the raw bytes; every stream inflated wherever a zlib header sits (no trust
  in `/Length`, the xref or `stream` keywords); every object written out and
  every stream decoded with all its filters by a parser; every string and name
  decoded the way a reader shows it (bookmarks, form values, comment text and
  authors, attachment names, properties); strings joined across `Tj`/`TJ`
  operators;
- for each term, in each of those: plain (PDFDocEncoding / UTF-8), hex string,
  UTF-16BE, UTF-16LE, their hex strings, `#`-escaped name, XML numeric and hex
  entities, percent-encoding, octal escapes – all without regard to case;
- what pdf.js reports outside the app (text, comments, fields, bookmarks,
  attachments, properties, XMP), as printed and with all white space removed,
  so a term wrapped over two lines is still found.

When they are installed, these add their own view of the file, and the top of
the report says which ran and which were skipped:

| Tool | Adds |
| --- | --- |
| `pdftotext`, `pdftoppm` (poppler) | **Required.** Text three ways; the second reader. |
| `pdfinfo`, `pdfdetach`, `pdfimages` | Properties, XMP, scripts, attachment names, the pictures as files. |
| `gs` | A third reader; `txtwrite` text. |
| `mutool`, or python `pymupdf` | A fourth reader; text, comments, widgets, bookmarks, attachments. |
| `qpdf`, or python `pikepdf` | Every object unparsed, every stream decoded; a second unreachable-objects check. |
| `tesseract` | Reads the saved PAGES back as pictures and looks for the terms (below). |
| The red team's `forensic.py` | Called where it is installed (`~/.cache/legion-pdf-redteam/suite/`, or `RELEASE_PROOF_FORENSIC=<path>`); its verdict is its own row. Its code is never copied into the repo. |

**Words inside pictures.** A term left visible inside a page picture (a form
field that was drawn into the picture, a scan) is in no string anywhere, so
the byte scan cannot see it. That is out of the byte scan's scope. With
Tesseract installed the proof draws each saved page and reads it back; a term
read off a page is a failure. Text recognition can misread, so a clean result
is supporting evidence only, and the control row says whether Tesseract could
read each term in the original at all. Without Tesseract the row is a WARN
that says so.

## How pictures are compared

Two readers never draw a page pixel for pixel alike: each has its own
anti-aliasing and font rasteriser, and each places a page picture a pixel
differently. So there are two kinds of comparison.

**Bit-exact, one engine against itself.** The app before Save against the app
after reopening; and for each other reader, the saved file against the bytes
the app held just before Save (read over the app's bridge – the one developer
path the proof uses). Any differing pixel fails.

**"Would a reader see it", between engines** (`perceptualDiff` in
`pixels.mjs`). Each reader draws the page at the exact pixel size the app
showed it (zoom 195%, 140 dpi). The page is cut into 8-pixel cells and the
amount of ink in each cell is compared: a cell differs when its mean grey is
more than **40 of 255** apart, even after the other picture's cell is nudged
by up to **2 pixels** in any direction, and in both directions. Measured on
the proof's own pages (17 pages, 6 reader pairs each, 2026-12-15): the largest
difference between any two readers on the same page was 30 with the nudge (83
without it – the edge of a black redaction box landing one pixel over). Two
lines of 11-point text and a Bates number that one picture has and the other
lacks put more than 40 on over a hundred cells, up to 91. 40 sits between. What it cannot see: very light content
(a 10% grey watermark moves a cell by less than 40) – for that the same-engine
comparisons below are the guard.

**Opened against saved, one engine.** For pages that were not redacted, the
app's picture at open against its picture before Save, and poppler's picture
of the input against poppler's picture of the saved file: 8-pixel cells, **6
of 255**, no nudge, the Bates number's box (found from the saved file's text)
left out, and the icon of a comment a report said was removed. For redacted
pages (now a 300 dpi picture of themselves) poppler only, with the
between-engines tolerance and the black boxes left out.

The app's pictures are taken at a fixed zoom, set the way an attorney would
(Ctrl+1, then Zoom in three times), because "fit width" follows the page being
looked at and would draw the same page at different sizes in a file that
mixes portrait and landscape.

A difference between readers that is known and explained is listed as a NOTE
with its reason, not a failure. One is built in: while the saved file still
has layers, readers disagree by design on the page whose layer is hidden on
screen but set to print (one that draws for paper shows it, one that draws for
the screen does not). The opened-against-saved comparison still guards that
page.

## What the proof answers from outside the window

Everything is done by clicks except:

- the operating system's Open and Save As dialogs and message boxes, which
  nothing can click on a virtual screen: `app.mjs` answers them in the main
  process from a queue (the path to save to);
- Ctrl+1, sent as the hidden menu's own item;
- reading the open document's bytes before Save (`window.librarius.file.read`).

## Output

`qa/output/release-proof/<time>/` (git-ignored), or `--out <dir>`:

- `report.txt` (the full table), `report.json`;
- `in/` – the five inputs;
- `<document>/<document>-saved.pdf` and `-before-save.pdf`;
- `<document>/app/` – the app's pictures: `opened-pN.png`, `before-save-pN.png`, `reopened-pN.png`;
- `<document>/shots/` – a screenshot of the window after each step, and
  `failed-here.png` when the flow stopped (read it first);
- `<document>/evidence/` – each other reader's picture of each page, and a
  picture of every difference found, with the differing cells tinted red.

`--only pleading,declaration,deposition,form,production` runs some of the
documents for debugging. A partial run never exits 0 (it exits 3 when its own
checks pass): only the full run is the proof.

## Running it elsewhere

- Needs: Node, the repo's `npm ci`, a build in `out/`, `xvfb-run`, poppler
  (`pdftoppm`, `pdftotext`). Everything else is optional.
- On the shared rig the script takes its turn in `rig-queue` (6 threads); it
  runs directly where there is no queue, or with `RELEASE_PROOF_NO_QUEUE=1`.
- It never needs Word. It uses LibreOffice and Tesseract when they are there
  and says so when they are not.
- **Without Tesseract the app cannot make redacted pages searchable.** It then
  refuses the redaction and says to try again with "Keep the redacted pages
  searchable" turned off; the proof does that, once, and notes it. Four
  documents can still be proved that way. The form cannot: the words in its
  filled-in fields only become searchable once the page has been read back, so
  the second search finds nothing and `flow: Search found every instance`
  fails – correctly, because those words are still readable in the page
  picture. The release proof proper is a run on a machine with Tesseract.
- Linux only so far: the installer is built on Windows, and this proof has not
  been run against the packaged Windows build.

## Rebuilding the committed fixtures

```bash
node qa/release-proof/make-scan.mjs                       # the scan (needs pdftoppm)
xvfb-run -a node qa/release-proof/make-scan-ocr.mjs       # its OCR'd twin (needs a build and tesseract)
```

The committed LibreOffice print is a copy of `in/2-declaration-libreoffice.pdf`
from a run on a machine with LibreOffice. All names in every fixture are
fictional; the repo is public, so keep it that way.
