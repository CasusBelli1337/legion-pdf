# Security policy

Legion PDF handles confidential legal documents, so we take security reports seriously.

## Reporting a vulnerability

Please do **not** open a public GitHub issue, discussion or pull request about a security
problem: everything there is public.

To report a vulnerability privately, use GitHub's private reporting: on the
[Security tab](https://github.com/CasusBelli1337/legion-pdf/security) of this repository, choose
**Report a vulnerability**. Only the maintainers can read what you send there.

Please include what you found, the Legion PDF version (All tools › About Legion PDF), your
Windows version, and the steps or a file that shows the problem. Never send a real client
document: a made-up PDF that shows the same behavior is enough.

We aim to acknowledge a report within five working days and to tell you what we will do
about it within thirty. We will credit you in the release notes unless you ask us not to.

## What counts

Anything that could expose or damage a user's documents or computer, for example:

- a redaction that leaves the redacted text, image or metadata recoverable;
- a crafted PDF or Office file that runs code, reads or writes files it should not, or
  reaches the network;
- a way around the update signature check (updates must be signed by the publisher named in
  the installed copy, docs/references/updates.md);
- the Anthropic API key or e-sign credentials leaving the encrypted store.

## Supported versions

Only the latest release receives fixes. Installed copies update themselves (with your
permission) from the
[releases page](https://github.com/CasusBelli1337/legion-pdf/releases/latest).
