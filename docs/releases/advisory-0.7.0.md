# Security advisory: Legion PDF 0.7.0 and earlier

**Affected:** Legion PDF 0.7.0 and 0.3.0, the earlier public releases. **Fixed in:** 0.10.0.
Below, "0.7.0" stands for both.

## What happened

In some files, content that 0.7.0 was asked to remove stayed inside the saved PDF. It did not
show on the page, so the saved file looked right, but anyone who opened the file with ordinary
PDF tools could get it back. We found this by examining saved files the way a forensic expert
would.

## When it could happen

- **Redact.** The redacted page itself was rebuilt correctly, as a picture with the marked words
  blacked out. But the original, unredacted content could also stay in the file:
  - when the PDF was made by a program whose pages share one set of pictures, fonts and drawings
    (LibreOffice is a common one), the original page's pictures and text could stay behind with
    the pages you kept;
  - when a page you kept had a link to the redacted page (a table of contents or an index, for
    example), the original page was copied into the file, text and all.

  Search could also miss some copies of a term (an accented spelling such as "José" for "Jose",
  or a term broken across two lines or two columns), in some fonts a mark could sit slightly
  beside the word and leave its last letters readable, and a term in the file name stayed in the
  redacted copy's name.
- **Delete pages, Extract and Split** (and **Insert** when only some pages of the other file
  went in). In the same two situations – shared pictures and fonts, or a link from a kept page
  to a removed one – the removed pages' content stayed in the saved file. Comments and form
  answers of a removed page could also stay when they were linked to a page you kept (a reply to
  a comment, or one form field that appears on two pages).
- **Remove hidden data.** It removed only the document properties, the XMP metadata, private data
  stored on pages and attached files. Hidden layers, invisible or white text, text outside the
  page, comments, bookmarks, alt text, link addresses and unused fonts stayed. In a file that
  another program had saved more than once by adding its changes to the end, leftovers of the
  earlier versions stayed too.

Files you only viewed, filled in, signed or stamped with 0.7.0 are not affected.

## What to do

1. Install [Legion PDF 0.10.0](https://github.com/CasusBelli1337/legion-pdf/releases/tag/v0.10.0).
   0.7.0 cannot update itself: run the 0.10.0 installer over it once. The settings, recent files
   and saved signatures of 0.7.0 carry over. From 0.10.0 on, updates are offered in the program.
2. If you used 0.7.0 to redact a file, delete, extract or split its pages, or remove hidden data
   from it, open your saved original in 0.10.0 and do that again before relying on the result.
3. If a copy made with 0.7.0 has already been sent, filed or produced, decide whether it needs
   attention as you would for any inadvertent disclosure.

What 0.10.0 changed is described in its [release notes](0.10.0.md). To report a security problem,
see [SECURITY.md](../../SECURITY.md).
