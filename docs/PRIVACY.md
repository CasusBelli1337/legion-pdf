# What Legion PDF sends, and when

**Your documents stay on your computer unless you send them.** Opening, reading, editing, combining, converting, Bates
stamping, redacting, text recognition (OCR) and saving all happen here. Legion PDF has no account.
It does not track how you use it, and it does not report crashes.

This page lists every way the program can reach the internet. One happens on its own, and it
carries nothing from your documents. The rest happen only when you take a step. For each one: what
leaves, when, to whom, and how to stop it.

## On its own: the update check

- **What leaves:** a question to GitHub: is there a newer version? It carries nothing from your
  documents and nothing that names you. It does carry a random number made for this copy.
- **When:** about 30 seconds after you start the installed program, then every 4 hours
  while it stays open. **Check for updates** (at the foot of All tools) asks at once.
- **To whom:** GitHub (github.com), where Legion PDF is published.
- **How to stop it:** there is no setting. Ask IT to block github.com. The check then fails
  quietly, and the program works as before.

Nothing is downloaded until you click **Update now**. Nothing is installed until you click
**Restart and install**.

## When you ask Centurion a question

Centurion, the AI assistant, needs an API key. That is a password-like code from Anthropic or
from OpenAI that bills your own account with that company. You choose which company, and which
of its models answers, in the Centurion panel. Without a key, Centurion sends nothing.

- **What leaves:** your question, and the earlier questions and answers in the same conversation.
  Also **the text of the pages you chose**: the whole document, unless you pick **Pages** or
  **Current page**. The text goes, not the PDF file. Text under redaction marks you have not
  applied yet is left out, and the panel says so while marks are pending. Text nobody can see on
  the page goes marked as hidden text.
- If you let Centurion act on the document, a one-line report of each action you approved or
  declined goes too.
- **When:** each time you click **Ask** or press Enter. Every question sends the page text again.
- **To whom:** the company whose model you picked, and only that one: Anthropic
  (api.anthropic.com) for a Claude model, OpenAI (api.openai.com) for a GPT model. It goes under
  your key and that company's terms for your account. The panel names the model in use.
  Nothing goes to Legion.
- **The links to get a key** (platform.claude.com, platform.openai.com) open in your browser
  only when you click them.
- **How to stop it:** do not enter an API key, or do not ask. To send less, pick **Current page**
  or a few **Pages**.

**Do not use Centurion on a privileged document unless your firm's agreement with the company
you picked allows it.** For anything sensitive, ask that company for zero data retention on your
account first, so it does not keep what you send. Both Anthropic and OpenAI offer it to business
accounts on request. On an Anthropic account with zero data retention, pick Claude Opus 5.5:
Claude Opus 5.6 and Claude Fable 5.2 need 30-day retention and will refuse. Each key is stored encrypted by your computer's own system. It leaves your computer only in
the request to the company it belongs to.

## When you press Send on feedback

**In this version, nothing is sent.** **Send feedback** (at the foot of All tools, or F8) saves
your note on this computer, and the panel says so.

- **What will leave, once there is an address:** your rating, the topic, your words, and your email
  address only if you check the box. With them go a few facts about the program:
  - the time, the Legion PDF version, and your system's version and processor type;
  - the window size, the theme, and which tool and panel were open;
  - a random number for this copy.
- The program adds nothing from your documents: no file name, no folder, no text. **See exactly
  what is sent** shows the whole message.
- **The questions about e-signatures** are feedback too. When no signing service is connected,
  **Request e-signatures** asks whether you would use it and whether a monthly price would be
  fair. Your answer is saved with your notes. It carries only your answers and the same few facts
  about the program.
- **When:** when you press **Send**, or click an answer to those questions. A later version will
  also send what is saved now, without another press.
- **To whom:** Legion's own feedback service, which has no address yet.
- **How to stop it:** do not press **Send**, and leave those questions unanswered. To withdraw what
  is saved, close Legion PDF and delete the feedback folder in the settings folder (below).

## When you send a document for signature

**Request e-signatures** does nothing until you enter a key for a signing service in its settings.
That key comes with a Legion Sign account, which is not offered to the public yet. Without one,
sending is not part of this version: the panel says so, asks two short questions (see "When you
press Send on feedback") and points to what works on your computer.

- **What leaves:**
  - **the whole PDF, as it is open in Legion PDF at that moment** – not the file on your disk. It
    goes with every change you have made, saved or not: comments you added, edits, and answers
    typed into its form fields;
  - the title (the file name, unless you change it) and your message;
  - your name and email address;
  - each signer's name and email address, and where each one signs.
- **When:** when you click **Send for signature**. Afterward, while Request e-signatures is open, the
  program asks every 30 seconds whether each request is signed. That check sends only the
  request's number and your key.
- **To whom:** Legion Sign (sign.legionarmory.net), unless you changed the address. By default,
  Legion Sign emails each signer a link.
- **How to stop it:** do not enter a signing-service key, or do not click **Send for signature**.
  **Export fillable PDF** makes a signable copy and sends nothing.

**Before the upload, Legion PDF tells you what the PDF still carries.** It reads the file's
structure (it does not draw the pages) and lists what it finds in the Request e-signatures panel:
comments and markups, attached files, the author and title in the document properties, hidden
layers, text nobody can see, content placed outside the visible page, hidden form fields, scripts,
form fields with answers filled in, bookmarks and digital signatures. You then choose **Remove
hidden information…**, **Send as it is** or **Cancel**. When it finds nothing, it says nothing and
goes on. **Do not ask again for this document** lasts until you close Legion PDF and is never
written to disk. The window that asks you to confirm the server and the signers repeats the list
whenever there is one, whether or not you checked that box. This quick check can miss text hidden by a trick that
only shows when a page is drawn; **Remove hidden information** looks for those too.

With **Email from my address (via my mail relay)**, Legion PDF also sends your mail relay each
signer's name, email address and private signing link. The title, your name and your message go
too. The relay then emails each signer from your own mailbox. The PDF does not go to the relay.
Nothing is filled in for you: the relay's address and the mailbox to send from stay empty until
you enter them, and the address must start with "https:".

With **I'll share the links myself**, nobody is emailed and the links come back to you. The PDF
still goes to Legion Sign. Both keys are stored encrypted by your
computer's own system.

## When you print

Printing sends nothing over the internet from Legion PDF. The paper shows each page as the screen
shows it. Highlights print where they sit on the page. A note's icon prints only if the PDF
carries a picture of it, as notes added in Legion PDF do. The words inside a note do not print, and neither does anything on a layer that is switched off. Answers typed into form
fields print. When the document has comments, Legion PDF says so before the print window opens,
and you can print or cancel.

## When you open a saved web page

Legion PDF lays out a saved web page (.html or .htm) itself, even when Microsoft Word is
installed. Scripts in the page are switched off. The page shows only its own pictures, fonts and
styles: the files in the folder your browser saved with it ("Exhibit A_files" beside
"Exhibit A.html"). Pictures, fonts and styles that the page links from the internet are never
fetched. So a tracking picture cannot report that you opened the page. Files elsewhere on your
computer and links to shared folders on other computers are not loaded either. Framed pages and
embedded objects are never loaded. When something the page links was left out, Legion PDF says how
many items were not loaded.

Other files in the same folder as the page are not loaded either. A page from someone else can ask
for any file that happens to sit beside it, such as another client's scan in your Downloads
folder. Legion PDF lists those files by name and leaves them out. You can tick "Include these
local files" and convert again if they belong to the page. Every file from your computer that did
go into the PDF is listed by name.

One gap remains. A web page can ask the computer to look up a web address in advance. Legion PDF
does not block that lookup yet. Only the address name goes out, to your network's address lookup
service. A sender who planted a unique address could still learn the page was opened. If that
matters, do not open that page in Legion PDF.

Word, Excel and PowerPoint files are converted by those programs, on your computer, under their own
settings. Excel is told not to update a workbook's links. Without Word, the built-in Word
converter reads only what is inside the file. Pictures and plain text never reach the internet.

## When you click a link

A web link you click opens in your own web browser. That includes links in a PDF. It also includes
the program's own links: the legion.law credit, the source code link in About, and the releases
page. Legion PDF itself loads nothing from the link. Only web links (http and https) are handed over.
Any other kind of link is ignored.

## What stays on your computer

In the settings folder (%APPDATA%\Legion PDF):

- your recent files (**Clear recent files** on the home screen empties the list);
- your saved signatures;
- the encrypted Centurion and signing-service keys, if you entered any;
- your tool choices, and your Bates history: each prefix, the numbers used, the date and the file
  name (**Forget this prefix** in Bates numbering removes one);
- the comment author name, and your light or dark theme;
- the update log and the update check's random number;
- for feedback, a random number and any notes and answers waiting to be sent;
- your answer to the questions about e-signatures, if you gave one.

A downloaded update waits in %LOCALAPPDATA%\legion-librarius-updater until it is installed. It is
removed on the first start of the new version. Text recognition and file conversion make working
copies in your computer's temp folder. Each is deleted when the job ends. Any left behind by a crash
are deleted at the next start. Uninstalling removes the program; delete those folders to remove
the rest.

## For IT staff

Checked against the code on 2026-12-14: every `fetch`, `net.fetch`, `net.request`,
`shell.openExternal` and `loadURL`, the network code of electron-updater and the Anthropic SDK,
and a Chromium net log of the Electron engine. The code is open (AGPL-3.0), so every line below
can be checked. Paths are in the repository; `<userData>` is `%APPDATA%\Legion PDF`.

Also measured on 2026-12-14, on Linux: the built program (a development copy, and an unpacked
build of the installed program) was started with a PDF, given a second PDF 20 seconds later, then
left idle for two minutes. Three records were kept: a Chromium net log, a logging proxy handed to
the engine, and every network connection any of its processes opened (`strace`). None of them
showed a request or an address lookup. The Windows build runs the same code; its one automatic
request is the update check below.

### Hosts at a glance

- `github.com`, and GitHub's download host (`*.githubusercontent.com`): update check and update
  download. Automatic, installed copies only.
- `api.anthropic.com` or `api.openai.com`: Centurion, whichever the chosen model belongs to.
  Only when the user asks, and only with that company's key.
- `sign.legionarmory.net` (default; any https address the user enters): E-Sign.
- The mail relay address the user enters (https; empty by default, nothing pre-filled): E-Sign
  request emails from the user's own mailbox.
- Feedback: none in this version. `FEEDBACK_ENDPOINT` in `shared/product.ts` is empty.
- `www.legion.law` and `github.com/CasusBelli1337/legion-pdf`: links handed to the default
  browser. These are not requests by the program.
- `127.0.0.1` (this computer): where the engine's spell-check download is pointed so that it can
  never leave the machine. Nothing is ever fetched from it.

Blocking any of these leaves the rest of the program working offline. Your system itself may contact
certificate authorities to check the certificates of these connections, and the update
installer's signature.

### Update check (`electron/services/updater/`)

- electron-updater 6.8 `NsisUpdater` with the GitHub provider from the `publish` block of
  `electron-builder.yml` (CasusBelli1337/legion-pdf). `planEngine` (`engine.ts`) turns it on only
  for a packaged build on win32. Schedule: `DEFAULT_SCHEDULE` in `updater-service.ts` (30 s, then
  every 4 h).
- Each check GETs `https://github.com/CasusBelli1337/legion-pdf/releases.atom`, then
  `.../releases/latest` (Accept: application/json), then `.../releases/download/<tag>/latest.yml`,
  which GitHub redirects to its download host.
- Headers: `User-Agent: electron-builder`, `Cache-Control: no-cache`, and `x-user-staging-id`. That
  id is a random UUID made by electron-updater and kept in `<userData>\.updaterId`. No version,
  user, machine or document data.
- Download, only after **Update now**: the installer and its `.blockmap`. A differential download
  also fetches the installed version's `.blockmap`, which tells GitHub that version.
  `autoDownload` and `autoInstallOnAppQuit` are off; `disableWebInstaller` is on.
- Chromium network stack (`net.request`, its own `electron-updater` session, no cache), so the
  system's proxy settings apply.
- A failed check goes to `<userData>\logs\updates.log`, never to the screen. No setting turns the
  check off. `LEGION_PDF_DEV_UPDATE_FEED` is honored only by an unpacked development copy.
- To block: `github.com` (checks) and `*.githubusercontent.com` (files).

### Spell-check dictionary (Chromium): switched off

- Left alone, Electron's engine downloads a spelling dictionary for the system language (for
  example `en-US-10-1.bdic`, about 450 KB) from `https://redirector.gvt1.com/edgedl/chrome/dict/`
  the first time a session starts, even though every window sets `spellcheck: false`. Seen with
  Electron 43 on 2026-12-14, in a net log and as a real download.
- `electron/services/quiet-engine.ts` stops it for every session, as each is made
  (`session-created`, registered before the app is ready) and for the default session: the
  session's spell checker is switched off, its language list emptied, and its download address set
  to `http://127.0.0.1:0/`, a port on this computer that nothing can listen on.
- No Chromium switch is added for background networking, component update, domain reliability,
  safe browsing or variations: the Electron 43 engine reads none of those switches (none appears
  in its binary) and has none of those services.

### Centurion (`electron/services/centurion-service.ts`, `anthropic.ts`, `openai-provider.ts`, `electron/ipc/ai.ts`)

- The model list is `shared/centurion-models.ts`; the user's choice decides the provider, and a
  request goes to that provider only (`electron/ipc/ai.ts`).
- Anthropic: `@anthropic-ai/sdk` 0.116, `new Anthropic({ apiKey })`. One streaming POST to
  `https://api.anthropic.com/v1/messages` per turn, key in the `x-api-key` header.
- OpenAI: `openai` 7, `new OpenAI({ apiKey })`. One streaming POST to
  `https://api.openai.com/v1/responses` per turn, key in the `Authorization` header, sent with
  `store: false` so OpenAI keeps no copy of the conversation for later turns. The address,
  organization, project and log level are fixed in code
  (`electron/services/openai-client-options.ts`), so `OPENAI_BASE_URL`, `OPENAI_ORG_ID`,
  `OPENAI_PROJECT_ID` and `OPENAI_LOG` change nothing in an installed build (`OPENAI_API_KEY` is
  not read).
- Body: a fixed system prompt, the page text inside `<document context="pages 1-20 of 312">`, the
  conversation, and, when actions are on, the tool definitions and one-line tool results
  (`centurion-tool-protocol.ts`). No file name, path or document id.
- Repeats: the SDK retries a failed request up to 2 times; a `max_tokens` stop is retried once with
  a larger ceiling; an answer that uses actions takes up to 8 turns. Each repeat resends the
  conversation and the page text.
- SDK headers: `X-Stainless-OS`, `-Arch`, `-Runtime`, `-Runtime-Version`, `-Package-Version`,
  `-Lang`, plus the SDK's `User-Agent`.
- Environment: the address, the auth token and the SDK's log level are fixed in code
  (`electron/services/anthropic-client-options.ts`), so `ANTHROPIC_BASE_URL`,
  `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_LOG` change nothing in an installed build, and the key
  comes only from the encrypted file below (`ANTHROPIC_API_KEY` is not read). The SDK still
  reads `ANTHROPIC_CUSTOM_HEADERS`, which can add headers but cannot send the request elsewhere.
  Only an unpacked development copy takes a key from `LIBRARIUS_DEV` together with
  `LIBRARIUS_DEV_ANTHROPIC_API_KEY` or `LIBRARIUS_DEV_OPENAI_API_KEY`, or another host from
  `ANTHROPIC_BASE_URL` or `OPENAI_BASE_URL`, through
  `electron/services/dev-overrides.ts`; the installed program ignores them.
- Node's own `fetch` (undici), not Chromium's network stack, so the system's proxy settings do not
  apply.
- The keys are in `<userData>\centurion-key.dat` (Anthropic) and
  `<userData>\centurion-openai-key.dat` (OpenAI), encrypted with Electron `safeStorage` (DPAPI).
  They are never logged and never given to the window. The chosen model's name, which is not a
  secret, is in `<userData>\centurion-model.json`.
- To block: `api.anthropic.com` and `api.openai.com`.

### Feedback (`electron/ipc/feedback.ts`, `electron/services/feedback/`)

- Inactive: `FEEDBACK_ENDPOINT` is empty, so pieces wait in `<userData>\feedback\outbox.json` and
  no request is made. `LEGION_PDF_DEV_FEEDBACK_ENDPOINT` works only in a development copy.
- Once set: one `net.fetch` POST of JSON per piece (Chromium stack, system proxy applies),
  `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, `redirect: 'error'`, 15 s timeout.
  Fields are built and checked in `payload.ts`. The answer given in Request e-signatures is a piece
  like any other, with the topic `esign-interest`. Waiting pieces are retried at start-up and on a
  timer that backs off from 1 to 30 minutes.
- The install id is 32 random hex characters in `<userData>\feedback\install-id`.

### E-Sign (`electron/services/esign-service.ts`, `esign-mailer.ts`, `esign-settings.ts`)

- Signing service: `POST <base>/api/envelopes` with JSON (title, message, requester name and
  email, signers, field positions, `pdfBase64` of the whole PDF, `sendEmails`), 60 s timeout.
  Status: `GET <base>/api/envelopes/<id>`, 15 s timeout, every 30 s while the panel is open
  (`src/features/esign/status-section.tsx`). Header `authorization: Bearer <key>`.
- `<base>` defaults to `DEFAULT_SERVICE_URL` (`https://sign.legionarmory.net`) and must be https.
- `pdfBase64` is the doc store's bytes for that document (`electron/ipc/esign.ts`), read once
  before the confirmation prompt: the in-memory working copy, not the file on disk. Captured
  against a signing service run locally on 2026-12-15: the upload was byte for byte the open
  document, with a comment and a typed form answer that had not been saved. The renderer writes
  typed form answers into the document before it asks (`use-send-form.ts`).
- Before the upload, `electron/services/leave-gate.ts` surveys those same bytes
  (`core/exits/carried.ts`) and refuses the request unless the attorney answered the strip for
  them, or nothing was found. Every way a document leaves is listed in `shared/document-exits.ts`.
- Mail relay: one `POST <relay>/service/send-founder-email` per signer with JSON `to`,
  `subject`, `html` (signer name, requester name, title, message, signing link) and `from`. Bearer
  token, `redirect: 'manual'`, 30 s timeout. The address must be https (http only to localhost in
  a development copy). The relay address and the `from` mailbox have no default
  (`esign-settings.ts`); settings an install already stored are used as stored.
- Node's own `fetch`, so the system's proxy settings do not apply. Keys are in
  `<userData>\esign-service.dat` and `esign-mail.dat`, encrypted with `safeStorage`. There is no
  SMTP client in the program.
- To block: the signing service host, and the mail relay host.

### The document window and the conversion window

- The document window loads only the app's own `index.html`. Its content-security policy is in
  `src/index.html`; `electron/production-csp.ts` hardens it at build time: inline scripts only by
  hash, and `connect-src 'self' file: data: blob:`. No source allows http or https. The
  development build also allows `ws://localhost:*` and `http://localhost:*` for the dev server;
  the shipped build drops them.
- The window has `contextIsolation`, `sandbox` and no `nodeIntegration`. `navigation-guard.ts`
  refuses every navigation and new window. It hands http(s) links to `shell.openExternal` only
  from the main window. `external-link.ts` lets only https through the open-file channel.
  Permission prompts are refused, except clipboard writes.
- The conversion window (`electron/services/convert/chromium-print.ts`) prints .html files,
  .docx files when Word is absent (mammoth, external file access off), and some picture formats
  (as inline data). It uses an in-memory
  session (`legion-pdf-convert`) with `javascript: false` and plugins off. `offline-requests.ts`
  and `page-folder.ts` cancel every request but `data:` and `file:` URLs at or below the page's
  companion folder (`<name>_files` and the localized endings in `companion-folders.ts`; links
  resolved; host, UNC and `file://server/share` forms refused), and every frame, object and embed.
  A file directly beside the page loads only when the attorney included it by name
  (`file:open` options, plain names only). `refused-links.ts` counts what was refused and
  `local-files.ts` names every local file loaded or left out, for the opening notice. A hard link
  cannot be told from an ordinary file; see `docs/references/convert-to-pdf.md`. Web pages no
  longer go to Word.
- Known gap: `<link rel="dns-prefetch">` in a saved page is still resolved by the system resolver
  (a DNS query only; seen in a net log on 2026-12-14). `<link rel="preconnect">` was not acted on.
- Office conversion runs Word, Excel or PowerPoint through PowerShell COM
  (`electron/services/convert/office-com.ts`): read-only, alerts off, Excel `UpdateLinks` 0.
- No `crashReporter`, and no analytics library among the dependencies. Fonts, the PDF engine's
  workers, character maps, WebAssembly, and Tesseract with its language data all ship with the
  program.

### Files on disk

- `<userData>`: `recent-files.json`, `signatures\`, `centurion-key.dat`, `esign-service.dat`,
  `esign-mail.dat`, `logs\updates.log` (rotates at 512 KB to `updates.old.log`), `.updaterId`,
  `update-installing.json` (only during an update), `feedback\install-id`,
  `feedback\outbox.json`, and `Local Storage\` (theme, panel sizes, tool preferences, Bates
  history with file names, comment author name, the answer about e-signatures). Chromium keeps its usual cache folders here too,
  and an empty `Dictionaries\`.
- `%LOCALAPPDATA%\legion-librarius-updater\pending`: a downloaded installer, removed once that
  version runs (`installed-cleanup.ts`).
- `%TEMP%\librarius-ocr-*` and `%TEMP%\legion-pdf-*`: working folders, removed after each job and
  swept at start-up (`electron/services/temp-sweep.ts`).
