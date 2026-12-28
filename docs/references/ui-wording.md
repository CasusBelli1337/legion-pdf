# The words the app shows

Legion PDF is read by litigation attorneys, not developers. Every label,
tooltip, receipt, notice and error follows these rules. `shared/ui-wording.test.ts`
holds the ones a machine can check; the rest are for the person writing the words.

## Tone

- Plain English, said once. Tell the attorney what happened and what to do next.
- No blame: never "invalid", "illegal", "you must", "you failed to". Say what is
  true ("There is no page 42: this document has pages 1 through 40").
- No exclamation marks. No emojis.
- A spaced en dash (" – ") joins two thoughts. Never an em dash, and never a hyphen
  used as a dash. Three dots are the one character "…".
- Examples and fixtures use fictional names only (Ashford, Vanterpool & Ashe): the
  repository is public.
- No developer words: not XObject, stream, IPC, render or renderer, raster or
  rasterize, glyph, annotation, payload. Say what the attorney sees – "picture",
  "page", "markup", "comment", "photographed" (what Redact does to a page).
  "Metadata" is fine once it has been glossed ("author, dates and other hidden
  information").

## One verb for each kind of taking-away

| Verb | Means | Examples |
| ---- | ----- | -------- |
| **Delete** | destroy something the attorney made here | Delete pages, Delete this comment, Delete the mark on page 2, Delete the signature on page 4, Delete the bookmark, Delete from your library |
| **Remove** | take something out of a file or off a list; the thing itself is not the attorney's own work | Remove hidden information, Remove the comments that quote these terms, Remove a file from the Combine list, Remove from this list (Recent files), Remove a signer |
| **Clear** | empty a whole list, history or form at once | Clear recent files, Clear the list, Clear form |

## Capitals, names, numbers and dates

- Sentence case everywhere: buttons, menu items, tabs, dialog titles, headings
  ("Fit width", "Go to page…", "Export a fillable copy"). Capitals only for names:
  Legion PDF, Centurion, Bates, Word, Windows, Acrobat, OCR, California Rules of Court,
  and "Save As", the command every Windows program calls by that name.
- A tool is called by its All tools name (`src/app/tool-catalog.ts`); a narrow
  place may use its `short` name, which only leaves words out.
- Counts carry thousands separators: `countOf(1204, 'page')` → "1,204 pages",
  `digits(1204)` → "1,204" (`shared/plural.ts`). Page numbers used as names
  ("page 1204") do not.
- Dates read "Dec 11, 2026", with the time "Dec 11, 2026, 3:05 PM"
  (`plainDate` / `plainDateTime`, `shared/plain-date.ts`); never the computer's
  own regional format, where "12/11/2026" means two different days to two readers.
  Document properties adds the time zone ("Dec 11, 2026, 3:04 PM PST").
- An ellipsis ("…") ends a menu item that asks a question before it acts.
