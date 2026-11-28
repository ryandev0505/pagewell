# Contributing to Pagewell

Thanks for helping. Bug reports, ideas and pull requests are all welcome, in
English or in Chinese.

## Reporting a bug or asking for a feature

Open an [issue](https://github.com/ryandev0505/pagewell/issues/new/choose) and
pick the form that fits. For a bug, say which version of Pagewell and Windows
you use, what you did, and what happened. If a particular book shows the
problem, say where it comes from, but don't attach books you don't have the
right to share.

Security problems are different: please follow [SECURITY.md](SECURITY.md) and
don't open a public issue.

## Making a change

For anything bigger than a small fix, open an issue first so we can agree on
the approach before you spend time on it.

You need Windows 10 or 11 and Node.js 22.

```bash
npm install
npm run dev
```

Before you open a pull request, run the same checks as CI:

```bash
npm run typecheck
npm test
npm run e2e
```

- Add or update tests for what you change: unit tests in `tests/` for logic,
  end-to-end tests in `e2e/app.spec.ts` for user-facing behaviour.
- Follow the patterns already in the code. Don't add a dependency unless the
  existing stack can't do the job.
- Every user-facing string goes in `src/renderer/src/lib/i18n.ts`, in both
  Traditional Chinese and English.
- If you add, remove or update a package that ends up in the app, run
  `npm run notices` and commit the new `THIRD_PARTY_NOTICES.md`. CI fails when
  it is out of date.
- Only add fonts, icons, images or books that you have the right to use under
  a licence compatible with GPL-3.0. Test books must be in the public domain.
  Note where each one comes from (see `e2e/fixtures/README.md`).

## Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/):

```
fix: keep the page when the window is resized

Resizing right after opening a book re-rendered the first page. The
reader now waits for the first layout before it listens for resizes.
```

- A type (`feat`, `fix`, `test`, `docs`, `ci`, `build`, `refactor`, `chore`)
  and an imperative summary of 50 characters or fewer.
- A body wrapped at 72 characters that explains why the change is needed.
- One logical change per commit.

## Licence

Pagewell is licensed under GPL-3.0-or-later. By contributing, you agree that
your contribution is licensed under the same terms.
