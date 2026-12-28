# The render test: is it visible? Draw the page and look

Handle: `core/ops/scrub-render-*.ts`. Main-process port: `electron/services/hidden-render.ts`.

"Remove hidden information" promises that what an attorney could not see on a
page, opposing counsel cannot get out of the file. Deciding what "could not be
seen" means from the drawing instructions alone took one detector per trick
(white text, clips, covers, blank fonts, piled letters, ...) and every review
found another trick. The render test is the one rule under all of them:

> A thing on a page is visible if, and only if, taking it out changes the
> picture of the page.

## How it runs

1. **The reading of the file** (`scrub-text-show.ts` and neighbours) still
   judges every glyph and picture from the instructions. It is fast, it is the
   only judge of what drawing cannot see (below), and its verdicts are the
   starting point.
2. **Screening, 150 dpi.** Each page that has text to judge is drawn twice
   from one file: as it is, and with all of its judgeable text taken out. Where
   the two pictures differ is where text ink shows.
   - A glyph with ink on pixels no other text's box touches is **seen**.
   - A glyph with no mark anywhere in its box left no ink: a **candidate**.
   - A glyph whose marks may all be other text's (letters over letters) is
     **contested** and is tried by itself in a later round.
3. **Covered pictures and shapes.** A picture, reusable graphic or drawn shape
   that lies wholly under later paint is a candidate too. (A drawing on bare
   paper in the paper's colour is not: nothing is under anything.)
4. **Confirmation.** The candidates are taken out together and the page is
   drawn again. Only when the whole page is unchanged are they called hidden.
   A candidate whose spot changed is seen. What is still unsettled after eight
   rounds stays "could not check".
5. **Seen is not readable.** Text the reading already doubted (mostly under a
   shape, say) can show as hairlines between strips. For those pages the text
   is drawn alone, black on white, and compared with the ink that really
   shows. A glyph showing under a fifth of its ink, or sitting in a line that
   shows under half of its ink, is reported as "only slivers show" – never
   removed, never passed as visible.
6. **Proof of every removal, 300 dpi.** After the removal each changed page is
   drawn as it was and as it is, with its comments and without. If the picture
   changed, that page is put back object for object and the receipt says so
   (`scrub-put-back.test.ts` holds it to the very same objects).
7. **The print picture.** A file that has layers can show one picture on
   screen and another on paper. While a document has layers, every proof draws
   each page twice: with the layers the screen shows, and with the layers that
   print (below). Both must be unchanged. A document without layers has one
   picture and is drawn once.

Findings are kept per page (page number + a digest of its drawing
instructions) in a book filed under the document's bytes
(`scrub-render-book.ts`). Only pages where drawing changed the answer keep a
finding; the rest are recorded as looked at. Export to Word or text, Copy and
the text Centurion is shown read the same book.

## Where the pages are drawn from

A small file cut from the document (`scrub-render-sheet.ts`): the dozen pages
being judged, each twice – as it is, and with something taken out – sharing
one copy of their fonts and pictures. The whole document is never written out
again. A copied page keeps what decides how its content is drawn (resources,
boxes, rotation, layer states) and nothing that leads back into the rest of
the file (threads, structure tree, form parents).

## Layers: hidden means hidden everywhere

Handle: `core/ops/scrub-layers-readers.ts` (the readings),
`scrub-layers-state.ts` (the verdict), `scrub-layers-choice.ts` (the removal
and its drawn proof), `src/lib/print-layers.ts` (the print picture).

A layer that is off on screen can still be ON for print ("print-only notes"),
and readers do not agree on which of a layer's settings they honour. Round 6
of the red team showed the cost of judging by the screen alone: such a layer
was counted as hidden, ticked by default and removed, and poppler and
Ghostscript drew its text before and not after.

The file's layers are now read every way a reader may read them:

| Reading | A layer is off when |
| --- | --- |
| Legion PDF's screen (pdf.js, display) | the default configuration switches it off (`/OFF`, or `/BaseState /OFF` without `/ON`), or its `/Usage /View /ViewState` is `/OFF` |
| pdf.js for print | the default configuration switches it off, or `/Usage /Print /PrintState` is `/OFF` |
| A reader that ignores usage (poppler, Ghostscript) | the default configuration switches it off |
| A reader that follows `/AS` (Acrobat), for View, Print and Export | an `/AS` rule of that event names the layer and its usage for that event says `/OFF`; otherwise the default configuration |
| A reader that applies usage without an `/AS` rule | its usage for View, Print or Export says `/OFF`; otherwise the default configuration |

A membership rule (OCMD, `/VE`) is evaluated under each reading in turn.

| Verdict | Meaning | Checklist line | Default |
| --- | --- | --- | --- |
| hidden | off in every reading | Hidden layers | ticked |
| shows elsewhere | off on screen, on in some other reading | Content that shows only when printed | **unticked** |
| screen only | on screen, off in some reading that makes paper or an export | Content that shows on screen but is set not to print | **unticked** |
| visible | on in every reading | (merged into the page when layers are removed) | |

A layer that is not taken stays a working layer: its group, the rules over it
and the file's layer list are kept, because merging it into the page would make
print-only content show on screen, or screen-only content print. `/Intent` is
not consulted: no reading above switches a layer by it.

**The drawn proof of a layer removal.** Every page the removal rewrites is cut
out before and after and drawn both ways (screen layers, print layers). A
picture that changes means the reading of the file and the drawing disagree:
the whole run starts again from the same bytes without the layer lines, and the
receipt says "Removing the layers changed how page N looks on screen or in
print, so no layers were removed." The picture a line was ticked to change is
not compared on the pages that hold such content.

**The print picture** is pdf.js's screen drawing with the layer list set to
pdf.js's print states. The print *intent* itself is not used, because it also
changes which comments are drawn, and the two pictures must differ by layers
only. It is what **Print** sends since round 6 (before that Print sent the
screen's layers, so print-only notes did not print from Legion PDF and did
from every other reader).

Known limit: pdf.js does not read `/AS`. A layer that the default
configuration switches off and that an `/AS` Print rule switches on prints
from Acrobat and not from Legion PDF. The structural reading still classes it
"shows only when printed", so it is named and never removed unasked.

Text and pictures on a layer that is off on screen are treated as unseen by
Copy, Export to Word or text, and the text Centurion is shown, whether or not
the layer prints: those follow the screen.

## Faint text: likeness of colour never removes anything

The reading of the file calls text hidden only when its ink is the SAME pixel
as what is under it. Two near-whites that are not the same pixel (grey 247 of
255 on white paper) are the doubt `too-faint`:

- **No renderer** (the core called directly): the text is never removed. It is
  listed: "text almost the color of what is behind it – too faint to tell from
  the file alone if it shows".
- **Drawn and it shows** (a pale watermark): kept, and listed as "very faint
  text that does show on the page" – not as something another reader hides.
- **Drawn and it does not show** (within `UNSEEABLE_LEVELS`): removed as hidden
  text, and counted apart on the checklist and on the receipt: "Text too faint
  to see – within 2 of 255 brightness levels of what is behind it (N)". On a
  calibrated screen at large size such text can just be made out, so the
  attorney is told the kind, not only the number.

The only app route into the removal is `ops:scrubMetadata`, which always hands
in a renderer; the rule above is what any other caller of the core gets.

## The receipt describes the file as it now is

After the removals (and after "Remove this text too") the look is taken again,
and every line of the receipt comes from that look: what drawing showed to be
visible is not listed as "text nobody can see", a passage just removed is not
listed as still in the file, and when the picture changed at the attorney's
request the closing sentence says "Apart from the text you asked to be removed
on page N, the text and pictures a reader can see were not changed".

## Export

- A document of up to 100 pages (`EXPORT_LOOK_PAGES`) gets the full look
  before Export to Word or text, unasked, with the export's own progress and
  Cancel; it takes seconds. Bytes already looked at are not looked at again.
- A longer document is exported with the reading of the file alone unless
  Remove hidden information was run on it first, and the receipt says so once:
  "Hidden text was checked the quick way. For a thorough check, run Remove
  hidden information first."
- A look that cannot run does not stop an export: it goes on the quick way and
  says so.
- Copy and Centurion do not draw pages: they use the book when a look has run
  on those bytes, else the reading of the file.

## "Remove this text too"

A passage that could not be cleared is listed with its place and two things
to do about it (`scrub-text-force.ts`, `src/features/organize/hidden-spots.ts`):

- **Redact this spot** hands the box to the redaction tool as a pending mark.
  Nothing is removed until Redact is applied. Always offered.
- **Remove this text too – the page's picture may change slightly here**
  (unticked). For what other readers hide and Legion PDF draws the line reads
  "Other PDF readers will not show this, but it is in the file. Remove it?".
  When ticked, exactly the doubted glyphs (or the unseen picture) in that box
  are taken out of the page's own instructions, after the ordinary removal and
  apart from it. The page is drawn before and after and the receipt says which
  happened: the picture is identical; the picture changed on page N (with
  Show me); or the page could not be drawn, so it is not known. It is not put
  back – the attorney chose it – and Undo takes the whole run back.
- Not offered for text inside a reusable graphic: the page holds only the
  graphic's name. Redact is the way.

## Thresholds, by name

| Name | Value | Meaning |
| --- | --- | --- |
| `UNSEEABLE_LEVELS` | 2 of 255 | A pixel differing by this or less in every channel is "the same". Text one step off white is hidden; a light grey DRAFT (about 30 steps) is visible. |
| `SCREEN_DPI` / `PROOF_DPI` | 150 / 300 | Screening and proof resolution. |
| `OWN_INK` | 3 pixels | Marks on this many pixels that are a glyph's alone make it seen. |
| `GLYPH_SHARE` / `RUN_SHARE` | 0.2 / 0.5 | Below these shares of its own ink, doubted text is "slivers". |
| `PASSAGE_GLYPHS` | 3 | Fewer doubted characters than this in one instruction (a line number clipped by a box edge) are a fragment that shows, not a "slivers" passage. |
| `MAX_ROUNDS` | 8 | Rounds after screening before the rest is left open. |

Every tie goes to "visible". Nothing is removed on a threshold alone: the
proof must hold too.

## What the receipt promises

- "the pictures are identical" – only when no pixel of any changed page
  differed at all, at 300 dpi, with and without comments.
- "no difference a reader could see (at most N of 255 ...)" – when some pixel
  differed by 1 or 2 levels. The number is the largest found.
- A page whose picture changed is named and was put back unchanged.
- When pages could not be drawn (an encrypted file, no window), that is said
  and nothing is claimed.

One stated exception: text drawn at 1 pt or smaller is removed as unreadable although
its specks show; the spots of that text are left out of the comparison.

## What the render test cannot judge

These stay with the reading of the file, or are reported as "could not check":

- **Content outside the crop box** – not drawn at all.
- **Invisible text (render mode 3)** – paints nothing by definition; whether it
  is a scan's searchable text is a question about the picture under it.
- **Clipping text (render modes 4–7)** – it shapes what is painted after it.
- **Text and pictures inside a reusable graphic (form XObject)** – the page
  holds only the graphic's name. A whole graphic under later paint is judged;
  a piece of one is not.
- **Anything on a layer (optional content)** – whether it shows depends on the
  reader's layer settings and on screen versus print. The layer check decides
  ("Layers: hidden means hidden everywhere", above).
- **Text of 1 pt or smaller** – see above.
- **Legibility in general** – piled letters are a visible blot; the test sees
  the blot and the reading names the pile.
- **Comment appearances** – the page content is judged without them; text
  under a kept comment is page content and is treated as visible.
- **Pages pdf.js cannot draw** – named, judged from the file alone.

## One renderer

The app draws with pdf.js and nothing else, so "visible" means visible in
Legion PDF. Other readers can differ. Known case: text after a clip with an
empty path (`q W n`) is hidden by Acrobat-style readers and drawn by pdf.js.
The rule for every such disagreement is the conservative one: if the file's
instructions say hidden but pdf.js shows it, it is **not removed** and is
listed as "the page Legion PDF draws changes without it (other PDF readers may
not show it)". If pdf.js hides something another reader would show (a blend
mode or font it draws differently), the removal would pass the proof here; the
structural reading is the only guard for that direction, and it is why layers,
render modes and reusable graphics are not left to the drawing.

## Cost (measured 2026-12-14, built app, software drawing, 2 render threads)

| File | Pages | The look | Per page |
| --- | --- | --- | --- |
| Hidden-techniques test file | 53 | 7.7 s | 0.14 s |
| Sample text filings joined | 64 | 18.3 s | 0.29 s |
| Sample filings and scans joined (92 MB) | 631 | 64.5 s | 0.10 s |

The removal's proof adds two 300 dpi drawings per changed page (four when the
page has comments): 28 changed pages took 9.8 s.

Memory, all of the app's processes together (resident, so shared pages are
counted more than once), 631-page 92 MB file:

| | Peak |
| --- | --- |
| The file open, nothing running | 1.23 GB |
| During the look, first version (whole file rewritten per batch) | 2.35 GB |
| During the look, now | 1.53 GB |

The look itself now adds about 0.3 GB over the open file (it was 1.1 GB): a
window of 12 pages, two pictures of one page at a time, each drawn page
released in the renderer, one drawing at a time. It does not reach 0.8 GB in
total because the app already holds 1.2 GB with that file merely open – the
document's bytes in the main process, in the tab, in pdf.js, and the undo
history. That is the viewer's and the store's footprint, not the look's.

Pictures still cross from the renderer as PNG and are decoded in the main
process. Raw pixels were considered and left: a PNG is a few hundred kilobytes
where raw pixels are 8 MB (34 MB at proof size), so PNG is the smaller load on
memory, and the gain in time was not measured.

Progress is reported per page and Cancel stops between pages; nothing is
written before a run completes.
