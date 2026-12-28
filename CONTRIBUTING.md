# Contributing to Legion PDF

Thank you for helping. Legion PDF is used on confidential legal documents, so a few rules are
stricter here than in most projects.

## Build and run

You need Node.js 24 and Git.

```bash
npm ci
npm run dev          # run it from source, with hot reload
npm run build        # build the program into out/
```

If `npm ci` leaves Electron without its program, run `node node_modules/electron/install.js`. On
Linux, if Electron stops with a message about the "SUID sandbox helper", use
`npm run dev -- --noSandbox`.
How the code is laid out is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); the rules the code
follows are in [CLAUDE.md](CLAUDE.md).

## Before you open a pull request

```bash
npm run typecheck && npm run lint && npm test
```

All three must pass. New features need tests, and a bug fix needs a test that fails without the
fix. Tests sit next to the code they test (Vitest).

## The rules that are never bent

- **No silent data loss.** Every PDF operation checks its own output – pages in against pages
  out, no empty result, page ranges checked against the real document – and fails loudly
  instead of saving something incomplete.
- **Redaction is destruction.** Redacted pages are rebuilt, and the result is checked to prove
  the redacted words are gone. Never add a path that only draws a box over content.
- **The Anthropic key never reaches a file, a log or the window.** It stays in the main process,
  encrypted by the operating system.
- **Centurion checks why every answer stopped.** An answer cut off at its length limit is a
  failure, never something to show or save.
- **Slow work shows its progress** ("Page 12 of 65"), and every panel pushes the document aside
  instead of covering it.

## Fictional parties only

This repository is public. Test files, fixtures, examples and screenshots use made-up parties,
firms, people and case numbers only – never a real client, a real matter, a real person or a real
document. Use phone numbers in the 555-0100 to 555-0199 range and the reserved `.example` domain
for e-mail addresses.

## Reporting problems

- **Bugs and feature requests:** open an issue using one of the templates. Never attach a client
  document.
- **Security problems:** do not open a public issue. Follow [SECURITY.md](SECURITY.md).

By contributing, you agree that your contribution is licensed under the
[GNU Affero General Public License, version 3](LICENSE), like the rest of the project.
