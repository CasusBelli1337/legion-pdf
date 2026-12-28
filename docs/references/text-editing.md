# core/edit — editing the text a page already has

## What it does

"Edit text" lets the attorney click a paragraph and retype it. The paragraph is
handed to the editor as running text. What comes back is matched, word for
word, against what the page has, and only the LINES whose words changed are
rewritten: their glyphs are deleted from the page's own drawing instructions
and drawn back in the paragraph's frame — same edges, same baselines, every
word in the face, size, colour and rise it had. Fixing a typo on the last line
of a twelve-line paragraph touches one line.

A word the document's font cannot spell is set in the closest built-in face,
that word only, and the receipt names the characters that forced it. An edit
with nowhere to go — text below, a table cell beside, the page edge — is
refused before a byte changes, in plain words, with how many characters too
long it is.

Whiteout removal (`docs/references/content-stream-editing.md`) was the seed;
everything there still holds — the walker, the rewrite rules.

## Data flow

```
edit:inspect(docId, { page, at })
  └─ readPageText(document, page)
       ├─ resourcesOf / fontCodecsOf        widths for placement, codecs for meaning
       ├─ joinStreams + scanText            every glyph placed: font, colour, mode, clip, MCID
       ├─ paragraphTagsOf                   MCID → the paragraph-level structure element
       └─ placedGlyphs                      flattened, in user space, tagged
  └─ findBlock(pageText, at)
       ├─ refuse: mode-3 text, form XObjects
       ├─ groupLines                        by baseline; gutters and column starts cut cells apart
       ├─ paragraphAround                   tags first; else table rows, labels, the typesetter's rule
       ├─ tokensOfLines                     the paragraph's words, each with its own glyphs
       └─ TextEditBlock                     text (running), lines, font, leading, alignment, angle

edit:blocks(docId, page)                   every paragraph inspect would open, in ONE page read
  └─ readPageText → listBlocks             same walk a click uses; pleading line numbers left out

edit:replaceText(docId, { page, block, text, dryRun? })
  └─ planEdit
       ├─ findAgain                         the block must still read as it did
       ├─ planTokens                        typed words matched to old words (LCS); style borrowed
       ├─ dressTokens                       kept glyphs keep their codes; new letters are encoded,
       │                                    or fall to a built-in face word by word
       ├─ layoutTokens                      greedy wrap; lines above the first change keep their
       │                                    breaks; tab stops kept
       ├─ rowsOf                            which laid rows ARE old lines (kept, untouched)
       └─ refuseWithoutRoom                 every changed row against all other text, clips, page
  └─ (dryRun → detail only)
  └─ removalOf                             editRemoving per show op, changed lines only
                                            (+ invisible text lying under them)
  └─ drawPlan → placeInStream | appendToPage
  └─ finish                                save, page count proven
  └─ prove                                 reload: syntax, survivors, count, read-back
```

## Files

| File                 | What it owns                                                                 |
| -------------------- | ---------------------------------------------------------------------------- |
| `text-state.ts`      | Graphics/text state and the operators that set it, incl. the clipping path.   |
| `text-runs.ts`       | The walker: show ops with font, colour, mode, MCID, and the state before each. |
| `structure.ts`       | The structure tree: which paragraph-level element each MCID is filed under.   |
| `cmap-parse.ts`      | `/ToUnicode` CMaps (bfchar, bfrange, arrays, surrogates).                      |
| `encodings.ts`       | WinAnsi (explicit 0x80–0x9F), MacRoman, Standard; `/Differences`.             |
| `glyph-names.ts`     | The Adobe Glyph List slice a legal document reaches for; `uniXXXX`.           |
| `truetype-glyphs.ts` | `head`/`maxp`/`loca`/`cmap`: does this embedded program have an outline?      |
| `font-codec.ts`      | Decode codes → text, encode text → codes, with missing characters by name.    |
| `text-lines.ts`      | Frame math; glyphs → lines; gutters and column starts.                        |
| `paragraphs.ts`      | Lines → paragraphs; alignment; leading; pleading line numbers.                |
| `words.ts`           | A paragraph as tokens that remember their glyphs; matching typed to old.      |
| `set-tokens.ts`      | Giving each token its codes and widths; the built-in fallback, per word.      |
| `text-layout.ts`     | Wrapping and alignment; kept leading rows; tab stops.                         |
| `plan-edit.ts`       | Find the paragraph again; measure; which rows change.                         |
| `plan-room.ts`       | Refusals: no room below, beside, or on the page.                              |
| `emit-text.ts`       | Changed rows → runs (`TJ`s) → operators.                                      |
| `place-text.ts`      | In place in the content stream when safe; else a stream at the end.           |
| `prove-edit.ts`      | The proof on the saved bytes.                                                 |
| `inspect-text.ts`    | `edit:inspect`; reading a page; the refusals for scans and forms.             |
| `list-blocks.ts`     | `edit:blocks`.                                                                |
| `replace-text.ts`    | `edit:replaceText`: orchestration and the in-place → appended fallback.       |
| `copy-ops.ts`, `word-copies.ts` | The old words outside the page (below); `edit:setCopies`.          |
| `copy-holders.ts`, `copy-destinations.ts` | Bookmarks, destinations, link and field tooltips; renaming a destination with its links. |
| `copy-match.ts`, `copy-phrases.ts`, `covered-words.ts`, `copy-notes.ts` | Folded whole-word matching; the words an edit took away; the words under a cover; the receipt's sentences. |

Renderer. The text tools (Edit text, Add text, Cover and retype) live in
`src/features/stamps/text-tools-host.tsx` (`<TextToolsHost />`, mounted once in
`App.tsx`), NOT in a dock panel — so Edit works with every side panel shut and
the document at full width. Which tool is armed is one zustand store,
`src/features/stamps/panel-request.ts` (`requestTextTool`, `disarmTextTool`,
`useArmedTextTool`). Then `src/features/text/`: `use-block-editing.ts` (open /
dry run / commit), `use-edit-outlines.ts` + `edit-outlines.tsx` (the grey
dashed boxes), `block-editor.tsx` + `block-editor-layout.ts` (the surface over
the paragraph), `edit-notes.ts` (every sentence the attorney reads).

## The old words outside the page (bookmarks, destinations, tooltips)

A document can say a page's words in four more places than its drawn text: a
bookmark's title, a named destination's name, a link's tooltip (`/Contents`)
and a form field's tooltip (`/TU`). Word writes its headings into bookmarks,
so an edited or covered heading could still be read in the Bookmarks pane (the
red team found it on `qa/fixtures/word-export/pleading-word-bookmarks.pdf`,
the corpus pleading printed with Word's heading bookmarks on).

After Edit text and after Cover and retype, the copies that point at or sit on
that page are searched for the words taken away: folded as search folds them
(`shared/text-fold.ts`), blanks read as one, whole words only, and the whole
old phrase (an edit's word-by-word difference; one phrase per covered line).

- **Edit text, a bookmark that said EXACTLY the old paragraph** (a heading)
  follows it: its title becomes the new heading in the same step, and the
  receipt says "The bookmark “…” was updated to match."
- **Everything else is never changed silently.** The receipt names it ("A
  bookmark still says “…”", "The covered words are still in the bookmark
  “…”") and a strip above the footer (`src/features/copies/`) offers
  **Update it** / **Leave it** after an edit, **Remove from the bookmark** /
  **Open Bookmarks** after a cover.
- Taking an offer goes through `edit:setCopies`, which refuses a copy that no
  longer says what was offered and proves the saved file. While the edit or
  cover is still the latest change the fix joins its Undo step
  (`DocStore.setBytes(…, joinMark)`), so one Undo takes back both; an undo or
  redo retires the offer.
- A bookmark left with no words names its page ("Page 1"); a destination is
  renamed everywhere it is used, so links keep working.

## Decisions worth knowing

**A paragraph is running text.** `TextEditBlock.text` is the paragraph's words
joined by spaces (a word hyphenated across two lines is glued back), because
where a line ends is the layout's business. The editor used to be seeded with
the lines joined by `\n` and the engine honoured each one: one added word
pushed a line's last word onto a line of its own, the paragraph grew a line per
edit, and most real edits were refused for lack of room. A `\n` in what comes
back now means the attorney pressed Enter.

**A line whose words did not change is not touched.** Typed tokens are matched
to the page's tokens by longest common subsequence. Lines above the first
change keep their breaks exactly (`fixedRows`); below it the wrap is greedy; a
laid row that holds exactly the tokens of the old line at that position is
"kept" — neither removed nor drawn. This is what preserves kerning, justification
and mixed faces everywhere the attorney did not type.

**Style travels with the word.** Each token keeps its glyphs (font, size,
colour, rise). An unchanged token on a re-set line is drawn from the very codes
the page had — no font has to be able to spell it again, so a paragraph in a
font that cannot be reused is still editable in that font wherever it did not
change. A changed word keeps the glyphs of the letters it still begins and ends
with ("requires.¹" → "required.¹" keeps the raised mark) and borrows the main
style of the word it replaced for the rest; added words dress like the word
before them. Underlines are drawn lines, not text: they stay where they were.

**A size is what is drawn, not the `Tf` operand.** Word's own export writes
`/F1 12 Tf` under a unit matrix. Acrobat PDFMaker writes `/TT0 1 Tf` and puts
the 12 in `Tm`; printer drivers ("Microsoft Print to PDF") write `/F1 100 Tf`
under a `0.12 … cm`. `placedGlyphs` multiplies the operand, and every advance,
by the show matrix's own scale (`drawnScale`). Reading the operand as points
opened the editor at 1pt on one kind of file and 100pt on the other.

**A line's baseline is where ITS ink stands.** Rows are gathered within a
tolerance, and a pleading's line numbers rarely sit exactly on the baseline of
the text beside them. Taking the row's baseline for the text's moved re-set
lines by a few points.

**Paragraphs: the file's word first, geometry second.** A tagged file files
every piece of text under a structure element. Which marked-content ids make a
paragraph differs by writer (Word: one id per paragraph; LibreOffice: one per
LINE, all under one `/P`), so `structure.ts` resolves each id to its
block-level element and lines join only within one. Untagged: two lines that
each have a neighbour on their baseline are table rows; a line with a list
label to its left ("2.", "Q.", a bullet) starts an item; below a paragraph's
first line every line shares an edge; and the typesetter's rule — if the next
line's first word would have fitted, the line ended on purpose.

**Cells and labels.** Along one baseline, text is cut at a gap of 1.6 sizes, at
a change of structure element, or — however small the gap — where the next word
begins exactly at a column that a nearby row also begins. Gaps are measured ink
to ink (Word ends every cell with a space). A tab inside a paragraph is not a
cut: the word after it remembers its stop (`tab`) and keeps it when the line is
re-set.

**The measure.** A multi-line paragraph is wrapped to its own widest line. A
single line may run to the edge of its column, and is re-centred or kept flush
right when that is how it sat. Everything stops half a size short of text
standing beside it.

**New words go where the old ones stood.** `place-text.ts` splices the new
operators in front of the first rewritten show, inside the same text object and
marked content, with the transform undone in `Tm`, and then puts back exactly
what it borrowed: face and size, `Tc`/`Tw`/`Tz`/`Ts`/`Tr`, the line matrix, and
the pen (a `TJ` number). So text extracted in stream order still reads in
order, and the new words keep the paragraph's tag. Where that is not safe — the
clipping path in force would cut the new line, the colour would have to change
inside the object, the transform cannot be inverted — or should the in-place
rewrite fail its proof, the words are drawn in a stream of their own at the end
of the page (`ReplaceTextDetail.inReadingOrder` is then false).

**The proof is glyph by glyph, on the saved bytes.** (1) The rewritten stream
uses no operator the page did not use and the edit does not write — splicing
once glued `Tf` and `0` into `Tf0`, which this lenient walker forgave and
poppler did not. (2) Every glyph the edit was to leave alone is still there:
same font, same code, same place within 0.3pt. (3) The glyphs left over are
exactly as many as were drawn, and (4) they read back as what was typed. A
rewrite that fails any of these is thrown away.

**Invisible text under a re-set line goes with it.** A page that was run
through text recognition although it had real text carries each line twice;
the hidden copy would keep saying the old words.

**`q`/`Q` carry the whole text state.** Face, size, spacing, colour, render
mode and the clipping path are graphics state. PDFMaker sets a bold heading
inside `q … Q`; restoring only the transform read the rest of the page as bold.

**An instruction may straddle two content streams.** Streams are cut between
tokens, not between instructions. The rewrite goes where the instruction
begins; later streams give up the tail of the old one.

**The cursor stays where the attorney put it.** The typed text is held beside
the textarea (`useTypedText`) and only reported to the host. The cursor starts
under the click (`document.caretPositionFromPoint`).

## Known limits

- **The page does not reflow.** A paragraph that needs another line where text
  already stands is refused. On double-spaced pleading paper that is every
  paragraph but the last on the page. (Pushing the rest of the page down is the
  obvious next step and is not built: it has to move rules, images and clips
  with the text, leave line numbers and footers alone, and stop at the bottom
  margin.)
- A re-set line is set at natural widths: the writer's kerning (`TJ` numbers),
  character spacing (`Tc`) and horizontal scaling (`Tz`) are not reproduced on
  the lines that change. Lines that do not change keep theirs.
- An untagged table whose cells wrap side by side is read one LINE per block
  (two lines with neighbours are taken for two rows): each edits on its own.
- A table cell or heading that runs over a ruled line is not seen: only text,
  the clipping path and the page edge are checked for room.
- Text drawn through a form XObject, and invisible OCR text over a scan, are
  refused with a plain-English message pointing at Cover and retype.
- A Type0 font whose encoding is not Identity-H/V cannot spell new words.
- On a page with `/Rotate`, outlines are drawn as upright boxes around the text.
- On screen the paragraph is shown in a stand-in face, so its line breaks while
  typing can differ from the breaks that are saved.

## Fixtures and measurement

- `qa/fixtures/word-letter.pdf` — a letter Word wrote from
  `qa/make-word-letter.mjs`: subset TrueType with WinAnsi and no ToUnicode, a
  CID face for curly quotes. `replace-text.word.test.ts`.
- `qa/fixtures/edit-memo-{word,print,libreoffice}.pdf` — one fictional memo
  (`qa/make-edit-memo.mjs`: title, tabs, justified and double-spaced text, a
  footnote, a table, lists, small print) as Word's "Save as PDF", "Microsoft
  Print to PDF", and LibreOffice wrote it. `real-producers.test.ts`. They are
  tracked on purpose (`.gitignore` excepts them): CI cannot run Word.
- `qa/edit-survey.ts` (`bash qa/edit-survey.sh out.json file.pdf [maxPages]`)
  tries three edits on every outlined paragraph of a document — swap a word,
  add a clause, cut a clause — and tallies done / refused (by reason) /
  damaged. Damage is judged by a second reader: poppler must rasterise the
  result without complaint, no ink outside the paragraph may be lost, and no
  two lines may newly print over each other. Run it on real filings from
  outside the repo and never write its output into the repo.
