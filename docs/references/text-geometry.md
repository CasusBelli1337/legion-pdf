# Where the letters are: Find, search-and-redact and selection boxes

One service answers "where is each character of this page's text" for an open
document: `src/lib/glyphs/document-text.ts` (`documentTextOf(pdfjsDocument)`).
Find highlights, search-and-redact marks and the selection menu's Redact,
Highlight and Comment all take their boxes from it, so they cannot disagree.

Page boundaries and rotation follow [the visible page](../ARCHITECTURE.md#visible-page-seamvisible-frame) for both placement and the saved redaction proof.

## How a box is made

1. `glyph-walk.ts` walks pdfjs' operator list for the page and places every
   glyph the way pdfjs' own canvas does: the glyph's own advance width, character
   and word spacing, horizontal scaling, `TJ` kerning, rise, the text matrix, the
   page transform, and the matrix of any form XObject the text sits in. A glyph's
   box runs from its descender to its ascender. A ligature is one glyph.
2. `page-text-map.ts` ties each character of pdfjs' text items (the same items
   the text layer is built from, same indices) to the glyph that draws it. Both
   lists are in content-stream order; a run is only tied when its first and last
   glyph sit inside the run's own box.
3. `char-quads.ts` turns a stretch of characters into boxes: the union of whole
   glyph cells, one box per baseline.

What is never done: sharing a run's width evenly among its characters. That
estimate put a redaction mark beside the word it had found (red team R2-C3).

When the glyphs of a run cannot be tied (right-to-left text, a font pdfjs could
not read), the WHOLE run is boxed and the hit is counted as approximate.
Vertical writing is refused: the hit is counted as unplaced and gets no box.
`findMatchesOnPage(items, query, page, start)` called WITHOUT a glyph map boxes
whole runs for the same reason.

## Matching

`shared/text-fold.ts` gives the page and the typed term one spelling: quotes,
dashes and blanks made plain, ligatures split, soft hyphens and zero-width marks
dropped, lowercase. `page-search-text.ts` lays the page out for searching: a
line break is a blank; a break after a hyphen is also read as nothing
("self-employed") and as a split word ("Halverson"); a letter-spaced heading is
also read as the word it is; overlapping instances are all found.

Accents are dropped on both sides ("Jose Munoz" finds "José Muñoz" and the
reverse) and full-width letters become the plain ones. pdfjs writes the gutter
between two columns as one very wide blank; that is read as a break.

A term whose first words end a line and whose rest start another is also looked
for by where the lines sit (`continued.ts`): the line just below in the same
column is one hit, even when the file draws a line of the other column in
between. The next column, or the next page, is only OFFERED ("runs on into the
next column", "continues on the next page").

## Hidden text

Redaction's search reads everything the file draws, which costs the page's
operator list for every page (Find reads pdfjs' text alone). A hit is flagged
`hidden` on its `TextMatch`, and labelled "hidden text" in the marks list, when
every letter of it is invisible text with no picture under it, painted white,
drawn off the page, or covered by a picture drawn after it. Invisible text OVER
a picture is a scan's recognized words and is not hidden. Text off the page is
not in pdfjs' text at all: `mapPageText` adds it as runs of its own after
pdfjs' items. White text on a dark band is also flagged; that is a known
over-call.

A page whose text does not come out as letters (private-use or control codes:
fonts that do not say which letter a glyph is) is named in the panel, like a
picture page.

## What redaction adds

A hit must be vouched for before anything is burned. With boxes of its own it
is found again by core/edit, or, when core/edit cannot read it, the ink speaks:
ink inside its boxes must be under the marks, and boxes that hold no ink at all
are refused (`RedactionUnprovenError`). A hit that carries NO boxes is held to
the copies of its text that its marks touch, and refused when they touch none.


- `components/viewer/document-survey.ts` (`ViewerController.surveyText`): the
  hits plus what the search could not cover – picture pages, approximate and
  unplaced hits, letters of neighbouring words a mark would swallow, and related
  places (`lib/glyphs/related.ts`: a word of the term alone, a scanner
  look-alike, a misspelling, the term without its blanks or punctuation). Related
  places are offered in the panel and never marked by themselves.
- `core/redact/coverage.ts`, before anything is burned: every marked search hit
  is located again with core/edit's own reader (no pdfjs) and each of its letters
  must lie inside the marks on that page. Otherwise the run is refused.
- `core/redact/ink-proof.ts`, on the page's raster before the burn: no ink
  inside the hit's own boxes may be outside the marks, and no ink connected to
  the hit's letters may run on past a mark along the line of text. Ink inside
  another letter's box is that letter's. Otherwise the run is refused.
- `features/redact/drawn-box-note.ts`: a hand-drawn box that takes only part of
  a word is called out in the panel. The box is not stretched.

## Proving it

- `bash qa/search-marks.sh <pdf> ...` measures, for every word on every page,
  the padded mark against the word's ink in a 300 dpi MuPDF raster, and prints
  the same numbers for the old even-split estimate. Target: zero words with ink
  outside. `node qa/make-search-fixtures.mjs` makes the hard pages (Chrome and
  LibreOffice typesetting, a turned page, spacing and scaling operators, turned
  text, a form XObject, a Type 3 font).
- `scripts/search-marks-two-readers.test.ts` runs in `npm test`: marks made from
  pdfjs' glyphs on the real-producer fixtures must pass the core/edit proof.
