# Feedback: how a user tells us something, and where it goes

The **Send feedback** panel, its outbox and the message it sends. This page covers what this
repository does: what the app sends, to what kind of address, with whose say-so, and how the outbox
works.

**It sends nothing yet.** The address is `FEEDBACK_ENDPOINT` in `shared/product.ts`, and it is empty
in this version: a piece is saved on the PC, the panel says so, and nothing leaves. When it is set it
must be one full `https://` address; the app sends each piece there as a JSON POST and expects the
answers listed under "The endpoint's answers".

## What a user sees

- **Where:** the foot of the All tools pane ("Send feedback", beside About and Check for updates),
  Help › Send Feedback..., and **F8**. It opens as a tool panel in the left pane, so it pushes the
  document aside like every other tool and never covers it. F8 again shuts it.
- **The panel:** "How is it going?" with five faces (Awful, Bad, Okay, Good, Great); "What is it
  about?" with topic chips (Bug, Editing text, Redaction, Bates and stamps, Combine and organize,
  OCR, Signing, Looks, Idea, Other; one or none); a box for words (1,000 characters as a person
  sees them, a counter under it, a longer paste is cut at the limit and the panel says so); a tick
  box "You may email me about this" that reveals an address box; **Send**; and under it one
  sentence saying what is sent, then **See exactly what is sent**, which shows the literal message.
- **Request e-signatures files a piece too** (`src/features/esign/interest.ts`). An install with no
  signing service is asked "Would you use this?" and, after a yes, "Would $12 a month be fair?"
  (`ESIGN_ASKED_PRICE_USD` in `shared/product.ts`). The click on an answer is its Send; the notice
  says so beside the questions. See "The e-signatures answer" below.
- Send needs a face or some words. What was typed stays while the panel is closed (in memory only).
- **After Send:** "Thanks – sent as feedback #344." when the server stored it. "Saved – it will be
  sent when you are next online, and gets its number then." when it could not go. "Saved on this
  PC. This copy of Legion PDF has no feedback address yet ..." while no endpoint is set. Over the
  limit: saved, sent later. Refused by the server: "Not sent: <the server's words>", the words
  left on the panel.

## What is sent, and what never is

`#seam:feedback-payload` – the ledger is `FeedbackPayload` in `shared/options-feedback.ts`. A piece
carries these fields and no others; an endpoint should refuse one with a field that is not on this
list.

| Field | What it is |
| --- | --- |
| `v`, `product` | the shape's version (1) and `legion-pdf` |
| `id` | made new for each piece on the PC; a resend carries the same one |
| `install` | 32 random hex characters made once per install (`<userData>/feedback/install-id`); not derived from hardware, the Windows account, the machine name or a licence |
| `written` | when Send was pressed |
| `rating`, `topic`, `words` | what the user chose and typed (the words cleaned of invisible and control characters) |
| `email` | the address typed, **only if the box is ticked**; otherwise `null` |
| `app`, `os` | the Legion PDF version; the system name, version and processor type, for example "Windows 10.0.26100 (x64)" |
| `window`, `theme` | the window size in pixels and light or dark, as they are when Send is pressed |
| `tool`, `panel` | which tool panel and which side panel were open when the feedback panel was asked for – one of the ids in `FEEDBACK_TOOL_IDS` / `FEEDBACK_PANEL_IDS`, or `null` |

**Never:** anything from a document or a matter. No file name, no path, no page text, no selection,
no Bates prefix, no page count, no list of recent files, no user or computer name. This is held by
construction, not by care: the renderer hands the main process only the draft and the window
facts; `buildFeedbackPayload` (`electron/services/feedback/payload.ts`) builds the message from
closed lists and strict shapes, so a value that is not a known id is dropped; and a test fails if
the payload ever gains a field (`payload.test.ts`, "carries exactly the fields ...").

**When:** only when the user presses Send for that piece, or clicks an answer on the Request
e-signatures notice. A piece that could not go is sent later
without another press (that is what "it will be sent when you are next online" promises). With an
empty outbox the feature makes no network call at all: no ping, no telemetry, no crash upload.

## The e-signatures answer

The same fields as any piece, no new ones: `topic` is `esign-interest` (labeled "E-signatures
interest"), `rating` and `email` are `null`, `tool` is `esign`, and `words` is one of these, with
the price that was asked:

- `Would you use this? No.`
- `Would you use this? Yes. Would $12 a month be fair? Yes, that is fair.`
- `Would you use this? Yes. Would $12 a month be fair? Too much.`
- `Would you use this? Yes. Would $12 a month be fair? I would pay more for unlimited sends.`

The topic is not a chip on the feedback panel. An endpoint must accept `esign-interest`: one that
refuses it sets every answer aside for good. "Change my answer" replaces an answer still waiting in
the outbox; one already sent is followed by a second piece.

## The outbox (`electron/services/feedback/`)

- Every piece is written to `<userData>/feedback/outbox.json` **first** (atomic write) and leaves
  only when the server answers that it is stored.
- Waiting pieces are tried when the app starts and on a timer that backs off: 1 minute, doubling,
  at most 30. A limit answer waits as long as the server asked.
- A resend is harmless: the endpoint keeps each `id` once and answers with the number it already
  gave.
- A piece the server refuses for good moves to `setAside` in the same file with the reason: never
  sent again, never dropped.
- A damaged outbox is moved aside as `outbox.json.unreadable-<time>` and the panel says so.
- More than 50 waiting: the next piece is refused out loud and the words stay on the panel.
- **What became of a saved piece is said on the panel**: "Thanks – feedback saved earlier has now
  been sent as #4 and #5.", or that the service would not take it. `FeedbackStatus.sentLater` and
  `refusedLater` hold it for this run of the program; the panel asks again every 3 seconds while
  pieces are on their way (`watchFeedbackStatus`), so its count is never stale.
- Only a well-formed `{"ok":true,"number":N}` counts as stored, so a hotel wifi sign-in page or a
  half answer can never make a piece disappear.
- The POST is made by the main process (`electron/ipc/feedback.ts`, Electron's `net.fetch`, so an
  office proxy is respected), with no cookies and no referrer. The renderer cannot reach the
  internet at all (its content-security policy).

## The endpoint's answers (the contract with `sender.ts`)

| Answer | Meaning | The app then |
| --- | --- | --- |
| `200 {"ok":true,"number":344}` | stored, or stored before under this `id` | removes the piece, shows the number |
| `429 {"ok":false,"retryAfterSeconds":N}` | too many in a short time | keeps it, waits N seconds |
| `400`, `413`, `422` with `{"ok":false,"message":"..."}` | can never be stored | keeps it aside, shows the words |
| anything else, or no answer in 15 s | not stored | keeps it, tries later |

## Turning it on

Setting `FEEDBACK_ENDPOINT` in `shared/product.ts` (https only) is the switch. Once a release carries it, every piece saved by an earlier version is sent the first time
the new version starts. These become false that day and change in the same commit; a test in
`src/features/about/privacy-text.test.ts` fails until the first two do:

- `docs/PRIVACY.md`: "When you press Send on feedback" (what leaves, when, to whom), "Hosts at a
  glance", and "Feedback" under "For IT staff" (the host's name);
- `README.md`: the three places that say feedback is not sent;
- the release's own notes, and "It sends nothing yet" at the top of this page.

## Trying it on one machine

    # any local server that answers as in "The endpoint's answers" above, for example on
    # http://127.0.0.1:8791/api/feedback; then, in this repo, a development build only:
    LEGION_PDF_DEV_FEEDBACK_ENDPOINT=http://127.0.0.1:8791/api/feedback npm run dev

`LEGION_PDF_DEV_FEEDBACK_ENDPOINT` is ignored by an installed copy.

## Tests

`shared/options-feedback.test.ts` (text cleaning, the closed lists against the tool registry),
`electron/services/feedback/payload.test.ts` (the privacy guard), `outbox.test.ts`,
`service.integration.test.ts` (against a local stub server: stored, offline then later, a resend of
the same id, over the limit, refused, a malformed answer, a timeout, no endpoint, and no network
call without Send), `src/features/feedback/feedback-copy.test.ts` (the sentences and the draft).
