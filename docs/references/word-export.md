# Word export — a PDF rebuilt as a document a litigator can edit

## What it does

Export ▸ Word document turns the open PDF into a `.docx` of real paragraphs
in the document's own fonts, sizes, margins, headers and footers, with its
pictures and ruled tables in place. On typed pleading paper the pages run on
into each other as they do in a document typed in Word, so an edit reflows
through the page turns; everywhere else a page break stands where the PDF
turned the page, and the receipt says which. On pleading paper the line numbers and rules are rebuilt the way a
pleading template draws them, so every page shows all of its numbers and
line 14 stays line 14. Scanned pages are recognised first. The aim is the
one an attorney has when they reach for Word: keep working on the text and
have it look like the filing it came from.

## Data flow

```
export:plan  { format: 'docx' }                    what WILL happen, before the button   export-plan.ts
export:run   { format: 'docx' }                    (electron/ipc, export lane)
  └─ docxExporter                                  electron/services/export/docx-exporter.ts
       ├─ detectTextLayer → scanned pages → OCR    scan-pages.ts, electron/services/ocr (Tesseract)
       ├─ for each page: context.requestLayout()   electron/services/layout-bridge.ts
       │     └─ layout:request → renderer          src/lib/layout/layout-responder.ts
       │           ├─ classifyPage (select-copy)   roles: body / header / footer / page-number / line-number / stamp
       │           ├─ getStructTree + marked content   tagged PDFs: which runs are one paragraph   struct-tags.ts
       │           ├─ getTextContent + getOperatorList
       │           │     ├─ walkOperators           colour, invisible (OCR) text, pictures, rules
       │           │     └─ alignTextStyles         letters matched, item by item, to the operators
       │           ├─ stampRunIndexes               the court's e-filing stamp, kept out of the flow   efiling-stamp.ts
       │           └─ PageLayout                    shared/layout-model.ts
       ├─ buildDocx(layouts, { scanPictures })     core/export/build-docx.ts
       │     ├─ groupSections / sectionGeometry     paper, margins, columns, THE PLEADING GRID   page-setup.ts, pleading.ts
       │     ├─ pageParagraphs                      lines → tables → paragraphs → pictures  lines.ts, tables.ts, paragraphs.ts, images.ts
       │     ├─ settlePage                          own pitch per paragraph, no overlaps, exact gaps   page-paragraphs.ts
       │     ├─ docxTextParagraph / docxTable / docxImageParagraph / docxSection   the docx package
       │     │     └─ pleadingHeader                 the header table of numbers and rules   docx-pleading.ts
       │     └─ verifyDocx                          re-open the zip, prove the text is there  verify.ts
       └─ writeFileAtomic + proveWritten
```

## Pleading paper — the part that always broke, and how it is done now

A pleading template (Legion's own `document_drafter` templates, and every
other firm's we measured) never uses Word's line-numbering
feature. The 28 numbers live in a **header-anchored table**: one row of exact
height, a narrow first cell holding "1 ⏎ 2 ⏎ … 28" on an exact 24 pt pitch,
right aligned, a `double` border between the cells for the rule beside the
numbers, a `single` right border for the rule at the page's edge; and the
body sits on exact 24 pt line spacing from a **fixed (negative-twip) top
margin**, so the k-th line of the page is beside number k whatever the page
holds. Word's own line numbering (`w:lnNumType`), which v0.5 used, numbers
only lines that hold a paragraph — a page with eight lines of text showed 1–8
and nothing below.

Two facts about Word, both measured in real Word (2026-09-15) and encoded:

- **A baseline sits 80% of the way down an exact line box**, for every one of
  19 fonts tried (Times, Arial, Calibri, Courier New, Century Schoolbook,
  Book Antiqua, Garamond, …) — `BASELINE_SHARE` in `model.ts`. That is what
  lets the numbers' space-before and the body's top margin be derived from
  the same figure (where line 1 sat on the page) and land together to the
  twip.
- **Word drops "space before" from the first paragraph after a page break**
  (it honours it at the top of the document and of a section). A page that
  opens below its top margin therefore opens with an empty line exactly that
  tall — a spacer, never counted by line numbering — and so does a table,
  which cannot carry space above it at all.

`pleading.ts` reads the grid off the printed numbers: the pitch and line 1
from medians first (an OCR's "11" read as "1" cannot drag line 1 ten lines
down) and then a least-squares fit through the numbers that agree (a producer
that rounds baselines to a twip leaves every gap a hair off), the count from
the largest number,
the numbers' own face and size, the rules from the page's thin vertical
rectangles (double when two sit within 4 pt). A section's pages share one
grid (`pleadingOfSection`), so a scanned page whose OCR dropped number 28
still gets 28 lines.

Numbers that **follow the text** instead of sitting on a grid — Word's own
line numbering, which numbers a single-spaced address block 12 pt apart and
a double-spaced body 24 pt apart — are detected (`grid: false`) and handed
back to Word's numbering, with an empty paragraph of the right height
wherever a printed number had no text beside it, so Word counts the same
lines. Word does not number lines inside tables, and neither did the source.

## Paragraphs — what a tagged PDF says, and what the geometry says

Word and Acrobat PDFMaker write a **structure tree**; every text item sits
inside a `P`, `H1`, `LI`, `TD`, `Caption`, `TOCI`… (`struct-tags.ts`).
Where it exists it decides where paragraphs start and end. Two lines inside
one tagged paragraph that were broken on purpose — an address block typed
with Shift+Enter, a court name over its county — meet at a Word line break,
not a space (`breaksHard`). A line whose baseline is shared by two table
cells is left to geometry, and each line of a cell is its own block, because
the flow can only place side-by-side text one baseline at a time.

Where there is no tree (scans, OCR layers, Distiller, court e-filing
systems), `paragraphs.ts` reads the signals a typesetter leaves: a blank
line, a size change, a wholesale change of face (a bold heading over its
text), a gap that differs from the regular pitch below it, a first-line
indent, a line that stopped short followed by one at the same edge or well
to the right, a deep shift of the left edge, a change between centred and
flush. A monospaced page with line numbers is a **transcript**: every line
stays its own paragraph, as court reporters' software writes them and as
page:line cites need them. **Recognised text** (an OCR layer under a scan)
is treated the same way and runs to the margin: its words are set in a face
the scan never used, so their natural widths say nothing about where the
scan's lines broke, and flowing them would let Word re-wrap a page onto two.

Every paragraph keeps its **own** pitch (a single-spaced block quote inside
a double-spaced brief stays single-spaced); a lone line takes the pitch it
followed; where two line boxes would overlap, the lone line above gives way
(`resolveOverlaps`). A paragraph is set as wide as its widest line plus
about one per cent (some producers' Times is a hair narrower than Word's),
never wide enough for a word that began a line in the PDF to fit on the line
above it in Word (`wrapCeiling`), and always at least a point wider than its
widest line — the conditions that keep Word's line breaks where the PDF's
were. Left indents may go negative (a firm's slug in the margin of the
foot); so may right ones (a caption cell past the margin).

Running heads and feet are placed exactly, each line on its own pitch from
the band's top edge, and Word's header and footer distances are set from the
band's real edges. Word never lets a band overlap the body — a foot that
reaches a point above the bottom margin takes that point, and the page's last
lines, out of the body — so a section with a head or foot states that margin
**negative** ("exactly here, whatever the band holds", the pleading header's
own device): a page number set 11 pt under line 28 stays there and line 28
stays on its page. A firm's slug in the left margin beside the foot is not
part of the foot's flow at all: each of its lines is a frame anchored to the
paper (`margin-slug.ts`), which adds nothing to the footer's height. When the
opening page prints the same foot without a page number, the running foot is
read off the first page that has the number and the opening page keeps its
own as Word's "different first page" (`docx-footer.ts`). Recognised runs with
no three letters or digits in a row (scanner noise) never enter a band.

**Text set narrower than Word's face is condensed to its own width**
(`run-scale.ts`). A scan's recognised words carry the width of the scan's
word boxes, and some producers condense their type; at full width in Word
such a line runs 4–6% long, its last word wraps, and every line becomes two
(a 16-page order came out as 31). Each cell is measured against the standard
faces' widths (Times, Helvetica, Courier — what Times New Roman, Arial and
Courier New were cut to) and given Word's character scaling when it was
narrower: always for recognised text, only below 97% for visible type. Other
faces are left alone.

## What sample briefs taught it (2026-11-17)

Measured on sample Acrobat-PDFMaker briefs (tagged, pleading
paper, tables of contents, footnotes, block quotes) and re-measured in real
Word after every change:

- **A raised footnote reference belongs to its line.** Word lifts an 8 pt mark
  4.5 pt over 12 pt text — past the baseline tolerance — so it clustered alone
  and became a paragraph of its own, one line more than the page held
  (`joinRaised`, `lines.ts`).
- **A dot leader inside one run** ("Introduction ........ 1" as a single text
  item) is split into entry, leader and page number, so the dots become a
  right tab's leader instead of literal text whose width Word sets a hair
  differently (`leaders.ts`).
- **A tagged line in the footer zone is the page's own text.** Word and
  Acrobat leave real running feet outside the structure tree; a footnote that
  reaches the foot of the page was being filed as a footer and either dropped
  or printed on every page (`src/lib/layout/tagged-body.ts`). Where a page's
  footnotes cannot become Word footnotes (below), they stay paragraphs at the
  foot of the page: a one-line footnote takes a single-spaced box, and where
  Word's own numbering counts the lines, paragraphs with no printed number
  beside them are not counted (`numbered-lines.ts`).
- **Word's widths are measured, not guessed.** Times New Roman's advance
  widths are public; the ratio between them and a page's own runs says how
  much wider Word will set that page (a proof of service pasted from an old
  form came out 0.9% narrower than Word sets it). Where the page is set in
  Times the paragraph is exactly that wide plus a point; the 1.2% slack and
  the wrap ceiling remain for other faces (`font-widths.ts`).
- **A justified paragraph gets no slack**, and one whose first line is
  indented is still justified: its natural widths are unknown, so any room
  past the measure lets the next line's first word climb.
- **The body starts where the highest first line needs it.** Some templates
  set the text two or three points above the numbers' baselines; a body that
  began at line 1's box squeezed the page's first paragraph to fit (every
  line tighter, the rest of the page up to a line high). The numbers keep
  their own grid in the header (`withPleadingMargins`, `PleadingFrame.bodyTop`).
- **The upper paragraph yields.** Where a single-spaced block quote ends a
  few points too close to the double-spaced paragraph under it, the quote is
  tightened by a hair per line (never more than 7%) instead of every line of
  the paragraph below (`yields`, `page-paragraphs.ts`).
- **A caption cell's line never has a taller box than the room it had** — to
  the row's top edge, the line above, or the line below — and a table's
  drawn bottom border is taken off its last row (Word adds it; everything
  under the caption sat half a point low) (`docx-table.ts`).
- **Different first page.** A caption page with the running foot but no page
  number, followed by numbered pages, is a first-page footer plus a default
  footer with a PAGE field (`first-page-foot.ts`, `section-bands.ts`). Each
  section states the number its first page takes.
- **Numbering that restarts or changes style is a section per stretch**
  (`page-numbering.ts`, 2026-11-18). A brief numbers its tables i, ii and its
  argument 1, 2, 3; a cover is "1" and the argument picks up at "2". The
  pages of one paper still share ONE frame (measured once over all of them,
  so nothing in the body moves), but each stretch of numbering is its own
  Word section with its own start and format (`w:pgNumType w:start w:fmt`,
  lowerRoman or decimal) and a PAGE field. Small roman numbers are read off
  the foot here, not by the viewer (a foot item that is nothing but a
  numeral). A lone unnumbered page ahead of a stretch stays with it as the
  "different first page"; unnumbered pages anywhere else are a section with
  no number. Not split: a sheet that prints several numbers (condensed
  transcript) and the same "number" on every page (a phone number) — those
  keep the left-out note.
- **A numbered foot line keeps the whole width.** A line holding a slug and
  the page number was measured to the number it happened to print; "2" is
  wider than "1", the field wrapped onto its own line, and the foot grew into
  the body. A left-set line with a PAGE field takes no right indent.
- **A rule between the page number and the title** is a top border on the
  title's paragraph, its height taken out of the gap that was there
  (`footer-rule.ts`); a rule above the whole foot is still the first
  paragraph's.
- **A scan's foot** (2026-11-18). On pleading paper the foot is whatever
  sits under the last numbered line, however far from the paper's edge (a
  scan with a deep bottom margin carries it at 13% of the page; the 9% edge
  band alone dropped it). "- 2 -" arrives from recognition in pieces ("-2",
  "—") and above the band the viewer searches: the pieces are joined into
  one page-number run, sized no smaller than the foot. A scanned page whose
  number was missed takes the number its neighbours imply (between two that
  count across it, or behind a numbered page whose foot it shares). The
  footer is built from the page whose reading the other pages most agree
  with (`recognized-foot.ts`), not the first. The firm's slug left of the
  line numbers is four-point type and is left out with a note.
- **The footer's rule is part of the footer's height.** Where the page's last
  line ends hard against it, the rule gives way by a point or so; drawn
  exactly, Word moved the body up and the footnote onto the next page
  (`footer-rule.ts`).
- **A short numbered page stays with its section** (a signature page with
  eight numbered lines proves no pleading column on its own) and numbered
  paper is always one column (`isNumberedPaper`).

## What scanned pleadings taught it (2026-11-18)

Measured on a court's scanned order and a scanned cross-complaint (image
pages with an OCR text layer), both of which had most line numbers one to
three points off their lines.

- **A scan's pages each sat differently on the glass.** Numbers and text
  move together by a point or three from page to page, and the sheets differ
  in height by a point (612x792 beside 613x793). Word draws the numbers once
  per section, so the text followed its page while the numbers followed the
  section. `pleading-pages.ts` (`pleadingPagesOf`, called first thing in
  `assembleSection`) moves every page onto the section's grid — measured
  from the TOP edge on the first page's sheet, because that is how Word
  places — so line 14 stays beside number 14. The page as a whole then sits
  where the section does, not where the scanner left it; that is the right
  trade. A page whose grid is more than half a pitch away is left alone.
- **A different pitch is a different section.** A proof of service on
  22.8 pt paper behind a complaint on 24.1 pt drifted a full line by the
  foot of the page under the complaint's numbers (`sameGrid` in
  `groupSections`).
- **Leftover space under a third of a point is owed, not dropped.**
  Recognised baselines come in quarter-point steps; a page of short
  paragraphs that each dropped a quarter point ended a point and a half
  above its numbers (`asNumberedBlanks` in `numbered-lines.ts`).
- **The last line of text can sit under number 28.** A court's order sets
  its text below the numbers' baselines, and a footnote's second line runs
  under line 28; the viewer's classifier calls everything under the last
  number a footer, and the export then printed neither. A line within
  three quarters of a pitch under the last number that no other page of the
  section repeats goes back to the body (`withLastLine`). A real running
  foot repeats, or sits further down.

## How a scanned pleading is made to look like itself (2026-11-18)

The scanned filings held their page counts and line positions and still did
not LOOK like their sources. Five things, each judged against the scan in real
Word:

- **A scan's rules are found in its ink.** A scanned page has no drawing
  operators: the double rule beside the numbers, the rule down the right edge,
  the caption's box and the line under a heading are pixels. `scan-rules.ts`
  reads the page's picture in bands twelve points deep — inside one band a
  rule is a column (or row) of ink, and from band to band it may step sideways
  a little, because no scan sits square on the glass. A rule must be thin, at
  least 60 pt long upright or 30 pt level, and seen in most of the bands it
  spans; type never qualifies (no letter's stem fills a band, and letters
  stacked line over line are seen in too few). `scan-rule-placement.ts` sets
  them on the page as ordinary `rules` — only for an upright picture covering
  the page — and drops the file's own rules that merely trace them (OCR
  software redraws a double rule as one line and misses others; the ink is
  the truth). Nothing is invented: a rule exists only where the picture shows
  one. From there the existing machinery does the rest: the pleading header
  draws the side rules, the caption box becomes a table, a rule under a
  heading underlines it, the foot's rule is drawn. Both rasterisers do the
  reading (`image-raster.ts` in the app, `rasterizeInNode` in the suite), and
  the suite now hands pdfjs its JBIG2 / JPEG 2000 decoders as the app does —
  without them a scanned order's picture never arrived and none of this could
  be graded.
- **Some OCR layers size their words by their ink.** One gives every word its
  own height ("of" is 10.8 pt, "and" 8.7 on a line typed at 10.5); another —
  the app's own recogniser among them — gives each line its ink's height,
  steady but a tenth under the type, with the line numbers at the height of
  their box (15 pt, in the recogniser's Helvetica). The page came out
  ransom-noted or shrunken, with numbers too big for their column. The words'
  WIDTHS are sound: measured against Times they agree on the type size to a
  few per cent across a filing. `recognized-pages.ts` (called first thing in
  `buildDocx`): when a document's recognised sizes disagree (ninth decile over
  first by 12%) or run more than 7% under what the widths say, every
  recognised word and line number takes the width's size (the numbers in the
  body's Times), a word plainly larger keeps its own, and the foot is sized
  item by item — a document number by its width, a page number and its dashes
  by the layer's size raised by as much as the layer under-reports the body.
  A layer whose sizes are sound is left alone (a court's condensed 12 pt reads
  11.5 by its widths: that is `run-scale.ts`'s business, not a wrong size).
- **Some give each word the BOTTOM of its ink as its baseline**, so
  "principal" sits a descender below "business" beside it, and
  "limited liability company;" lands two points nearer the capitals under it
  — in single-spaced blocks, on top of them. `hasInkBaselines` tells such a
  layer by its own words (descender words sitting lower than the plain word
  next to them, a dozen pairs or more); only then is a word with a descender,
  comma or bracket lifted back. A layer with true baselines — the app's own —
  is not touched: lifting those spoiled a notice whose lines were already
  right.
- **A recognised line that fits is condensed, not shrunk.** `recognized-fit.ts`
  used to set a line a half point smaller whenever Times ran wider than its
  room — and `run-scale.ts` then condensed it as well, so a page mixed 12,
  11.5 and 11 pt lines. A cell the scan set no wider than its room is now
  left to the scaling alone; only a cell whose scanned width itself overruns
  (or would need squeezing past 60%) is set smaller.
- **Nothing in the body begins inside the numbered column.** The scan's own
  line numbers are read and misread ("ll", "l6", ".18", "567009" with the
  rule beside it); what the classifier did not claim printed over the rebuilt
  numbers and pulled the body's left edge into the column — which is where a
  caption table then started. Recognised text beginning left of the numbers'
  right edge is dropped, before the frame is measured (`withoutStrays`,
  called from `pleadingPagesOf`).
- **A caption's column of ")"** is marked run by run (`ownCell`, set in
  `recognized-pages.ts` for six or more parentheses stacked at one x): each
  is a cell of its own and so is the title after it, so both sit at tab stops
  instead of a word space from whatever came before (`standsAlone`,
  `line-cells.ts`).

The caption box itself (`caption-box.ts`, split out of `tables.ts`) learned
three things from scans that typed captions gain too: a caption of few lines
counts when its lines run at least half the upright rule's height (a court's
own order sets three lines of parties beside five of title); a rule across
the left cell makes a row, so the line between one set of parties and the
next is drawn; and the box ends under its last line's own box when that line
sits on the foot rule (cut at the rule, the row cut the line's descenders
off). A scan's caption cells get their whole width (`docx-table.ts`) and its
right cell the whole margin, because recognised words are only nearly as wide
in Word as they were scanned; and a cell's right edge is its real one
(`cellRight`), not an estimate from its character count — a line taken for
narrower than it was wrapped, and dropped everything under it in the cell.
A scan's cell whose lines overrun their row by a hair is tightened to fit it
(`cell-fit.ts`): lines set solid at 10.6 pt carry a recognised size of 11, a
line box is never tighter than its type, and eight of them ended three points
low — where the exact row height cut the last line's descenders off.
A level rule that meets an upright one is a border, never an underline
(`underline.ts`): a scan's last caption line sits a point above the box's
foot, exactly where an underline would be.

Page numbers: a recognised number prints in the face and size most pages
read it in (`withCommonNumberStyle` — one page's reading was bold thirteen
point), and the dashes of "- 1 -" handed over as separate marks are kept
beside the number instead of being discarded as scanner noise
(`attendsPageNumber`, both in `recognized-foot.ts`). A recognised line's
cells each keep their own size when they plainly differ (`withCellSizes`), so
a foot's six-point document number does not shrink the page number beside it.

## Footnotes and checkboxes (2026-11-18)

**Footnotes are real Word footnotes** (`footnotes.ts`, `docx-footnotes.ts`):
the mark in the body is Word's own reference, the text lives in
`word/footnotes.xml`, and a note moves with its mark as the attorney edits.

- **Finding them.** A page's footnotes are the paragraphs under the short
  rule Word draws above them (100–200 pt wide, with a small raised number
  opening the paragraph right under it). A note is lifted only when its
  number has exactly ONE raised twin in the text above the rule and the
  numbers run on from the last page's (Word numbers footnotes itself, 1, 2,
  3…). A page that fails — no mark, two marks, a number out of turn — keeps
  its notes as paragraphs, and so does every page after it, because Word's
  numbering would otherwise be one off; the receipt names the pages. Text
  carried over from the previous page's note (no mark of its own) stays a
  paragraph.
- **Where Word puts them.** Word sets a page's footnotes hard against the
  bottom margin and takes their height out of the body. The notes keep the
  exact line boxes the page gave them, and the page's last note carries, as
  space after, the distance between it and Word's bottom margin — so each
  note sits where it sat (within 0.2 pt on the real briefs).
- **The separator is the trap.** The docx package writes the separator as a
  single-spaced line and does NOT name it in `settings.xml`; unnamed, Word
  ignores the file's separator and draws its own, one line of the default
  face tall. On a brief set in Century Schoolbook that line is 14.4 pt where
  the page left 11.8, and Word moved the body's last lines — and the footnote
  with them — to the next page (15 pages became 17). `withFootnoteSeparator`
  rewrites the packed file: the separators get an exact height (the one that
  draws the rule where the pages drew theirs — the rule sits 3.1 pt above a
  baseline that is a fifth of the height above the notes — and never more
  than the tightest page's gap less 1.5 pt), and `<w:footnotePr>` names them.
- **What it will not do.** Where Word's own line numbering follows the text
  (no header grid), the printed numbers beside the notes are blank body
  lines, and body lines cannot share the page's foot with a footnote area:
  those pages keep their notes as paragraphs. So do two-column pages.
- The file's self-check counts the footnotes in `footnotes.xml` against the
  ones built (`verify.ts`).

**Checkboxes** on a proof of service are drawings, not type: Word prints its
form checkboxes as an 11.6 pt stroked square, crossed corner to corner when
ticked. `op-walk.ts` reads a small stroked square as a box and an open stroke
of one or two lines inside it as its mark (outlining a box twice does not
tick it); `checkbox-runs.ts` stands each in the page's runs as ☐ or ☒ in MS
Gothic — the characters and face Word's own checkbox uses — on the baseline
of the text beside it. `lines.ts` keeps a box in a cell of its own, so the
text after it starts at its tab stop: flowed from the box, it would wrap its
paragraph differently. "Ticked" rests on pdfjs' path data, so
`checkbox-runs.test.ts` reads a drawn form through pdfjs itself — a pdfjs
upgrade that changes the data fails the test instead of silently unticking
boxes. A scanned checkbox is part of the scan and is not read.

## The battery of 2026-12-27 — eighty-six sample filings, graded on a fixed rubric

The owner asked for an aggressive battery on sample filings, with the bar set
at what a Legion-drafted pleading looks like in Word. The files are kept
privately, outside the repository, under anonymous ids; only counts are
recorded here.

**The bar.** Four hundred pleading `.docx` files were surveyed and six taken
apart (three on the classic pleading wizard, three on Legion's template).
They agree: the 28 numbers live in the page HEADER in one object (a text box
in 194 of the 400, a header table in 135) on an exact 24 pt pitch; the body
is real paragraphs in named styles on exact spacing from a fixed (negative)
top margin, widow control off; the caption is a table, the footer a PAGE
field and a short title, footnotes real, the contents a TOC field — and
**text flows from page to page**: zero or one hard page break in a whole
brief. The export meets every part of that but the last (see "What is not
preserved").

**The battery.** 86 files, 1,110 pages: the twelve already in the
private corpus and seventy-four more. 16 are scans or carry a
recognised text layer, 16 have exhibit pages kept as pictures,
seventeen carry a court's e-filing stamp, thirteen a table of contents.

| Made by | Files | Same page count, before → after | Clean, before → after |
| --- | --- | --- | --- |
| Word with Acrobat PDFMaker | 20 | 15 → 18 | 9 → 13 |
| Court e-filing systems (Aspose and others) | 13 | 10 → 11 | 3 → 5 |
| Other | 1 | 1 → 1 | 1 → 1 |
| Acrobat Distiller | 5 | 2 → 4 | 1 → 3 |
| Scanners | 10 | 8 → 9 | 2 → 4 |
| Word Save as PDF / Print to PDF | 16 | 9 → 13 | 4 → 8 |
| WordPerfect | 3 | 0 → 1 | 0 → 1 |
| Google Docs / Chrome | 3 | 1 → 1 | 0 → 0 |
| Mac (Quartz) | 5 | 2 → 5 | 1 → 1 |
| Other desktop PDF tools | 5 | 3 → 5 | 2 → 3 |
| Transcript software | 3 | 3 → 3 | 0 → 0 |
| Court form software | 2 | 0 → 2 | 0 → 1 |

| Kind | Files | Same page count, before → after | Clean, before → after |
| --- | --- | --- | --- |
| Motions and briefs | 21 | 15 → 19 | 9 → 13 |
| Orders | 6 | 5 → 5 | 2 → 2 |
| Declarations | 12 | 7 → 8 | 4 → 5 |
| Stipulations, notices, proofs of service | 7 | 6 → 6 | 5 → 5 |
| Complaints, answers, petitions | 10 | 8 → 10 | 1 → 4 |
| Discovery requests and responses | 16 | 4 → 14 | 0 → 7 |
| Separate statements | 3 | 3 → 3 | 1 → 1 |
| Transcripts | 3 | 3 → 3 | 0 → 0 |
| Court forms | 3 | 0 → 2 | 0 → 2 |
| Letters and contracts | 5 | 3 → 3 | 1 → 1 |

**The rubric** (`battery-metrics.ts`, `battery-rules.ts`, `battery-edit.ts`;
graded by `battery-report.py`). Each file takes the worst grade it earns:

| Grade | What it means | Before | After |
| --- | --- | --- | --- |
| A | the export threw, or Word could not open the file | 4 | 0 |
| B | letters of the pages' text in the file nowhere (over 0.5%; 3% for a scan, whose words are read twice; the announced e-filing stamp aside) | 4 | 0 |
| C | page count changed | 26 | 13 |
| D | same count, but over 1% of the letters on another page | 3 | 3 |
| E | over 2% of the line numbers more than 0.5 pt off their lines (in practice: a page sitting a line low) | 17 | 21 |
| F | over 2% of the words more than 4 pt off their baseline | 9 | 9 |
| G | clean on every measure | 23 | 40 |

Also recorded per file: paragraphs per line of text (real paragraphs, or a
paragraph per line), where the numbers live (header or body), footnotes,
tables, faces, the receipt's notes, blanks to sign and rows of leader dots
kept (293 of 326; 415 of 420), and the **editing probe**: a sentence is
typed into the first long paragraph past the first page break and the file
rendered again.

On the 59 typed pleadings (no scan, numbered paper): same page count
35 → 53, clean 19 → 35, pages with numbers off their lines
168 of 905 → 85 of 913. No file is graded worse than it was.

**What the battery found and what was done** (each with a unit test; the
ones a fixture can show are in the corpus):

- **A file Word would not open.** A court form's check marks are glyphs with
  no letter behind them and arrive as U+0001; XML cannot hold one and Word
  refused the whole file. `clean-text.ts` takes them out and counts them in
  the receipt. A second pass (`readableDocx`) takes out any that the builder
  itself let into a packed part and says so, so no document is refused over
  a character that can be dropped; `verify.ts` stays as the last gate. The
  case that found it: "Page 2 of 28" stamped in the left margin was written
  as a margin slug with the page field's placeholder left in its text.
- **Nameless fonts.** "Microsoft Print to PDF" embeds every font as
  "CIDFont+F1…". Passed to Word as a name, Word substituted a wider face and
  every line wrapped a word early. `nameless-faces.ts` tells Times from its
  bold and from Arial by the widths of the runs.
- **Justified text.** A justified paragraph cut by the foot of the page ends
  on a full line and was read as right-aligned; two lines whose first reaches
  the measure are justified too. And Word's current mode squeezes spaces to
  take one more word, which older templates never did: a document that only
  ever stretches is rebuilt in compatibility mode 14 (`justify-mode.ts`,
  4 files here).
- **Numbered paragraphs flow.** "1." and its text were lines held with line
  breaks, which neither justify nor reflow; they are the marker, a tab, and
  flowing text (`flowsFromMarker`, `list-marker.ts`).
- **A tagged block is cut at uneven gaps** (a whole numbered list tagged as
  one paragraph), `splitUneven`.
- **A contents page's page numbers** were taken for a line-number column by
  the viewer's classifier and vanished, their leader dots with them
  (`contents-numbers.ts`). A contents entry's title stands a tab from its
  number.
- **The first page's own foot.** A caption page numbered "-1-" in front of
  pages that print the paper's title under the number: the title was lost on
  every page (`firstFootIsItsOwn`).
- **Blanks to sign.** A rule after "By:" or over a printed name is a tab with
  an underscore leader (`rule-leaders.ts`); a heading keeps the room after
  its number as en spaces, and stays centred.
- **A column the page repeats** ("PROPOUNDING PARTY:" a narrow gap from its
  value, the rows under it a wide one) is one column (`shared-columns.ts`).
- **A single line, and lines held in columns, keep the whole measure**: they
  have no break to protect, and held to their width they lost a last word.
- **Multiple line spacing** off pleading paper: a double-spaced paragraph's
  first line sits a single line under what is above it, which an exact box
  cannot do; such a paragraph is set on Word's multiple spacing
  (`auto-spacing.ts`). Never on the pleading grid.
- **The receipt says when text was not found**: the pages' letters are
  counted against the packed file's (`content-check.ts`).

**What it still fails, and how often.** Page count: 13 of 86 (WordPerfect
and Distiller discovery responses, Google Docs and browser prints, scans with
no text layer, a few declarations). A page a line off its numbers: 21 files,
85 of 913 typed-pleading pages (a clerk's stamp typed over the first
page; a last word that drops to its own line where the page's width ratio
underestimates a line with bold or capitals in it — three points of room
there was tried and put a word on the line above elsewhere; a caption that
is not a ruled box). The editing probe: 47 of 70 files gain a page for one
typed sentence, 12 hold, 11 shift a page.

## What is preserved

| In the PDF | In the Word file |
| --- | --- |
| Font face | The Word font of the same name (`styles.ts`); an unknown name is passed through spaced out; a nameless face falls back by family |
| Size, bold, italic, colour, underline, superscript | Per run; a raised small run is a real superscript |
| Lines of a paragraph | One flowing paragraph (tags decide where the PDF is tagged); a word broken at a line end is healed unless the hyphen is the word's own ("meet-and-confer", "self-employed"); deliberate breaks stay breaks |
| Line pitch, gaps, indents, alignment, margins, columns, page breaks | As before — exact line boxes, space-before, indents from the section's margins |
| Running head and foot | Real Word header and footer; the printed page number becomes a PAGE field, in a section per stretch of numbering (roman front matter, restarts) |
| Pleading paper | The header table of numbers and rules on the page's grid; the footer's rule as a paragraph border |
| Ruled tables (caption boxes, proofs of service, schedules) | Real Word tables from the rule grid, fixed widths, exact row heights, borders only where drawn (`tables.ts`, `table-grid.ts`, `docx-table.ts`) |
| Columns of text without rules | Tab stops |
| Pictures | Inline PNGs at their size; one drawn over a line of text (a signature) is pinned to the page behind the text; a page of many small pictures (pen strokes) keeps its text and drops the strokes |
| Scanned pages | Recognised with the bundled Tesseract first; the picture is left out, laid behind the text, or added as an appendix, as the Export panel's "Scanned pages" choice says; the receipt gives each page's average confidence |
| Scanned exhibits behind typed pages; loose sheets among scans (an envelope) | One picture of the whole page each, on a sheet of its own, never recognised (`picture-pages.ts`); the receipt lists the pages |
| The court's e-filing stamp | Left out, and the receipt says so |

## Exhibits — a scan behind typed pages is a picture, not text

A declaration's exhibits (a signed trust, a photograph, a page of pen
strokes) are not what the attorney edits, and recognised they come out as
fragments Word re-wraps onto two or three sheets: a 107-page declaration with
100 scanned exhibit pages exported as 180 pages. `picturePagesOf`
(`core/export/picture-pages.ts`) reads only what is VISIBLE, so it answers
the same before and after recognition: once the document has shown a typed
page (twelve visible body words), every later page with no visible body words
— or with a few over a full-page picture, a label on a scan — is a picture
page. It gets a section of its own: the page's paper, no margins, one JPEG of
the whole page (150 dpi, drawn by the renderer through `requestRaster`;
`electron/services/export/page-pictures.ts`), its own empty header and footer.
Typed slip sheets ("EXHIBIT A") stay text. A scan in FRONT of the typed pages
(a conformed first page) and a document that is scans throughout stay
recognised, editable text — so exporting just the exhibit pages gives their
words. The exporter reads a mixed document's layouts once before recognition
so exhibits are never sent to Tesseract (an unreadable photograph used to stop
the whole export); the plan says how many pages will be pictures before the
button, and the receipt lists them under Kept. The fidelity suite takes the
same path (`qa/word-export/page-pictures.ts`, poppler for the picture).

The plan's count IS the exporter's: `export-plan.ts` runs `picturePagesOf`
over the layouts of every page in the range, not over the pages that lack a
text layer (that shortcut promised 96 on a filing whose export kept 98 — one
exhibit somebody's scanner had already recognised, one blank sheet). The plan
asks for layouts with `pictures: false` (`LayoutRequest`): the renderer
answers each picture's place and size without encoding its pixels
(`measureImageObject`, which says null exactly when the rasterizer would), and
`plan-layouts.ts` remembers each page per document, keyed on the document's
bytes. Measured in the built app: 107 pages with 98 scans, 2.9 s; 500 typed
pages, 3.6 s; asked again (a new page range), nothing is re-read. Never build
from a layout read this way — its pictures are empty.

**A loose sheet among scans is a picture too (2026-11-18).** A court's notice
scanned with the envelope it came in is scans throughout, so nothing above
applies — and the envelope, recognised, came out as "70S *+ S+" with its seal
and postage mark gone. `isLooseSheet` (same file) keeps a page as a picture
when all four hold: nothing on it is visible text (a scan), its paper is
turned the other way from the first page of the export, it has fewer than
eight printed line numbers, and its words — seen or recognised — number under
100. Two real envelopes read 38 and 62 words; the thinnest scanned page of
prose in the same filings read 150. A sideways sheet full of words (a scanned
table) therefore stays text when the file carries its text layer; a sideways
scan with NO text layer is a picture, because the decision is made before
recognition and must not change after it. An upright scanned page stays text
however few its words (a signature page). For the preview and the export to
agree, `docx-exporter.ts` now looks before it recognises in a document that
is scans throughout as well (`glance`: light layouts, no pixels, a page that
will not answer is skipped) and sends no loose sheet to Tesseract.

## Pictures drawn over the words — signatures (2026-11-18)

Two bugs hid every e-signature on a proof of service:

- **The picture was read at the page's corner, one point square.** pdfjs
  hands a form XObject's matrix over as a Float32Array; `op-walk.ts` only
  took plain arrays, so a picture inside a form (how Word's PDF export nests
  a signature: three forms deep) lost its place and size, and `planImages`
  dropped it as a speck. `matrixOf` reads both shapes.
- **Placed, it pushed the page over.** A signature lies across its "Dated:"
  line. Inline it took a line of its own and a 12-page brief became 13.
  `planImages` now pins any picture that has a visible line of body text at
  its height (`isOverText`): anchored to the PAGE at the spot it sat, behind
  the text, its paragraph an exact 1-twip line at the foot of the page's text
  — the same carrier the scan-behind-text mode uses. A picture with no text
  at its height stays inline, where editing cannot strand it.

The fidelity suite's Node rasteriser has no alpha channel, so it lays a
see-through signature on white; the app's canvas keeps the transparency.

## Lines that break where the page broke them (2026-11-18)

A page count can hold while a whole page sits a line high: a paragraph that
re-wraps one line short in Word moves everything under it. Read off the
per-page numbers of a declaration typed in a note-taking app (untagged,
Century Schoolbook) and two tagged briefs:

- **Two spaces after a sentence are two spaces.** pdfjs' text content folds
  a run of spaces into one, but the line still measures what was typed. Every
  sentence end set a space narrower, the next line's first word fitted on the
  end, and a four-line paragraph came out three. The show-text operators
  still carry every space glyph: `wide-spaces.ts` reads the pairs off them
  and puts them back, located by the letters before them (the invariant
  `colour-align.ts` matches on). A pair inside a text item is restored only
  where the item has a lone space at that spot. A pair BETWEEN two items is
  carried at the end of the first, and only where the gap to the next item
  on the line is two spaces wide — the letters cannot tell "e-mail)  :" from
  "e-mail):  ", and a pair set where one space was makes the line too long
  for its paragraph (a proof of service ran onto a new page).
- **Two spaces in the stream are not always two on the page.** Producers
  that place each chunk with its own matrix draw "/␣", move, "␣/": one gap.
  `text-pen.ts` follows the pen (text matrix, moves, glyph advances) just far
  enough to say whether a space drawn after a move sits against the one
  before it; a move that leaves the pen where it was changes nothing, any
  other parts the pair.
- **The tab after a paragraph's number is a tab** (`list-marker.ts`). "1."
  and its text sat 26 pt apart, under the 2.2 em that marks a column, so they
  were joined with a space and the first line came out two ems short. A gap
  over an em after a lone "1.", "(a)", "iv." or bullet opens a cell. Not after
  "IV." or "A." (headings, centred, keep their space), and not on a line with
  a dot leader (a contents entry keeps number and title in one cell).
- **The space after a footnote mark is the text's, not the mark's.** Joined
  to the raised reference it was set at the reference's size, a point
  narrower, and the next line's first word climbed (`appendRun`, `lines.ts`).
- **A line's first word is weighed, not counted** (`wrap-ceiling.ts`). The
  wrap ceiling needs the next line's first word's width and a line carries
  only its text and edges. By character count "parties’" was a tenth too
  wide and the ceiling let it fit with a third of a point to spare; weighed
  on Times' advance widths as proportions (`relativeWidth`) it is right to
  about one part in twenty, and the ceiling keeps that twentieth in hand.
- **A line whose letters stand in a picture is under that picture.** A
  signature's box reached a point past the baseline of "By: ____". The test
  for "drawn over text" wanted the baseline two points inside the box, so the
  picture went inline, the line could not sit inside it, and the name block
  under an attorney's signature came out two points low. A baseline up to a
  point under the picture's bottom edge now counts (`UNDERLAP_PT`,
  `images.ts`) and the picture is pinned.

**Handwriting on a typed page** (`src/lib/layout/ink-regions.ts`). A
declaration signed in a note-taking app carries the signature as vector ink
with an INVISIBLE reading of it laid over ("dalwhrl" across the signature,
"13" on the date's blank). The export took the reading for an OCR layer and
typed it beside the name; the ink, being neither text nor a picture, was
gone. Invisible text on a page whose visible letters outnumber it five to one,
with no picture under it, is such a reading: its words are dropped, a pen
stroke the rule reader took for a rule goes with them, and the patch of page
it covers (the reading's box plus three tenths of its size, four points at
least) is drawn as a picture — by pdfjs on the renderer's canvas at 200 dpi
(`region-raster.ts`), by poppler in the fidelity suite. The patch lies over
the page's words, so `planImages` pins it. Typed text under the patch (the
signature line, the top of the printed name) is in the picture too, and
shows through as a faint double if the attorney retypes it. Where the patch
cannot be drawn the layout says so (`inkLeftOut`) and the receipt carries a
note; a turned page's reading is left as it was.

## Scans — two things paper does that a typed PDF never does

- **A page box that does not start at zero.** A scanner that crops a landscape
  envelope out of a portrait sheet writes `MediaBox [0 180 792 792]`. Every
  coordinate pdfjs reports is then 180 pt above the page's own corner, the
  classifier read all of it as sitting in the top margin (role `header`), and
  the page came out 50 pt high. `src/lib/layout/page-origin.ts` takes the
  origin off once, for the classifier's items (`pdfjs-source.ts`) and for the
  layout's runs, pictures, and rules (`extract-page-layout.ts`); the comparer
  (`qa/word-export/bbox.ts`) measures from the box's top edge the same way.
- **A tilted line.** A recognised line off a scan that was not square on the
  glass steps down a fraction of a point a word; its last words sat further
  below its first than the baseline tolerance and became a line of their own,
  and each such stray pushed the rest of the page down ~3 pt (a scanned
  pleading was 7 pt low by mid-page). `onTiltedLine` (`tilted-line.ts`, used by `lines.ts`) measures
  a recognised word against the last word its line took in, within 0.8 of the
  type size from the first — closer than any second line comes. Typed text
  keeps the strict tolerance. The Word line is flat, so words at the two ends
  of a tilted line still sit ±2 pt from the scan; that is the tilt itself.

## What is not preserved (yet)

- **Pages run on only on typed pleading paper.** Off the numbered lines (a
  letter, a contract, a form), on a scan, on a page whose text is on another
  pitch than its numbers, and at a page that ends in a footnote area, every
  page still opens with a page break; so does a page that ends short of its
  last line, where the break is the source's own. The receipt says how many
  page turns kept one and why. At a kept break a typed sentence still sends
  the page's last lines to a page of their own.
- **A page that opens a sliver below the top** runs on, but through an empty
  line of that height, so the paragraph the page cut stays two paragraphs
  there.
- **A watermark is left out, not rebuilt.** A word laid across the page
  (`src/lib/layout/watermark.ts` finds it; the role is `watermark`) is kept
  out of the paragraphs it lies over and the receipt names it. It is not
  carried as a Word watermark in the header: Design > Watermark puts one back.
- **What a clerk typed over a stamped page** (a hearing date and time on a
  caption, a notice under the filing stamp) is left out with the stamp and
  counted in the receipt; on a document no court stamped, text over a blank
  is taken for the signer's and kept.
- **A page printed from a browser** keeps text the page hid (a "generating
  summary" placeholder) and re-wraps: its face is not one Word has.
- **Small roman page numbers under a contents page** are lost where the
  viewer does not mark them as the page's number.
- **Bates stamps** are left out (they differ on every page); a note says so.
- **Footnotes that cannot be paired** with one reference mark each, that sit
  beside numbers Word's own line numbering prints, or that are carried over
  from the page before stay paragraphs at the foot of the page (the receipt
  says which pages); the short rule above those is not drawn.
- **Scanned checkboxes** are left to the OCR (a ticked box reads as stray
  letters); only drawn ones become ☐ / ☒.
- **Page numbers on a sheet that prints several** (a condensed transcript)
  are left out with a note. Upper-case roman numbers (I, II) are not read.
- **A scan's firm slug** in the margin is left out with a note.
- **A scan's rules where they cannot be told from other ink**: a rule crossed
  by descenders or a signature is found in pieces or not at all (a long
  underline under a line of text, the stretch of a footer rule under the page
  number), and a row of typed underscores is not drawn. Rules on a scan that
  is drawn turned or mirrored, or painted as an image mask, are not read.
- **A scan's bold and italic** are whatever its OCR layer says; a layer in one
  face (GdPicture's) gives none, and weight is not read off the ink.
- **A scan's stamp** read as stray words ("ED", "JU L." from a FILED stamp)
  stays where recognition put it.
- **A recognised page number the classifier never marked** (a scanned
  fixture's "- 2 -" read whole as a foot line) is still left out.
- **A word at a line's end can still sit one line off** inside a paragraph
  whose line count holds: Word 2013's layout squeezes the spaces of a
  justified line to take one more word, and a block quote the source set
  with squeezed spaces runs a word long in Word.
- **Uneven line pitch** (a source set "at least" 24 pt whose lines with an
  italic citation sit 24.7 pt apart) is evened out: the text stays on the
  numbers' grid, a few points from where the source let it drift.
- **Condensed (4-up) transcripts** export as two Word columns per sheet.
- **Rotated pages** keep their text coordinates in the unrotated frame.
- **Small caps, letter spacing, shading** are not read.

## How fidelity is measured — "perfect" as a diff, not an impression

`npm run test:word` (`qa/word-export/fidelity.test.ts`) exports every fixture
in the corpus, renders the `.docx` in REAL Word (`docx-render` skill: this machine's Word, else the Word VM), reads every word's true baseline from both
PDFs with pdf.js, and asserts per page: the same page count, the same words
(a multiset), every baseline within the fixture's tolerance (0.5 pt median
for Word-made sources), and every pleading line number within 0.5 pt of the
source's. Side-by-side PNGs and a JSON report per fixture land in
`qa/output/word-export/`. The suite skips itself cleanly when Word, poppler,
or Tesseract is not reachable.

The corpus (`qa/fixtures/word-export/`, rebuilt by `npm run corpus:word`)
comes from REAL producers with FICTIONAL parties:

| Fixture | Producer |
| --- | --- |
| `pleading-word.pdf` | Word printing a filled Legion California pleading template (caption, numbered headings, a single-spaced block quote across numbered lines, signature block, footer title) |
| `pleading-scan.pdf` | A print-and-scan of the above (200 dpi grayscale, no text layer) |
| `pleading-scan-ocr.pdf` | That scan given the app's own OCR text layer |
| `filing-mixed.pdf` | Word, another firm's template: Word's own line numbering, Century Schoolbook + Arial, footnotes, a ruled caption, a proof of service |
| `deposition-word.pdf` | Word, court-reporter style: Courier New, 25 numbered lines, one paragraph per line, then a certificate page |
| `pleading-distilled.pdf` | Ghostscript, distilling the PostScript of `pleading-word` (pdftops, then ps2pdf): the pleading with no tags, as Distiller and PostScript print drivers leave it |
| `letter-word.pdf` | Word, a two-page letter with half-inch top margin: a letterhead in three blocks on staggered baselines at the paper's edge (first page only), single-spaced paragraphs, a "Page 1 of 2" foot (`make-letter.mjs`) |
| `pleading-stamped.pdf` | pdf-lib, through the app's own tools in QA: a 28-page declaration with exhibits, Bates-stamped, watermarked CONFIDENTIAL on the diagonal and numbered "Page N of 28" in the left margin. Not rebuilt by `corpus:word`; kept as the app wrote it (`stamped.test.ts`) |
| `contents-word.pdf` | Word, plain letter paper: a table of contents and of authorities across leader dots, a heading a tab from its number, three blanks to sign drawn as rules (`make-contents.mjs`) |

`flow.test.ts` proves the page flow in real Word on both pleadings: the file
holds no page break, a sentence typed into a paragraph moves the text after
it through the page turns without adding a page or leaving one nearly empty,
a sentence deleted closes it up, and the line numbers stay where they are.
No word the page draws may be **cut off** by a line box or a table row
(`battery-clip.ts`: ink through the middle of its letters and none at their
feet, or the reverse).

Besides words and baselines the suite counts two things no word count can
miss, on every fixture (`battery-rules.ts`): each **blank to sign** the source
drew as a rule (after "By:", over a printed name) must still be drawn in
Word's page, and there must be as many **rows of leader dots**.

Sample briefs kept privately (typed filings, orders, scans) are graded the
same way from a folder OUTSIDE the repository:
`WORD_PRIVATE_CORPUS=<folder> npm run test:word -- private-corpus` writes
`<folder>/report/SUMMARY.md` and the evidence beside it. They name real
parties and never enter the public repository. The summary counts line
numbers off THEIR LINES (against the page's own text, `numbersOffLines` in
`compare.ts`) and, in brackets, off the paper: on a scan the second is mostly
the scanner's wobble, which the export deliberately does not copy.

`WORD_DUMP=<pdf> npm run test:word -- dump-layout` writes what the pipeline
sees on each page (`qa/output/word-export/<name>.layout.json`, or under
`WORD_DUMP_OUT=<dir>`) and, with `WORD_DUMP_TEXT=1`, the export's paragraphs
as text. `WORD_PARAS=<pdf> [WORD_PARAS_PAGES=9,10] npm run test:word --
dump-paragraphs` prints what the exporter DECIDED for each page: every
paragraph's alignment, indents, pitch, space above and first words.

`node qa/word-export-proof.mjs [pdf] [out.docx]` drives the BUILT app
(`npm run build` first, with a display) through a real export from the Export
panel, for the parts the suite cannot see.

Run `LP_NUM_THREADS=2 xvfb-run -a -s "-screen 0 1400x1000x24" npm run word:gate`
after building, before every release. The gate exports the pleading and picture
fixtures through one built app and checks the saved Word packages. It compares
editable word counts and picture counts, and holds every picture to three
things: the decoded pixels of its source, the bytes the same app writes for that
picture alone, and the bytes 0.10.2 wrote (`qa/word-export/released-pictures.json`).
That goes for `pictures-hidden.pdf` too: a picture the page covers or cuts off
still goes into Word whole. `npm run word:gate -- --next` checks the rule planned
for the next release, that only what the page shows goes in, and fails until then. A two-page
searchable scan also checks the count and length of its caption rules, table
borders and underlines, with and without an overlaid filing mark. The bare scan uses a
separate OCR-panel run as its text reference and needs Tesseract. The gate needs
no Word and exits non-zero on any failed check. Rebuild the picture fixtures
with `node qa/word-export/make-pictures.mjs` and the ruled scan with
`node qa/word-export/make-scan-lines.mjs` (requires poppler).

### Rebuilding the corpus

`npm run corpus:word` needs Word, poppler and Tesseract, plus the pleading
template `pleading-word` is filled from (`qa/word-export/fill-pleading-template.py`):
Legion's California template is not part of this repository, so point
`LEGION_CA_TEMPLATE` at a 28-line pleading `.docx` that has the `{{...}}`
fields and paragraph styles the script names. The other documents are built from scratch
(`make-filing.mjs`, `make-deposition.mjs`, `make-contents.mjs`); the scan and its OCR'd twin are
made from `pleading-word`. Every party, address, bar number and case number is
invented, and must stay so. Traps met while building it:

- The render script asks Word for bookmarks from the heading styles on every
  print. An outline changes what the edit and removal checks find in
  `pleading-word`, so the corpus keeps that print WITHOUT its outline (the
  builder takes it off) and keeps the print as it came, beside it, as
  `pleading-word-bookmarks.pdf`: not graded here, but Edit text and Cover and
  retype are tested on it (`core/edit/word-copies.word.test.ts`). Both come
  from one run of the generator, so they never disagree about the text.
- The `docx` package defaults to A4: set Letter in every generator.
- pdftotext's glyph boxes differ between two subsets of the same font (yMax
  off by 1–2 pt): measure baselines with pdf.js, never yMax.
- A `.gitignore` directory rule cannot be negated for a subfolder; the corpus
  is kept with `qa/fixtures/*` + `!qa/fixtures/word-export/`.
- Tesseract's per-word boxes put "dog" and "dot" on different baselines: use
  the hOCR line's `baseline` and `x_size`, and a digit's own box bottom.

## Files

| File | What it owns |
| --- | --- |
| `shared/layout-model.ts` | `PageLayout`: runs (with their tagged block), fonts, images, rules — the contract between renderer and core |
| `src/lib/layout/op-walk.ts` | Operator-list walk: colour, render mode, images through the CTM, rules |
| `src/lib/layout/struct-tags.ts` | The tagged PDF's paragraphs, per text item |
| `src/lib/layout/efiling-stamp.ts` | The court's e-filing stamp block |
| `src/lib/layout/extract-page-layout.ts`, `page-origin.ts` | pdfjs page → `PageLayout`, measured from the page's own corner |
| `src/lib/layout/node-pipeline.testkit.ts` | The pipeline under Node, for the fixture test and the fidelity suite |
| `electron/services/export/docx-exporter.ts` | Scans recognised, pages → layouts → docx → file, with progress |
| `electron/services/export/export-plan.ts`, `plan-layouts.ts`, `scan-pages.ts` | The pre-export plan and the layouts it remembers; scan notes and the kept / left-out receipt |
| `core/export/pleading.ts`, `docx-pleading.ts` | The grid read off the numbers; the header table and margins |
| `core/export/pleading-pages.ts` | A pleading section's pages made ready for one header of numbers: scans onto one grid, the last line under number 28 back in the body |
| `src/lib/layout/scan-rules.ts`, `scan-ink.ts`, `scan-rule-placement.ts` | A scan's rules found in its ink, and set on the page |
| `core/export/recognized-pages.ts`, `recognized-fit.ts` | A scan's recognised text made ready to be set as type: sizes, baselines, stray numbers, a caption's ")" column; lines that fit |
| `core/export/lines.ts`, `line-cells.ts`, `underline.ts`, `paragraphs.ts`, `page-paragraphs.ts` | Runs → lines (cells, underlines) → paragraphs → settled page |
| `core/export/docx-section.ts`, `docx-footer.ts`, `margin-slug.ts` | Page setup, running head and foot, the slug in the margin |
| `core/export/page-numbering.ts`, `first-page-foot.ts`, `recognized-foot.ts`, `footer-rule.ts` | Stretches of numbering (roman, restarts), the first page's own foot, a scan's clearest foot, the footer's rule |
| `core/export/footnotes.ts`, `docx-footnotes.ts` | Footnotes found under their rule; Word footnotes, the mark's style, the separator |
| `src/lib/layout/checkbox-runs.ts` (+ `op-walk.ts`) | Drawn checkboxes as ☐ / ☒ on their lines |
| `src/lib/layout/wide-spaces.ts`, `text-pen.ts` | Two spaces where two were typed, read off the show-text operators; the pen followed across moves |
| `src/lib/layout/ink-regions.ts`, `region-raster.ts` | Handwriting on a typed page: its invisible reading dropped, its patch of page drawn as a picture |
| `core/export/list-marker.ts`, `wrap-ceiling.ts` | The tab after a paragraph number; how wide a paragraph may be before a first word climbs |
| `core/export/run-scale.ts`, `standard-widths.ts` | Character scaling for text set narrower than Word's face; the standard faces' widths, one door |
| `core/export/nameless-faces.ts` | A printer driver's nameless fonts ("CIDFont+F1") told by the widths of their runs |
| `core/export/justify-mode.ts` | Whether the document's justified lines were only ever stretched: Word's older justification (compatibility mode 14) |
| `core/export/clean-text.ts`, `content-check.ts` | Characters a Word file cannot hold, taken out and counted; the pages' letters looked for in the packed file |
| `core/export/contents-numbers.ts` | A contents page's page numbers given back to the body |
| `core/export/rule-leaders.ts`, `shared-columns.ts` | A blank to sign rebuilt as an underscore-led tab; a column the page's lines share |
| `core/export/page-flow.ts`, `section-body.ts`, `page-fit.ts` | Pages that run on: where Word turns the page by itself, the paragraph the page cut joined; a section's body; a page's gaps given back when it overruns |
| `core/export/watermark-note.ts` | The receipt's line for a watermark left out |
| `core/export/overlay-stamps.ts` | A clerk's overlays, the filing banner, type laid over a scan's margin |
| `core/export/alignment.ts` | Centred, flush right, justified or flush left, read off a paragraph's lines |
| `src/features/select-copy/band-furniture.ts` (+ `page-classifier.ts`) | What makes text at the paper's edge a running head or foot: repetition, or a running foot's form |
| `core/export/auto-spacing.ts`, `overlaps.ts`, `page-boxes.ts` | Paragraphs on Word's multiple line spacing; line boxes that never overlap; where a box sits |
| `core/export/tables.ts`, `table-grid.ts`, `caption-box.ts`, `docx-table.ts`, `cell-fit.ts` | Ruled tables; the caption box drawn as an L; a scan's cell held inside its row |
| `core/export/images.ts`, `docx-image.ts`, `scan-appendix.ts` | Pictures and scans |
| `core/export/docx-section.ts`, `docx-paragraph.ts`, `build-docx.ts` | Sections, headers, footers, runs; the front door |
| `qa/word-export/*` | The corpus generators, the Word render wrapper, the comparer, the suites |
| `qa/word-export/battery*.ts`, `battery-report.py`, `render-cache.ts` | The battery for a private folder of filings: the rubric, the two editing probes, blanks and leaders, words cut off, the table |
