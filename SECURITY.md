# Security policy

## Supported versions

Security fixes go into the latest release. Please update before reporting.

## Reporting a vulnerability

Please report security problems privately, not in a public issue. Use
**Report a vulnerability** on the
[Security tab](https://github.com/ryandev0505/pagewell/security) of this
repository, which opens a private advisory that only the maintainers can see.

Include:
- the Pagewell and Windows versions;
- what an attacker can do, and what they need (for example a crafted book
  file, or write access to a sync folder);
- steps or a file that reproduces it.

You should get a reply within a week. Once a fix is released, the advisory is
published with credit to you, unless you prefer otherwise.

## What counts

Pagewell opens files from anywhere and can keep its library in a shared cloud
folder, so these matter most:
- a book file (EPUB, PDF, TXT, audio) that runs code, reads or writes files
  outside the library, or reaches the network on its own;
- a crafted `library.json` or book data in a sync folder doing the same;
- a way for book content to reach the app's internal APIs (`window.folio`).
