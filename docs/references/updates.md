# Updates: how Legion PDF updates itself, and how to ship one

Owner's brief (2026-12-14): "I would not do a popup when there is an update, I would make
something with a little yellow triangle and exclamation mark somewhere around the edges. A
polite heads up there is an update should they want to do so. Nothing forced upon opening.
Nothing required."

## What a colleague sees

- Nothing, until a newer release exists. Then one small yellow warning triangle appears in the
  bottom-right corner of the status footer, past the legion.law credit. Its tooltip says
  "Legion PDF 0.8.1 is available". No dialog, no toast, no sound, no focus taken.
- Clicking it opens a small card above the triangle (never a modal, never over the middle of
  the document): the version, the first lines of the release notes, **Update now** and
  **Not now**. "Not now" (or Escape, or a click elsewhere) puts the card away; the triangle stays.
- **Update now** downloads in the background ("Downloading 42%", a bar, "You can keep working
  while it downloads"). Then: "Legion PDF 0.8.1 is ready to install" with **Restart and
  install**. Legion PDF closes, the installer runs silently, and Legion PDF opens again.
- If any open document has unsaved work (edited pages, typed form answers, live signatures,
  redaction marks), nothing restarts: the card names the documents and offers **Save all and
  restart**, which saves through the app's normal Save (Save As for a never-saved document).
  A cancelled Save As, or a save that fails, stops the restart.
  Redaction marks live in the window's memory only (a list of what to redact is never written to
  disk), so a document that carries some is asked about first, and the question says the restart
  removes them: **Apply first**, **Restart without them** or **Cancel**.
- The triangle is a true yellow in both themes (`--color-update-fill`), with a dark edge and
  exclamation mark (`--color-update-edge`) that carry the contrast on white.
- A failed download says why in plain English ("The download arrived damaged and was thrown
  away. Try again.") with **Try again** and a link to the releases page.
- Help › Check for Updates checks now and answers in the footer ("Legion PDF is up to date",
  or points at the triangle). Note: the menu bar is hidden (electron/main.ts), so this item is
  only reachable once something reveals the menu; the timed checks are the real path.

Screens from the QA run of 2026-12-14 (light and dark): kept outside the repo with the lane's
report.

## How it works

| Piece | Where |
| --- | --- |
| State machine: idle → checking → available → downloading(percent) → ready, error | `electron/services/updater/updater-service.ts` |
| Whether this copy updates at all (`off` / `release` / `dev-feed`) | `electron/services/updater/engine.ts` (`planEngine`) |
| The only file that touches electron-updater (NsisUpdater) | `electron/services/updater/electron-engine.ts` |
| Version comparison, release-note text, failure wording | `version.ts`, `release-notes.ts`, `failure-text.ts` (same folder) |
| Log (never shown to the attorney) | `<userData>/logs/updates.log`, rotated at 512 KB |
| IPC group `update` (`getState`, `check`, `download`, `install`, push `update:state`) | `shared/ipc.ts`, `shared/ipc-contract.ts`, `shared/bridge.ts`, `electron/preload.ts`, `electron/ipc/update.ts` |
| Footer badge, popover, Help action | `src/features/update/` (`<UpdateBadge />` mounted in `src/app/shell/status-footer.tsx`) |

Rules the code keeps:

- **Quiet schedule.** First check 30 s after start-up, then every 4 hours. A timed check never
  runs while a download is under way, finished, or an error is on show. A check that fails
  (offline, GitHub throttling, no release yet) is logged and the state goes back to where it
  was: never an error in the footer.
- **Nothing automatic.** `autoDownload = false`, `autoInstallOnAppQuit = false`; quitting the
  app never installs a downloaded update.
- **Install = `quitAndInstall(true, true)`**: the per-user NSIS installer runs with `/S
  --updated --force-run` (no wizard, no UAC prompt) and reopens the app.
- **The installer does not linger.** Right before installing, the engine writes
  `update-installing.json` (version + the installer's `pending` folder) to userData; on the
  next start, if that version is the one running, the `pending` folder (about 190 MB) is
  removed (`installed-cleanup.ts`). Only a folder named `pending` inside one ending in
  `-updater` is ever removed; a failed install keeps the installer for the next try. On
  Windows that first start comes while the installer is still running (it starts the new
  version with `--force-run`, then exits), and Windows will not delete a running program
  (EPERM, seen 2026-12-15): a folder still in use keeps its note and is tried again 5, 20, 60
  and 180 s later, and at the next start (`clearInstalledUpdateSoon`).
- **Never over unsaved work, twice checked.** The renderer checks its full view first
  (`hasUnsavedWork` in `src/app/document-actions.ts`, the same test closing a tab uses); main
  re-checks its byte store with the quit guard's own `unsavedDocuments()`
  (`electron/unsaved-guard.ts`) and refuses with the file names. The installer is started only
  after both agree, because once it starts it closes the app by force.
- **An installer run by hand never closes Legion PDF** (`#seam:installer-app-running`,
  `customCheckAppRunning` in `build/installer.nsh`). electron-builder's stock check says "Click OK
  to close it" and ends the program by force; that lost unsaved Bates stamps in the 0.10.0 smoke
  test. Ours says "Legion PDF is open. Save your work and close it, then click Retry. Cancel leaves
  everything as it is.", and looks again on Retry. This also covers the one-time upgrade from
  0.7.0, whose own close asks about unsaved changes. The uninstaller asks the same way. A silent
  install (`/S`) by a script waits 15 seconds for Legion PDF to go, then stops with exit code 2.
  The updater's own run (`--updated /S`) starts after everything is saved and while the app is
  quitting: it asks nothing, waits up to 15 seconds, and only then ends a copy that hangs.
  Proved on the VM with a signed test 0.10.2 (2026-12-27): over 0.7.0 and over 0.10.0 with 50
  unsaved stamps (Retry asks again, Cancel leaves the app and every installed file as they were,
  save + close + Retry installs), a script's `/S` over an open copy (exit 2, nothing changed), a
  fresh install, and the in-app update from 0.10.0 (no window, reopened in about 14 seconds).
- **Only a newer version.** The service compares versions itself as well (`isNewerVersion`), so
  a wrong feed (older release marked latest, garbage, a pre-release) never shows the triangle.
- **Installed copies listen only to their own feed.** The test-feed variable is ignored in a
  packaged build. QA points an installed copy elsewhere by editing its
  `resources\app-update.yml` ("Proving it on Windows" below), which needs write access to the
  install folder and so gives nobody anything they could not already do by replacing
  `Legion PDF.exe`. An update rewrites that file, so a copy that has updated is back on GitHub.

### The feed

`electron-builder.yml` has a `publish` block (GitHub, `CasusBelli1337/legion-pdf`). With it,
electron-builder writes `resources/app-update.yml` into the installed app (where to look) and
`latest.yml` beside the installer (what is newest: version, file name, size, SHA-512, release
date). The GitHub provider reads `github.com/CasusBelli1337/legion-pdf/releases.atom` and
`/releases/latest` (not the rate-limited REST API), then downloads `latest.yml` and the
installer from the newest release. Drafts and pre-releases are not offered.

A Mac version adds its own files to the same release (docs/references/mac-build.md). A Windows
release carries exactly four files: `LegionPDF-<version>-Setup.exe`, its
`.blockmap`, `latest.yml`, and `LegionPDF-Setup.exe`: the same installer, byte for byte, under a
name that never changes, so the download page can link to
`releases/latest/download/LegionPDF-Setup.exe`. The updater never reads that copy: `latest.yml`
and the `.blockmap` name the versioned file. The `.blockmap` lets the NEXT update download only the changed
blocks (electron-updater fetches the running version's blockmap from its own release and the
new one; when either is missing it downloads the whole installer, about 170 MB).

**v0.7.0 and earlier have no updater.** The first release that contains it must be installed
by hand on each colleague's computer; from then on updates arrive by themselves.

### Testing without a real release

A development copy (and the QA driver) is silent unless `LEGION_PDF_DEV_UPDATE_FEED` points at
a local feed. Then it uses that feed through the same NsisUpdater download path, never
installs (it logs "Test feed: would close and run the installer now"), and caches downloads in
its own `legion-pdf-updater-dev` folder (under `XDG_CACHE_HOME` on Linux). The feed is a
folder served over http with `latest.yml` (on Linux electron-updater asks for
`latest-linux.yml`: serve the same file under both names) and a dummy "installer" whose
SHA-512 matches. QA run 2026-12-14: no feed (no triangle, no log, Help says "does not update
itself"), a good feed (triangle, card, Not now, 0 → 100 %, ready, unsaved warning, Save all
and restart, both themes), a feed with a wrong SHA-512 (the "arrived damaged" card).

### Release builds and test builds

`build-win-vm.sh --test-version X.Y.Z` makes a TEST build: the folder gets `TEST-BUILD.txt`, and
the app itself carries `"legionPdfBuild": "test"` in its packaged `package.json`
(`#seam:test-build-mark`). Every build reads that mark and `Legion PDF.exe`'s fuses back from the
installer (`scripts/check-packaged-app.mjs`) into `SUMMARY.txt` (`kind release|test`, `fuses
RunAsNode=off, EnableNodeOptionsEnvironmentVariable=off, EnableNodeCliInspectArguments=off`);
`release-github.sh` publishes only `kind release`.

The difference matters for QA: a RELEASE build refuses to start with `--remote-debugging-port`,
`--remote-debugging-pipe`, `--remote-allow-origins`, `--inspect*`, `--log-net-log` or a switch
that weakens the sandbox (a message box "Legion PDF did not start", then exit; the list and the
reasons are in `electron/services/launch-hardening.ts`). Only a test build keeps the debugging
and net-log switches. So:

- a **release** build is driven like an attorney would, through UI Automation:
  `vm.sh uia <name> '"Legion PDF"' -Press '"Update now"'` (Invoke, Toggle, Select, Expand, or a
  real mouse click on the control's middle), `-PressLike 'recent-one.pdf?Today*'` (wildcards;
  `?` stands for a space, which the command line would split on), `-Focus '"File name:"'
  -KeysFile <file on the VM>` (text with spaces into a native dialog), `-Keys`, `-Maximize`,
  `-CloseWindow`; plus `shell-open.ps1` (Open with / double-click / an Explorer verb),
  `drag-file.ps1` (Explorer to the window with the real mouse), `memory.ps1`, `net-watch.ps1`;
- a **test** build of the same commit is driven over DevTools with `cdp.mjs` when a step needs
  the page itself (measuring the edit box's font, the release proof's flow steps).

### Proving it on Windows (installed, signed copies; nothing published)

The development feed never installs. To prove the real thing, an INSTALLED signed copy on the
Windows build VM (the SSH host named by `LEGION_PDF_BUILD_VM`, `word-vm` by default) is pointed
at a local feed and updates itself exactly as it would from GitHub: same
NsisUpdater, same SHA-512 and block-map download, same signature check, same silent install.
No code switch exists for this, on purpose: `scripts/win-qa/point-feed.ps1` rewrites the
installed `resources\app-update.yml` to `provider: generic`, `url: http://127.0.0.1:<port>/`,
`useMultipleRangeRequest: false` (one range at a time, as the GitHub provider asks) and KEEPS
`publisherName`. The helpers are in `scripts/win-qa/` (each file says how to use it);
`scripts/win-qa/vm.sh` runs them from the rig (`setup`, `shot <name>`, `uia <name> <process>
[-Press '"Next >"']`, `desk <program> [args]`, `ps <helper> [args]`; pictures land in
`$QA_SHOTS`; `QA_WIN` is the helpers' folder on the VM, `C:\Users\<user>\legion-qa`: set it, or
vm.sh reads the VM's own profile path and stops with a plain line when it cannot). The
VM's desktop session may be shared with other work, such as Word renders: put everything back
afterwards (last step).

1. Two signed builds of the same commit, the newer one a throwaway version that is never
   committed: `scripts/build-win-vm.sh` (say 0.9.0, a release build) and
   `scripts/build-win-vm.sh --test-version 0.9.1` (a test build; the release script refuses it).
   Run both through `~/.local/bin/rig-queue run --threads 8 ...`.
2. Feeds on the rig: `node scripts/win-qa/make-feed.mjs good <0.8.1 folder> <feeds>/good` (with
   `LEGION_FEED_OLD_BUILD=<0.8.0 folder>` so the old block map is there too), and the bad ones,
   each offering a version above the installed one: `make-feed.mjs unsigned|selfsigned <0.8.1
   folder> <feeds>/<name> 0.8.2`, `make-feed.mjs otherpublisher <any validly signed .exe of
   another publisher> <feeds>/otherpub 0.8.2` (the build VM's portable `node.exe`, signed by the
   OpenJS Foundation, serves). In a bad feed `latest.yml` matches the bad file, so only the
   signature check can stop it.
3. Serve them, one port each, and lend the ports to the VM, plus DevTools back:
   `node scripts/win-qa/feed-server.mjs <feed> <port> <log>` per feed, then
   `ssh -N -R 127.0.0.1:<port>:127.0.0.1:<port> ... -L 127.0.0.1:9460:127.0.0.1:9460 <build VM>`.
   The feed logs show every request the app made.
4. Back up and remove what the VM has (`%APPDATA%\Legion PDF`,
   `%LOCALAPPDATA%\legion-librarius-updater`, an installed copy: `Uninstall Legion PDF.exe /S`),
   copy the installer over, `vm.sh ps download-copy.ps1 -Installer <path>` (Mark of the Web) and
   `vm.sh desk explorer.exe <Downloads path>`: SmartScreen, `vm.sh uia x smartscreen,CHXSmartScreen
   -Press '"More info"'`, then `'"Run anyway"'`, then the installer's pages with
   `vm.sh uia x LegionPDF-0.8.0-Setup -Press '"Next >"'` / `Install` / `-Untick '"Run Legion
   PDF"' -Press Finish`, a `vm.sh shot` after each.
5. `vm.sh ps point-feed.ps1 -Port <good port>`, then start the installed RELEASE build from its
   Start-menu shortcut (`vm.sh desk explorer.exe '<Start Menu>\Programs\Legion PDF.lnk'`) and
   open a document the way a double-click does (`vm.sh desk conhost.exe '--headless powershell
   ... shell-open.ps1 -Path <file>'`). Make an unsaved change through UI Automation (All tools,
   Rotate pages, Rotate right), then press, by name: "Legion PDF 0.9.1 is available" (the
   triangle; its name is its tooltip), "Update now", "Restart and install", "Save all and
   restart", a `vm.sh shot` after each. Afterwards `vm.sh ps state.ps1` (version, registry,
   shortcuts), `%APPDATA%\Legion PDF\logs\updates.log`, the updater cache folder (no `pending\`
   within about 5 s of the new version starting) and `Get-AuthenticodeSignature` over the
   install folder.
6. For each bad feed, against the now installed TEST build: close the app (`vm.sh uia x
   '"Legion PDF"' -CloseWindow`), point it at the feed, start it with
   `--remote-debugging-port=9460`, then `cdp.mjs 9460`: All tools, Check for updates,
   `[data-update-badge]`, Update now, read `[data-update-popover]` and the log; `pending\` must
   hold no new installer and the installed version must be unchanged.
7. Put the VM back: uninstall, reinstall what was there, restore the backups, delete
   `%USERPROFILE%\legion-qa` and the Downloads copy, `display-scale.ps1 -Percent 100` and
   `display-resolution.ps1 -Width 1280 -Height 800` if you changed them; `state.ps1` before
   and after must read the same.

## Release checklist (for the owner's agents)

Every step on the rig, from the repo root, on the commit that will be released. Stop at the
first step that is not green and say which; nothing here publishes until step 8.

1. **Everything to ship is merged on `main`**, the worktree is clean (`git status`), and
   `npm ci` has run in a real `node_modules` (then `node node_modules/electron/install.js` and
   `node node_modules/esbuild/install.js`, docs/TROUBLESHOOTING.md).
2. **Version and notes.** `npm version --no-git-tag-version <x.y.z>` (package.json and the
   lock file; an installed copy only takes a version greater than its own), `node
   scripts/third-party-notices.mjs` (then `--check`, and both again with `--mac`), and `docs/releases/<x.y.z>.md`: plain
   English for an attorney, fictional examples only, and its first three lines are what the
   update card shows (`electron/services/updater/release-notes.test.ts` holds them to three
   whole lines). One commit.
3. **The whole suite**, not only what a change reaches:
   `npm run typecheck && npm run lint` and
   `~/.local/bin/rig-queue run --threads 8 --label "legion-pdf: release suite" -- npm test`.
4. **The red team**: `npm run build`, then
   `REDTEAM_APP=$PWD ~/.local/bin/rig-queue run --threads 12 --label "legion-pdf: red team" -- ~/.cache/legion-pdf-redteam/run.sh $PWD`.
   Exit 0 only (1 = something removed was recoverable; 2 = the harness could not prove a check).
5. **The release proof**: `npm run release:proof` (docs/references/release-proof.md). Exit 0
   only; read the table when it is anything else.
6. **The signed builds**, both from this commit, with `LEGION_PDF_SIGNING_CONF` set when the
   signing settings file is not at `~/.config/legion-pdf/signing.conf` (a release build stops
   without one, naming the path it looked at):
   `~/.local/bin/rig-queue run --threads 8 --label "legion-pdf: release build" -- scripts/build-win-vm.sh`
   and, for the update test, `... -- scripts/build-win-vm.sh --test-version <x.y.z+1>`. Each must
   end with `done: ...` and its `SUMMARY.txt` must say the version, `kind release` (or `kind
   test`), the three fuses `off`, "every program and library checked: 72 files, 70 signed by
   Arthur Rothrock" (the count moves with Electron or Tesseract; "70 of 72" is two Microsoft
   libraries) and "latest.yml matches the installer". `FAILED at step ...` prints its own
   `--resume` line.
7. **The Windows smoke test** on the build VM, by "Proving it on Windows" above and the
   list in "Proof (2026-12-15)" below: back up and put back the VM's own Legion PDF; install
   the release build from Downloads (SmartScreen, the four installer pages); launch hardening
   (each refused switch, a refused second launch, `-- "%1"` for a dash-leading name); every way
   a file opens (double-click, Open with, second double-click as a tab, drag from Explorer, the
   recent list, a UNC path in the Open dialog); the jobs (Edit text on a Print to PDF and a Word
   PDF, search-and-redact then reopen and search, Remove hidden information with its render
   test, Bates on 50 pages, Combine with a Word file and a picture, text recognition, Print to
   Microsoft Print to PDF, comments summary opened in Word); the plain sentences (`.exe` name,
   read-only, too long, open elsewhere); About, Licenses, Privacy, Send feedback, Check for
   updates; dark theme and 150%; the signed update to the test build with its unsaved-work
   guard and the cache cleared; the three refused feeds; the upgrade from the public 0.7.0;
   uninstall; `state.ps1` before = after.
8. **Only on the owner's word:** `scripts/release-github.sh release/vm-<stamp>
   docs/releases/<x.y.z>.md`. It refuses a folder with `TEST-BUILD.txt`, one without
   `SUMMARY.txt`, one whose `SUMMARY.txt` does not say `kind release`, and one whose
   `SUMMARY.txt` does not say every program and library was checked and signed; it re-checks
   `latest.yml` against the installer, copies the installer to `LegionPDF-Setup.exe` (and stops
   if the copy's hash differs), makes release `v<x.y.z>` at the built commit, and compares
   GitHub's own hash of every file with the one sent. The release carries four files (plus the
   Mac's, when there is a Mac build). Within about four hours (or 30 s after a colleague next opens the app)
   every copy from 0.9.0 on shows the triangle. A 0.7.0 copy has no updater: its users install
   by hand once.
9. **Afterwards**: open the release page and check that the release carries four files
   (`LegionPDF-<version>-Setup.exe`, its `.blockmap`, `latest.yml`, `LegionPDF-Setup.exe`), and
   that https://github.com/CasusBelli1337/legion-pdf/releases/latest/download/LegionPDF-Setup.exe
   downloads; on the VM,
   install the copy downloaded from GitHub (not the local one) and confirm "Check for updates"
   now says "Legion PDF is up to date" (before the first release with a `latest.yml` it says
   "Could not check for updates right now", because GitHub answers 404).
10. A bad release cannot be rolled back by publishing an older version (downgrades are
    refused). Delete the release on GitHub so fewer copies take it, and ship a newer fixed one.

## Unsigned builds: what actually happens

Facts read from the code that ships (electron-updater 6.8.11, electron-builder 26.15.3), plus
what was measured on the Windows VM for another program signed by the same identity (same
Windows, 2026-11-24):

- **electron-updater checks only the SHA-512 when the build is unsigned.** Its signature check
  (`NsisUpdater.verifySignature`, `node_modules/electron-updater/out/NsisUpdater.js`) returns
  "fine" when `app-update.yml` has no `publisherName`, and electron-builder writes a
  `publisherName` only when it knows one (`win.signtoolOptions.publisherName` or the signing
  certificate: `app-builder-lib/out/publish/PublishManager.js`,
  `getAppUpdatePublishConfiguration`). The SHA-512 in `latest.yml` still catches a damaged
  download (`ERR_CHECKSUM_MISMATCH`, proven in the QA run), but not a tampered release: whoever
  can replace the installer on GitHub can replace `latest.yml` too.
- **With a `publisherName`**, the download must pass `Get-AuthenticodeSignature`: status Valid
  and the signer's subject matching (`windowsExecutableCodeSignatureVerifier.js`), or the file
  is deleted and the update refused (`ERR_UPDATER_INVALID_SIGNATURE`; the card then says "not
  signed by Legion PDF's publisher ... nothing was installed").
- **The update installer is started directly** (`spawn`, detached: `BaseUpdater.spawnLog`,
  `NsisUpdater.doInstall`) from a file electron-updater wrote itself; nothing in electron-updater
  sets the Mark of the Web. SmartScreen's warning keys on that mark, so an update does not
  raise it (seen for a signed update on the VM, 2026-12-14; not measured for an unsigned one).
- **The first install does get SmartScreen**, because a browser download carries the mark.
  Measured wording (that other program, 2026-11-24): "Windows protected your PC. Microsoft Defender
  SmartScreen prevented an unrecognized app from starting." Under "More info": **"Publisher:
  Unknown publisher"** and **Run anyway**.
- **Smart App Control**, where a colleague's Windows has it enforcing, blocks unsigned programs
  outright, including this installer, the app and its updates (seen on our own build machine,
  docs/TROUBLESHOOTING.md, "Windows packaging blocked by Smart App Control").

## Signed builds

**Route**: the publisher's Microsoft Artifact Signing certificate (the service once called
Trusted Signing). `jsign` signs from the rig: it asks Azure for a token with
the app registration's credentials and Azure signs the file's digest; the key never leaves
Azure. `osslsigncode` proves each file: the chain up to Microsoft's root (a copy is in
`scripts/signing/microsoft-identity-verification-root-2020.pem`, SHA-1 `F40042E2...C3BFA2`),
the revocation lists, the signer, and a trusted timestamp from
`http://timestamp.acs.microsoft.com` (the certificates last three days; without a timestamp a
signature would stop counting within the week). Both tools must be installed on the machine that
runs the build; `scripts/signing/sign-windows.mjs` looks for them in `~/.local/bin` first, then on
`PATH`, and says by name which one is missing.

**What is signed, and when** (`#seam:win-signing-tiers` for the tiers): every program and
library the installer carries, 72 files in 0.8.0, except two Microsoft libraries that already
carry Microsoft's own valid signature.

1. Before electron-builder starts, `scripts/signing/prepare-nsis.mjs` copies electron-builder's
   NSIS bundles into the build folder and signs NSIS's plugin libraries (`System.dll`,
   `nsExec.dll`, `nsDialogs.dll`, `nsis7z.dll`, `StdUtils.dll`, `UAC.dll`, `WinShell.dll`, ...)
   and `elevate.exe` there; the build points electron-builder at that copy
   (`ELECTRON_BUILDER_NSIS_DIR`, `ELECTRON_BUILDER_NSIS_RESOURCES_DIR`). makensis packs those
   plugins into the installer and the uninstaller, and Windows loads them from a temp folder.
2. Everything in the app folder, as electron-builder lays it out (`win.signExts: [.dll,
   .node]` adds libraries to its `.exe`): `Legion PDF.exe` right after its icon and version are
   stamped, Electron's libraries (`ffmpeg.dll`, `libEGL.dll`, `libGLESv2.dll`,
   `vk_swiftshader.dll`, `vulkan-1.dll`, `dxcompiler.dll`), the canvas addon
   (`skia.win32-x64-msvc.node`) and the bundled Tesseract (`tesseract.exe` and its 59
   libraries).
3. The uninstaller, while NSIS builds the installer; then `LegionPDF-<version>-Setup.exe`, last.

All of it through electron-builder's own sign hook (`win.signtoolOptions.sign` =
`scripts/signing/builder-sign-hook.mjs`). That is what keeps updates working:
electron-builder hashes the installer into `latest.yml` and the `.blockmap` AFTER the hook has
signed it. Signing after the build would change the installer's bytes and every copy would
refuse the update; `scripts/signing/check-latest-yml.mjs` (run by both build and release
scripts) catches exactly that.

Our own three programs are always signed. Any third-party file is first shown to Windows
(`Get-AuthenticodeSignature`, in the hook on the build VM): a maker's signature Windows accepts
is kept (`d3dcompiler_47.dll` and `dxil.dll`, "Microsoft Windows"); anything unsigned, or signed
in a way Windows rejects, is signed by us. The stock `tesseract.exe` and `libtesseract-5.dll`
are the second kind: UB Mannheim signed them on 2024-06-06 with a certificate that had expired
on 2023-12-09, and Windows says `UnknownError`. Third-party files are the same bytes build after
build, so the signing service keeps each one it signed (`~/.cache/legion-pdf/signing-cache/`,
keyed by the SHA-256 of the file as it arrived, `scripts/signing/sign-cache.mjs`) and hands the
signed copy out again after proving it once more; a later build pays for three signatures (the
app, the uninstaller, the installer). The first build after a new Electron, Tesseract or NSIS
pays for the new files once (0.8.0's first build: 89 signatures).

**The gate.** `scripts/signing/check-shipped.mjs` (run by `build-win-vm.sh` on every signed
build) takes the installer apart with 7z and checks every `.exe`, `.dll` and `.node` in it:
each `.exe` must be signed by `WIN_SIGNER` with a trusted timestamp (osslsigncode, chain to
Microsoft's root, revocation lists); each library must be ours too, or carry a maker's signature
that Windows itself accepted on the build VM (matched by SHA-256 to what the VM reported). Any
other file stops the build, naming it. Unit tests: `signature-check.test.ts` (the rules),
`check-shipped.test.ts`, `builder-sign-hook.test.ts`.

**Where it happens.** The installer is built on the Windows build VM; the signing secret
stays on the rig. `scripts/build-win-vm.sh` starts `scripts/signing/sign-server.mjs` on the
rig (127.0.0.1 only, a one-time token), opens the build's SSH session with a reverse tunnel to
it, and hands the VM the token on stdin (never a command line, never the VM's disk). On the VM,
the hook sends each of the three programs through the tunnel, and the rig signs, proves and
returns it. Any failure stops the build with a line naming the file.

**The settings file.** Your signing settings file, in the shape of
`scripts/signing/signing.example.conf` (whose values are placeholders: never copy real values
into the repository, a log or a command line). Keep it outside every repository, at mode 600.
The build reads the file `LEGION_PDF_SIGNING_CONF` names, else `~/.config/legion-pdf/signing.conf`
(`DEFAULT_CONF` in `scripts/signing/signing-config.mjs`). Where the file sits elsewhere (one
identity's file shared with another product, so its secret is renewed in one place), point at it
in the shell that builds: `export LEGION_PDF_SIGNING_CONF=/path/to/signing.conf`.

- **No file, release build:** the build stops before it starts, with the path it looked at and
  whether the variable was set. A release must never go out unsigned by accident: once signed
  copies are out, every signed copy refuses an unsigned update.
- **No file, `--test-version` build:** it goes on unsigned and says
  `not signed (...): Windows will say "Unknown publisher" for ...`.
- **A file saying `WIN_SIGNING=none`:** unsigned on purpose, release or not;
  `scripts/release-github.sh` still refuses to publish it.

`node scripts/signing/sign-windows.mjs --plan` says what a release build would do (`--plan
--test` for a test build; no values printed); `--verify LOG FILE...` proves files without
signing (free).

**The updater demands it from then on.** A signed build gets
`signtoolOptions.publisherName` (`CN=<WIN_SIGNER>` by default, or `WIN_PUBLISHER` for the
certificate's full subject), which electron-builder writes into `app-update.yml`. An installed
signed copy then refuses any update not signed by that publisher. An unsigned build carries no
publisher, so unsigned and test feeds keep working. Mind the order: once signed copies are out,
every later release must be signed too (an unsigned one would be refused, with the releases
page as the way out). electron-updater compares only the parts of the subject that
`publisherName` names: with the default `CN=Arthur Rothrock` a validly signed file from any
publicly trusted CA whose certificate also says CN=Arthur Rothrock would pass.
`WIN_PUBLISHER=CN=Arthur Rothrock, O=Arthur Rothrock, L=San Jose, S=ca, C=US` (the subject
Windows reported on 2026-12-14) narrows that to the full name and place; it is the owner's
setting to change in the signing file.

**What Windows shows** (measured for Legion PDF 0.8.0 on the VM, 2026-12-14, the installer
copied into Downloads with the Mark of the Web and opened from Explorer): SmartScreen still
stops a freshly downloaded signed installer until the identity has reputation: "Windows
protected your PC. Microsoft Defender SmartScreen prevented an unrecognized app from starting.
Running this app might put your PC at risk." with **More info** and **Don't run**; under More
info: "App: LegionPDF-0.8.0-Setup.exe", "Publisher: US, ca, San Jose, Arthur Rothrock, Arthur
Rothrock", and **Run anyway** (an unsigned file says "Unknown publisher", measured for the
other program). Reputation builds on the identity and carries from release to release; nobody can
promise the day the blue screen stops. An update does not meet SmartScreen: the installer it
downloads carries no Mark of the Web (seen: no prompt during the 0.8.0 → 0.8.1 update).


**The owner should decide.**

- **The publisher reads "Arthur Rothrock", not "Legion".** The certificate profile is for an
  individual. Showing "Legion LegalTech" means an organization identity in Artifact Signing
  (Azure checks the company's records), then a new certificate profile, and `SIGNING_PROFILE`,
  `WIN_SIGNER` (and `WIN_PUBLISHER`) in a Legion signing file. Installed copies would then need
  one release signed under the old name that lists both publishers before switching.
- **The client secret expires about 2027-05-23.** A build after that stops at the first file
  with "signing failed ... its secret has expired". To renew, in the Azure portal: Microsoft
  Entra ID, App registrations, the app whose Application (client) ID is `AZURE_CLIENT_ID` in
  the signing file, Certificates & secrets, New client secret; copy its Value (shown once)
  over the `AZURE_CLIENT_SECRET=` line, keep the file at mode 600, delete the old secret. The
  role on the certificate profile belongs to the app and does not expire.
- **Cost.** No new subscription: Legion PDF uses the publisher's existing Artifact Signing plan
  (5,000 signatures a month). A build signs three files of its own, one jsign call
  each, and each call also fetches the certificate: about six units a build. The third-party
  files come from the signing cache; the first build after a new Electron, Tesseract or NSIS
  signs those once (89 calls for 0.8.0's first build, about 180 units). The alternatives (an OV or
  EV certificate from a public CA, a yearly fee and a hardware token or cloud HSM) would only
  matter if the Azure identity were given up.
- **A signed build needs the network** (Azure, the timestamp server, Microsoft's revocation
  lists); without it the build stops and says so.

### Helpers for a person's own laptop

Used 2026-12-27 on two laptops whose owner keeps working on them, so nothing of theirs is moved,
photographed, typed into or left changed (`scripts/win-qa/`):

- `keep-install.ps1`: copies the Legion PDF already there (program, settings, update cache,
  shortcuts, registry), puts it back after the test build is uninstalled, and compares every file.
- `shot-window.ps1`: a picture of our own window only, even when covered, and a resize to an exact
  size. `sampler.ps1`: memory and CPU once a second, ending with the app it watches, and stopping
  that app when free memory stays under a floor. `burn.ps1` and `ballast.ps1`: a busy CPU and short
  memory, for the length of one test.
- `uia.ps1 -Dialog -SetName '"File name:"' -ValueFile <file> -Press Save` answers a Save As box
  without the keyboard, and presses nothing unless the box reads back the name it was given.
- The Desktop folder is often inside OneDrive, so an installer's desktop shortcut can reach the
  owner's other PCs: `state.ps1` now asks Windows where the Desktop is.
- Start a second launch with the same `--user-data-dir` as the first, or it opens a second copy of
  the app on the person's own settings.

### Proof (2026-12-14, signed 0.8.0 and a throwaway 0.8.1 on the VM, nothing published)

**Builds.** `scripts/build-win-vm.sh` from a clean state (no build folder on the VM, an empty
signing cache) on commit `b9273f5e`: 5 minutes, 89 jsign calls, "every program and library
checked: 72 files, 70 signed by Arthur Rothrock" plus Microsoft's `d3dcompiler_47.dll` and
`dxil.dll` kept. A second build forced to fail (a placeholder signing file: it stopped at
`Legion PDF.exe` with "signing failed", naming the log and printing the `--resume` line), then
resumed with the real file: `npm ci` skipped, the third-party files from the cache, 2 minutes,
same checks. The final pair, commit `0b9738dc` (3 minutes each, 3 real signatures each):
`LegionPDF-0.8.0-Setup.exe` 177,263,776 bytes, SHA-256 `10275a01...68cac57`;
`LegionPDF-0.8.1-Setup.exe` (TEST BUILD) 177,263,808 bytes, SHA-256 `bbaf61d9...aac302`.
Logs: `release/vm-<stamp>/run.log` beside each (git-ignored).

**A colleague's first install** (0.8.0, downloaded copy, desktop session): SmartScreen as
quoted above; Run anyway; "Choose Installation Options" (Only for me (<user>) preselected,
"Anyone who uses this computer (all users)" offered), "Choose Install Location"
(`C:\Users\<user>\AppData\Local\Programs\Legion PDF`, 672.1 MB), Installing, "Completing
Legion PDF Setup" with "Run Legion PDF" ticked. No administrator prompt; about 20 s. Start menu
and desktop shortcuts, the L icon on the window, taskbar and Start search; `.pdf` added to the
"Open with" list (`HKCU\Software\Classes\.pdf\OpenWithProgids` = "PDF Document", command
`"...\Legion PDF.exe" "%1"`) while the default stayed Microsoft Edge (`UserChoice` MSEdgePDF,
before and after install and update); 37 Explorer verbs. First launch: the window 787 ms after
the program started. Installed files: 62 programs and libraries Valid, signed Arthur Rothrock,
2 Valid, Microsoft.

**The update** (installed 0.8.0 pointed at the local feed):

- Quiet check 30 s after start: one `GET /latest.yml`, then the yellow triangle, tooltip
  "Legion PDF 0.8.1 is available"; nothing else on screen. The card; Not now (triangle stays).
- A PDF opened the way a double-click does (the registered command, second launch) joined the
  running window as a tab; a page turned, footer "UNSAVED CHANGES".
- Update now: a differential download, "File has 105 changed blocks ... To download:
  2,150.87 KB (1%)" of 173,109 KB, in 12 range requests (the copy the installer keeps in
  `%LOCALAPPDATA%\legion-librarius-updater\installer.exe` is the old file). "Downloading 73%",
  then "ready to install". The log: "Verifying signature ...", passed.
- Restart and install with the unsaved page: refused, "pleading-fixture.pdf has unsaved
  changes. Save it first – Legion PDF closes to install the update and never restarts over
  unsaved work." with Save all and restart. Pressed: the file was saved (page 2 rotated 90 in
  the saved PDF), the app closed within 2 s, the 0.8.1 installer and the old uninstaller ran
  silently, and 0.8.1 was on screen 16 s after the press. Registry and `Legion PDF.exe`
  version 0.8.1; the update put the GitHub `app-update.yml` back.

**Refused updates** (installed 0.8.1, each feed offering 0.8.2 with a true `latest.yml`): the
card "Legion PDF 0.8.2 did not download – The download is not signed by Legion PDF's
publisher, so it was thrown away and nothing was installed.", `pending\` empty, 0.8.1 still
installed, for all three: unsigned (Windows status 2, "not digitally signed"); re-signed with a
self-made certificate named "CN=Arthur Rothrock" (status 1, "terminated in a root certificate
which is not trusted"); validly signed by the OpenJS Foundation (status 0 "Signature verified",
subject not ours).

**Before any release exists with a `latest.yml`**, every installed copy's quiet check gets a
404 from GitHub (the latest release, v0.7.0, has none) and logs it, with response headers, in
`updates.log`; nothing is shown. Harmless, and gone with the first release made by
`scripts/release-github.sh`.

Pictures and logs from this run were kept outside the repo with the lane's report.

Not proven: Smart App Control with a signed build (it is off on the VM: policy state 0); the
real GitHub path end to end (needs a published release); the unsigned path of
`build-win-vm.sh` end to end (its hook path is unit-tested). An update over a copy installed
for all users cannot happen any more: since 2026-12-14 the installer is per-user only
(`build/installer.nsh`, `customInstallMode`), so the "Choose Installation Options" page above
is gone, and its pictures and words are Legion's own (`npm run build:installer-art`).

### Proof (2026-12-15, the 0.9.0 release candidate on the VM, nothing published)

**Builds.** Commit `493b5eb1` (the release candidate): `LegionPDF-0.9.0-Setup.exe` (release)
192,007,008 bytes, SHA-256 `a35adf69...df13f8ea`; `LegionPDF-0.9.1-Setup.exe` (test) 192,006,936
bytes, SHA-256 `e3cf8306...5710c4e67`. Each: "every program and library checked: 72 files, 70
signed by Arthur Rothrock" plus Microsoft's `d3dcompiler_47.dll` and `dxil.dll`; `latest.yml`
matches; licence and notices in the install folder; fuses read back from `Legion PDF.exe`:
RunAsNode, EnableNodeOptionsEnvironmentVariable and EnableNodeCliInspectArguments all off. The
first build after Electron 43.9.2 paid 88 signatures; later builds about 3 minutes each. One
`osslsigncode verify` hung 10 minutes on a revocation-list fetch: verify now gives up after 90 s
and tries three times (`scripts/signing/sign-windows.mjs`).

**Installer** (downloaded copy with the Mark of the Web, opened from Explorer): SmartScreen
"Windows protected your PC" with More info: "Publisher: US, ca, San Jose, Arthur Rothrock,
Arthur Rothrock", Run anyway. Pages: "Install Legion PDF" (welcome, Legion picture), "Choose
Install Location" ("Legion PDF is installed for you alone ... needs no administrator",
`C:\Users\<user>\AppData\Local\Programs\Legion PDF`, 692.7 MB), "Legion PDF is installed"
(Open Legion PDF now). No administrator prompt. Two installer defects found and fixed in this
run: `< Back` on the folder page used to close the installer silently (now a welcome page comes
first and Back returns to it), and the finish page's tick box covered the last three lines of
its text (now four lines). Installed: 62 programs and libraries Valid, Arthur Rothrock; 2 Valid,
Microsoft. Start menu and desktop shortcuts; open command `"...\Legion PDF.exe" -- "%1"`; 37
Explorer verbs; the default PDF app stayed Microsoft Edge.

**Launch hardening, release build.** Each of these showed "Legion PDF did not start" (the
switch named, why, and the way back) and the process ended at OK, with nothing listening and
`GET http://127.0.0.1:9222/json/version` refused while the box was up: `--remote-debugging-port=9222
<file>`, `/remote-debugging-port=9222`, `--REMOTE-DEBUGGING-PORT=9222`, `--remote-allow-origins=*`,
`--inspect <file>`, `--inspect-brk=9229`, `--no-sandbox`, `"--no-sandbox"`,
`--log-net-log=<file>` (no file written). The same launch while the app ran: the box from the
second process, the running window untouched (no tab, no port). The TEST build started with
`--remote-debugging-port=9460` listened and was driven over DevTools.

**Opening files, release build.** The registered command (`shell-open.ps1`, ShellExecuteEx with
the "PDF Document" class, as Open with and a double-click do) opened `O’Brien – déposition.pdf`
(U+2019, U+2013, U+00E9) with its name intact; a second one joined the running window as a tab;
`-report.pdf` opened as a file (`-- "%1"`), while `Legion PDF.exe -report.pdf` typed by hand is
read as a switch and ignored. Dragged from Explorer with the real mouse: opened as a tab. The
recent list (started from the Start menu): opened. `\\localhost\c$\...\unc-share.pdf` typed in
the Open dialog: opened. Explorer's own right-click "Open with" submenu could not be reached
through UI Automation (the menu closes when "Open with" is invoked); the class-based open above
is the command that menu runs. Cold start from the desktop shortcut: the titled window 525 ms
after the process started (a warm disk; a first start after a reboot was not measured). Memory,
all four processes: 188 MB private (380 MB working set) idle with no document after 45 s; 255 MB
private with a 500-page file open (first pages drawn; scrolling to the end was not measured).

**The jobs** (on the test build of the same commit, over DevTools, unless said):
- Edit text on a Microsoft Print to PDF file: the edit box said "Editing in the document's own
  font, CIDFont+F1 12 pt." and its text was 21.44 px at 179% zoom, the same as the page's own
  text layer (21.44 px), weight 400, inside the outline; a sentence added, applied, saved, and
  `pdftotext` reads it back. On a Word "Save as PDF" file: 22.08 px against 22.08 px at 184%; a
  longer sentence was refused in plain words ("needs 1 more line ... Shorten it by about 6
  characters, or use Cover and retype"), a same-length change applied and saved. No huge font.
- Search and redact "Northwind" (9) and "4417-2290" (3) on 3 pages: report "0 copies left that
  can be read or copied"; Save As through the Windows dialog; reopened and searched: "No
  instances of that term were found" for both, while "Pemberton" (not redacted) is found 6 times
  in the text that the bundled Tesseract put back.
- Remove hidden information on a Word PDF with white and 1-point text: checklist "Text nobody
  can see ... pages 1–2", Remove, receipt with the render test ("Each of the 2 changed pages was
  drawn before and after the removal, at 300 dots per inch ... the pictures are identical") in
  3.6 s from the click to the receipt. On a Word PDF with nothing hidden: properties only, 1.6 s.
- Bates on 50 pages: "Stamped LGN000001 through LGN000050 on 50 pages", saved; pages 1, 25, 50
  read back LGN000001, LGN000025, LGN000050.
- Combine through Explorer's "Combine in Legion PDF" verb on a PDF, `O’Brien's memo.docx` and a
  PNG: the panel listed all three; "Combined 3 files into one 4-page document" in 7.7 s with
  Word converting the memo through the PowerShell path.
- Recognize text (OCR) on a 4-page scan: "Added searchable text to 4 pages – 1,092 words" in
  about 2 s; no Tesseract is installed on the VM, so only the bundled one can have run.
- Print (release build): Windows' print dialog with Microsoft Print to PDF; the saved PDF has
  the 3 pages in order.
- Comments summary to Word: the `.docx` opened in Microsoft Word (landscape, the table within
  the margins).
- Plain sentences (release build): Save As `exhibit.exe` became `exhibit.exe.pdf`; a path of
  360 characters: "That folder and name together are longer than Windows allows (260
  characters), so nothing was saved..."; Save over a file another program holds open, and over a
  read-only file: "Legion PDF cannot save “...” there. The file or its folder is read-only, or the
  file is open in another program. Use Save As ..." (the file unchanged). A read-only FOLDER or
  file chosen in Save As is caught by Windows' own dialog first.
- About (version 0.9.0, Electron 43.9.2, Chromium 150), Licenses (THIRD-PARTY-NOTICES.txt in
  Notepad), Privacy, Send feedback ("Saved on this PC. This copy of Legion PDF has no feedback
  address yet..."), quitting with 7 unsaved documents (names them; Save all and quit / Quit
  without saving / Cancel). Dark theme throughout; 150% display scaling, maximized: the toolbar,
  All tools pane and document laid out without clipping.

**Updates.** Check for updates against a feed offering the same version: "Legion PDF is up to
date"; against GitHub today: "Could not check for updates right now – Legion PDF will try again
later." (no release has a `latest.yml` yet). Installed release 0.9.0 pointed at the 0.9.1 feed,
started from the Start menu: the triangle "Legion PDF 0.9.1 is available" at the 30 s check; the
card; Update now: a differential download of 2,495 KB of 187,507 KB in 12 range requests,
"Verifying signature", ready; Restart and install with a rotated page unsaved: refused, naming
the file, with Save all and restart; pressed: saved, closed, and 0.9.1 on screen and in the
registry 13 s later. The downloaded installer: "still in use; trying again later" at the first
start, "Removed the installer for 0.9.1" 5 s after (the earlier code left it, EPERM, for good).
Refused, each offering 0.9.2 with a true `latest.yml`: unsigned, self-signed as "CN=Arthur
Rothrock", and validly signed by the OpenJS Foundation: "Legion PDF 0.9.2 was not installed – The
update was downloaded but was not signed by Legion PDF's publisher, so nothing was installed.
Please tell whoever sent you Legion PDF.", nothing left in `pending\`, 0.9.1 still installed.

**From the public 0.7.0** (the VM's copy has the same SHA-256 as the GitHub asset): with 0.7.0
holding a dark theme, two recent files and a saved signature, the 0.9.0 installer run over it:
0.9.0 opened dark with both recent files listed; the signature's picture and `index.json` stayed
in `%APPDATA%\Legion PDF\signatures` in the format 0.9.0 reads (not opened in 0.9.0's signature
panel); 0.7.0 has no Bates history to keep. The open command moved to `-- "%1"`.
Uninstall (from its own window, and silently): nothing left but `%APPDATA%\Legion PDF`.

**Network** (installed build, start-up + a PDF opened + idle to 225 s; `net-watch.ps1` on
Windows' own connection tables, and a net log from the test build): one connection, at 34 s,
from the network process to GitHub on 443. The net log's requests, all the update check:
`github.com/CasusBelli1337/legion-pdf/releases.atom`, `/releases/latest`,
`/releases/tag/v0.7.0`, `/releases/download/v0.7.0/latest.yml` (404), preceded by a lookup of
the name `wpad` (Windows' "automatically detect proxy settings", made by Chromium before its
first request). Nothing at start-up itself, nothing from the main process, and no spell-check
dictionary download (on Windows Chromium uses the system spell checker). A release build
refuses `--log-net-log`, so this needs a test build.

The VM was put back: 0.7.0 reinstalled, its settings and updater cache restored from the
backups, display at 100%, Word's recent lists and Windows' recent items cleared of this run's
files, `legion-qa` and the Downloads copy removed, no scheduled task left; `state.ps1` before and
after identical. Pictures and logs were kept outside the repo with the lane's report.

Not proven in this run: Smart App Control (off on the VM); the GitHub path end to end (needs a
published release); Explorer's right-click "Open with" submenu clicked by hand; a mapped drive
letter (the UNC path was); a first start after a reboot.

### The candidate (2026-12-15, commit `e1b722f7`, nothing published)

`ui-acrobat-wave` at `a2c0988` (the last UI and privacy lane merged) plus one installer wording
commit. Release build `release/vm-20261215-032711/LegionPDF-0.9.0-Setup.exe`: 192,012,784 bytes,
SHA-256 `5429ad32...61fa7e94`, `kind release`, fuses off, 72 files with 70 signed by Arthur
Rothrock and Microsoft's two. A test build of the same commit (`--test-version 0.9.0`,
`release/vm-20261215-033022`) was installed over it for the steps that read the page itself.
The updater did not change after the 2026-12-15 update proof (`git diff 493b5eb..e1b722f --
electron/services/updater` is empty), so that proof was not repeated.

Seen on the release build: installed over 0.7.0 from Downloads (SmartScreen, the welcome page,
the folder page, the finish page); a double-click, a second double-click as a tab, a drag from
Explorer; the default zoom on the VM's 1280×800 display: 150% (the new cap); Print with the
before-it-leaves notice ("1 layer on page 4 that you do not see on screen is set to print ...
This document has 2 comments and markups.") and the printed PDF's page 4 carrying the
print-only text; the E-signatures panel; Combine with `O’Brien's memo.docx`; the dark theme;
the uninstaller's last page ("Legion PDF is removed"). On the test build: Edit text, edit box
17.97 px against the page's 17.97 px (Print to PDF) and 18 px against 18 px (Word), both at
150%, saved and read back; search and redact then reopen ("No instances" for both terms, the
control term found 6 times); Remove hidden information on a Word PDF (one line, ticked) and on
the production file (comments, attachment and hidden layer ticked; "Content that shows only when
printed" unticked, and kept by choice in the receipt); E-sign's before-it-leaves strip ("This
PDF still carries ... author “Marcus Ashe” ...", Cancel pressed, nothing sent); text
recognition of 4 pages in about 3 s.

**Network, start-up + a PDF + idle** (release build: Windows' connection tables and its DNS
client log, `scripts/win-qa/dns-log.ps1`; test build: a net log). One connection, at 34 s, to
GitHub on 443, carrying the update check (`releases.atom`, `/releases/latest`,
`/releases/tag/v0.7.0`, `/releases/download/v0.7.0/latest.yml`). Nothing else for 246 s, and no
spell-check traffic. In the first 30 s: no connection and no request, but the network stack runs
Windows' "Automatically detect settings" proxy discovery as soon as it starts: a WPAD query
through the DHCP client (none offered, net error -348) and a lookup of the name `wpad` through
Windows' resolver (not found), repeated about 8 s later and again at the update check. These go
to the local network's DHCP and DNS servers, never to the internet, and they come from
Chromium's proxy service in Legion PDF's own network process, not from Windows by itself. A
route check towards a public IPv6 address (`UDP_CONNECT [2001:4860:4860::8888]:443`, failed)
sends no packet. The app could avoid the discovery by giving its own sessions a fixed proxy
setting (`session.setProxy({ mode: 'direct' })` on the window's session, where nothing needs the
network, keeping the system setting only for the updater's session) – not changed: it needs a
Windows test, and `direct` everywhere would break the update check behind a firm's mandatory
proxy. The main process's own requests (Centurion, e-sign, feedback) use Node's `fetch`, which
does not read Windows' proxy settings at all.
