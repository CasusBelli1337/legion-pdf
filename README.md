# Legion PDF

Legion PDF is a free, open-source PDF editor for Windows, made for litigation attorneys – an
alternative to Adobe Acrobat. It does the everyday PDF work of a litigation practice on your own
computer: Bates numbering, redaction, exhibit sets, comments, forms, text recognition and
signatures.

![A declaration on pleading paper open in Legion PDF](docs/screenshots/pleading-quick-tools.png)

## Download and install

1. Download
   [LegionPDF-Setup.exe](https://github.com/CasusBelli1337/legion-pdf/releases/latest/download/LegionPDF-Setup.exe),
   the newest version. It runs on Windows 10 or 11, 64-bit (tested on Windows 11).
2. Save your work and close Legion PDF before you run this installer.
3. Open it. Windows may show a blue screen: **"Windows protected your PC"**. This happens
   because the publisher's signature is new and has not yet built a reputation with Microsoft.
   Click **More info** and check that the publisher reads **Arthur Rothrock** (Windows writes it
   as "US, ca, San Jose, Arthur Rothrock, Arthur Rothrock"). Then click **Run anyway**. If the
   publisher reads anything else, or "Unknown publisher", do not run it.
4. The installer puts Legion PDF in your own user folder. It does not ask for an administrator.

**Updates.** About 30 seconds after it starts, and every 4 hours while it is open, Legion PDF asks
GitHub whether a newer version exists. When one does, a small yellow triangle appears in the
bottom-right corner. Click it to read what changed, then choose **Update now** or **Not now**.
Nothing downloads or installs until you say so, and it never restarts over unsaved work. An update
is installed only if it carries the same publisher's signature.

**Coming from 0.7.0?** Save your work, close Legion PDF, and run the installer over it
once. Your settings, recent files and saved signatures carry over. Please read the
[note about 0.7.0](docs/releases/advisory-0.7.0.md) if you redacted, deleted pages from or
removed hidden data from a file with it.

## What it does

### Prepare a production

- **Bates numbering** – prefix, starting number, digits and corner. Legion PDF remembers where
  each prefix ended, offers **Continue from…** the next number, and warns before numbers are
  used twice.
- **Redact** – search for a name or number and mark every copy at once, or draw a box. The
  marked content is destroyed, not covered (see below), and a report tells you what was found
  and what is left.
- **Remove hidden information** – a checklist of what the file really carries: document
  properties, comments, attached files, hidden layers, text nobody can see, content outside the
  page, bookmarks, link addresses and more.
- **Watermark**, **Page numbers**, and **Flatten markups and form fields**.

![Search-and-redact marks waiting to be applied](docs/screenshots/redact-marks-pending.png)

![Bates numbering offers to continue a production](docs/screenshots/bates-continue-from.png)

### Build an exhibit set

- **Combine files** – PDFs, Word documents, pictures and saved web pages into one PDF, with a
  bookmark at the first page of each file, named after the file. Name your files
  "Exhibit 1 – Supply Agreement" and so on, and the bookmarks identify and describe each exhibit,
  as California Rules of Court, rule 3.1110(f)(4) requires for electronic exhibits.
- **Exhibit stamps** – exhibit labels and slip sheets, and a bookmark for each exhibit if you want
  one.
- **Organize pages** – reorder, rotate, delete, extract, split, and insert pages from another
  file.

![Four files combined, with a bookmark for each](docs/screenshots/combine-bookmarks.png)

### Review

- **Highlight text** and **Add a comment**. The Comments panel lists every comment, and its
  summary exports to Word or PDF.
- **Copy from pleading paper and transcripts** leaves out the line numbers, running heads and
  Bates stamps. **Copy with cite** adds the page and line, and shows you the cite before you copy.
- Find text, page thumbnails, bookmarks, side-by-side view and print.

![Two lines selected on pleading paper, with Copy with cite in the menu](docs/screenshots/copy-with-cite.png)

![The comments panel beside a declaration](docs/screenshots/comments-summary.png)

### Fix

- **Edit text** (Ctrl+E) – click a paragraph and retype it in the document's own font and size.
- **Add or cover text** – type on the page, or cover old words and type new ones.
- **Fill in a form** – including the California Judicial Council forms that arrive locked
  against editing.
- **Recognize text (OCR)** – makes a scan searchable, on your computer. It reads as many pages at
  once as your processor and free memory allow at that moment, and runs at low priority so your
  other programs stay responsive.

![Edit text shows each paragraph it can change](docs/screenshots/edit-text-outlines.png)

### Sign and send

- **Add a signature** – your saved signature, placed on the page.
- **Request e-signatures** – sending a document out for signature is not in this version, and the
  panel says so. It asks whether you would use it, and offers two things that work on your own
  computer: add your own signature, or make a fillable PDF that you email to the signer yourself.
  If you have a Legion Sign account, enter its key there to send requests.
- **Export or convert** – Word, pictures or plain text (see Limits for what to expect from Word).

### Ask about the document

- **Centurion** is an optional AI assistant, on the bar of quick tools beside the page. It answers
  questions about the open document. It can also stamp, number, bookmark and mark text for
  redaction, and each of those steps waits for you to approve it.
- It works only with your own API key from Anthropic or OpenAI, and you choose the model.
- Before you use it on anything sensitive or privileged, ask that company for **zero data
  retention** on your account, so it does not keep what you send. Some models do not accept such an
  account; the list of models says which one to pick.

![Centurion answers a question, then asks before it numbers the pages](docs/screenshots/centurion-answer.png)

[All tools](docs/screenshots/all-tools.png) ·
[Home screen](docs/screenshots/home-recent-files.png) ·
[Redaction report](docs/screenshots/redaction-report.png) ·
[Remove hidden information](docs/screenshots/remove-hidden-information.png) ·
[About](docs/screenshots/about.png) ·
Dark theme: [pleading](docs/screenshots/dark-pleading-quick-tools.png),
[redaction report](docs/screenshots/dark-redaction-report.png) ·
[Quick start for litigators](docs/quick-start.md)

## How Legion PDF handles redaction and hidden information

**Redact.** Marks are placed from each letter's real position on the page. Before anything is
destroyed, two checks must pass: every letter of every marked copy lies inside a mark, and none
of its ink shows outside the marks. If either fails, nothing is redacted and Legion PDF says
why. Each page with a mark is then drawn as a picture, the marked areas are blacked out in that
picture, and the page is rebuilt from it; the original page's text and drawings are not carried
over. By default, text recognition then reads the blacked-out picture back, with each black area
shown to it as blank paper, so the rest of the page stays searchable; no word is written where an
area is black. Legion PDF then reopens the result, searches the whole file – page text,
comments, form fields, bookmarks, properties and attachments – and reports how many copies of
each term a reader could still find. A filled-in form field that shows a marked term stops the
redaction until a mark covers it. The redacted copy opens in a new tab; your original is not
changed. Any redacted word in the file name is replaced with "[redacted]".

**Remove hidden information.** You see a checklist of what the file holds and choose what goes.
After removing, Legion PDF draws each changed page as it was and as it is, at 300 dots per inch,
with and without its comments. If a picture changed, that page is put back exactly as it was and
the receipt says so. The receipt says "the pictures are identical" only when no pixel differed.
Anything it cannot check for certain is listed by page, with **Show me**, for you to decide.

**Saving.** A save is written in full beside your file and only then replaces it, so a crash
cannot leave half a file. Whenever Legion PDF changes a document – redacting, deleting pages,
removing hidden information, stamping, editing – it writes one clean version holding only what the
pages use: no earlier versions of the file, no leftover pieces, no pages outside the document, no
pictures or fonts a page does not draw. Each result is checked for this on its bytes, and a result
that fails the check is not kept.

**The limits of these promises.**

- "Visible" means visible in Legion PDF, which draws pages with pdf.js. Other PDF readers can
  differ. Where they might, Legion PDF errs on the side of keeping: something pdf.js shows is
  never removed as hidden.
- Some things cannot be judged by drawing the page – text outside the page's visible area, text
  inside reusable graphics, content on layers. These are decided from the file's structure, or
  named as "could not check" for you to decide.
- A redacted page becomes a picture of itself, with recognized text on it.
- Any change to a digitally signed PDF removes the digital signature, because it would no
  longer verify. The signature field stays, unsigned, and Legion PDF says so.

The release checklist includes a [release proof](docs/references/release-proof.md): five
fictional documents are redacted, cleaned and Bates-stamped through the built program, and the
saved files are then taken apart with other PDF tools to look for anything left behind. How
"hidden" is decided is in [docs/references/render-test.md](docs/references/render-test.md).

## Limits

- Windows 10 or 11, 64-bit. There is no Mac or mobile version, and no version made for ARM
  computers.
- **Edit text** works one paragraph at a time and does not reflow the page. An edit that needs
  another line where text already stands is refused (on double-spaced pleading paper, that is
  every paragraph but the last on a page). It cannot edit a scanned page. **Add or cover text**
  works in both cases.
- Pages are drawn by pdf.js. A few files look slightly different in other PDF readers.
- A PDF that needs a password to open cannot be opened yet.
- Without Microsoft Word installed, Word documents (.docx) go through a built-in converter that
  keeps the text, headings, lists, tables and pictures but not Word's exact page breaks, fonts or
  pleading line numbers.
- **Exporting to Word** rebuilds the document, so check the result against the PDF. On most typed
  pleadings the text runs on from page to page as it does in a document typed in Word. A page break
  stays where a page ends short (a caption or signature page, for example) or ends in footnotes, and
  on everything that is not typed pleading paper. Page counts and line positions can shift. Scans
  come out looser, because their words come from text recognition. Court forms and condensed
  transcripts are not good candidates. Bates numbers, court filing stamps and watermarks are left
  out. When it finishes, the program lists what it kept and what it left out.
- **Remove hidden information** draws every page it changes, so a long file takes a while. It
  shows its progress and can be canceled.
- **Centurion** needs your own API key from Anthropic or OpenAI, and sends the text of the pages
  you choose to the company whose model you picked each time you ask a question.
- **Send feedback** saves your note on your computer; this version has nowhere to send it yet.

## Privacy

Your documents stay on your computer unless you send them. Legion PDF has no account, does not
track how you use it, and does not report crashes. One thing happens on its own: the update check
described above, which carries nothing from your documents. Everything else happens only when you
take a step – asking Centurion a question (your question and page text go to Anthropic or OpenAI, whichever
model you picked, under your key), requesting e-signatures with a Legion Sign account (the whole PDF goes to the signing service), or clicking a link
(it opens in your browser). **Send feedback** sends nothing in this version. Opening a saved web
page fetches nothing from the internet, with one known gap: the page can make your computer look
up a web address's name. The full list, with what leaves, when, to whom and how to stop it, is in
[docs/PRIVACY.md](docs/PRIVACY.md), and in the program under **Privacy** at the foot of All tools.

## Free and open source

Legion PDF is free and licensed under the [GNU Affero General Public License, version 3](LICENSE):
you may use it for any purpose, and read, change and share its code. If you give others a changed
version, or let them use one over a network, you must offer them its source code under the same
license.

The source code is this repository. The software Legion PDF includes, and its licenses, are listed
in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt), which is also installed with the program
(**Licenses** at the foot of All tools).

## Reporting a problem

- **Bugs and requests:** open an issue on
  [GitHub](https://github.com/CasusBelli1337/legion-pdf/issues/new/choose). **Never attach a client
  document** – a made-up PDF that shows the same problem is enough.
- **In the program:** **Send feedback** (at the foot of All tools, or F8) saves your note on your
  computer. This version cannot send it yet, so please use GitHub for now.
- **Security problems:** do not open a public issue. See [SECURITY.md](SECURITY.md).

## Building from source

You need Node.js 24 and Git. Contributors, please read [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
git clone https://github.com/CasusBelli1337/legion-pdf.git
cd legion-pdf
npm ci
npm run dev                                         # run it from source
npm run typecheck && npm run lint && npm test       # the checks every change must pass
npm run build                                       # build the program into out/
```

If `npm ci` leaves Electron without its program (`npm run dev` says Electron failed to install),
run `node node_modules/electron/install.js`. On Linux, if Electron stops with a message about the
"SUID sandbox helper", start it with `npm run dev -- --noSandbox`. The Windows installer is built
on Windows with `npm run build:win`; signing it needs your own certificate (see
[docs/references/updates.md](docs/references/updates.md)). The architecture is described in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Not legal advice

Legion PDF is a tool, not legal advice, and it is not endorsed by any court or bar. You remain
responsible for checking every document you produce, serve or file – including that redactions
and removals are complete – before it leaves your office.

Made by [Legion](https://legion.law).
