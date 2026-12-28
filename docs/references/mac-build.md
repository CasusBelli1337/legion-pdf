# The Mac version: how it is built, signed, checked and shipped

State on 2026-12-27: the app and the whole build are written and proven as far as a Linux machine
can. **No Mac has run it yet, nothing is signed with an Apple identity, and nothing is published.**

## The route

| Step | Where | Script |
| --- | --- | --- |
| Build one app for Intel and Apple Silicon | this Linux machine | `scripts/build-mac.sh` |
| Sign with the Developer ID, have Apple notarize, staple | this Linux machine (`rcodesign`) | `scripts/mac/sign-app.mjs` |
| Check with Apple's tools, use the app, make the disk image | GitHub's hosted Macs | `scripts/mac-hosted-check.sh` |
| Sign and notarize the disk image | this Linux machine | the same script |
| Release with the Windows files | on the owner's word | `scripts/release-github.sh <vm> <notes> <mac>` |

The keys never leave this machine. The settings file has the shape of
`scripts/mac/signing.example.conf`, is named by `LEGION_PDF_MAC_SIGNING_CONF` or sits at
`~/.config/legion-pdf/mac-signing.conf`, and may be the owner's other Mac product's file
(`#seam:mac-signing-tiers`). No file: a release build stops; a `--test-version` build is signed ad
hoc (no identity) and goes to no one.

A release carries `LegionPDF-<v>-Mac.dmg` (what a person downloads), `LegionPDF-<v>-Mac.zip`, its
`.blockmap` and `latest-mac.yml` (what installed copies update from), beside the three Windows
files. **Both systems in one release, always:** every copy reads only the newest release, so one
without `latest-mac.yml` would leave Mac copies unable to check. The release script refuses it.

## Why it is built this way

- **One universal app.** Nobody has to know which kind of Mac they own. It is about 330 MB to
  download; two separate ones would be smaller, and people would download the wrong one.
- **Built on Linux.** electron-builder lays out both halves here. Its universal merge refuses to
  run off a Mac, so `scripts/mac/merge-app.mjs` does it: each pair of programs becomes one, and any
  other difference between the halves stops the build.
- **Signing names every program.** rcodesign gives only the main program the hardened runtime and
  the entitlements. Left at that, Apple refuses the app; with `--for-notarization` alone Apple
  accepts it and every window crashes, because the helper apps may not compile script.
  `signArguments` names each one, and `check-app.mjs` reads the result back out of the zip.
- **One entitlement** (`allow-jit`). An ad hoc build needs a second to load its own libraries;
  the gate refuses a release that has it.
- **Text recognition** is Tesseract 5.5.6 from conda-forge, pinned by hash for both processors
  (`scripts/mac/tesseract-mac.json`), with the same language models as Windows. Take a new set only
  as conda's solver gives it: picking the newest of each package gave a set that could not start.
- **Closing the window quits.** The unsaved-work question is answered once per run
  (`electron/app-lifecycle.ts` says why), so the app does not stay in the Dock without a window.
- **Words and keys** come from `shared/platform.ts` (`#seam:platform-words`), and
  `shared/platform.test.ts` stops any new sentence that names one system by hand.

## Steps to a first release

1. `npm ci` in a real `node_modules`, version and notes as in `updates.md`, then
   `node scripts/third-party-notices.mjs --mac` and commit.
2. Finish "Still to change" below.
3. A trial with no Apple identity:
   `rig-queue run --threads 8 --mem 8 --label "legion-pdf: mac build" -- scripts/build-mac.sh --test-version <x.y.z+1>`,
   then `scripts/mac-hosted-check.sh release/mac-<stamp>` (creates the private check repo the first
   time, so the owner decides).
4. On the owner's word, the signed build: `export LEGION_PDF_MAC_SIGNING_CONF=<his file>`, the same
   command without `--test-version`, then the hosted check.
5. The updater, with two signed test builds: `build-mac.sh --test-version A --test-feed
   http://127.0.0.1:8765/`, the same for B, then `mac-hosted-check.sh --update <A> <B>`.
6. A person with a Mac: the list below.
7. `scripts/release-github.sh release/vm-<stamp> <notes> release/mac-<stamp>`.

## What only a person's Mac can show

Downloading in Safari and dragging to Applications; the first-open question; printing to a real
printer; the Keychain question after an update; opening from Mail, iCloud Drive and a file server
(macOS asks once per place); a trackpad (pinch, two-finger scroll); an external display; VoiceOver.

## What a Mac does not have

- **Word, Excel and PowerPoint do the converting only on Windows.** On a Mac `.docx` goes through
  the built-in converter (text and tables, not exact page breaks or pleading lines); `.doc`, `.rtf`
  and Excel and PowerPoint files are refused with advice to save as PDF first. Driving Word for Mac
  by AppleScript is possible but needs a Mac with Office to build against: Word is sandboxed and
  asks for access to each folder.
- **"Combine in Legion PDF" on a right-click.** Finder's equal is a Quick Action, a separate signed
  extension. Until then: Open With, a drop on the Dock icon or the window, or Combine inside the app.

## Still to change

Left alone because other work was under way in these files. `shared/platform.test.ts` lists them
and fails once one is done, so the list cannot go stale.

- `src/features/centurion/keys-form.tsx`: "encrypted by Windows" → `platformWords().keyKeeper`.
- `src/features/feedback/feedback-copy.ts`, `src/features/esign/interest.ts`,
  `electron/services/feedback/service.ts` and
  `outbox.ts`: "this PC" → `platformWords().thisComputer`.
- `README.md` ("There is no Mac"), `docs/quick-start.md` (Ctrl keys) and `docs/PRIVACY.md` (folder
  paths) on the day a Mac version ships; `.github/ISSUE_TEMPLATE/bug_report.yml` asks only for a
  Windows version.
