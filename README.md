# ci-standard

Shared CI for every repository, in two tiers, and the branch rules that make it binding.

| Tier | Who | Jobs |
|---|---|---|
| lite | side projects (poker-settle, idea_note, cv-engine, QCv2, ...) | review gate, static checks, unit tests, security |
| product | Maneman | lite + sharded unit tests + sharded browser tests with quarantine |

## Pieces
- `.github/workflows/review-gate.yml`: the head commit must carry `claude-review` = success, posted by `/review` once
  the logic, security and UI reviewers pass. Every expensive job waits on it, so CI never runs on an unreviewed commit,
  and the branch rules require it, so nothing merges without it, whoever pushed.
- `node-ci.yml`: npm cache, lint, typecheck, build, unit tests in shards; on a PR only the tests related to the change
  (`vitest --changed <base>`), the whole suite on main. One `ci` job sums the matrix for the branch rules.
- `e2e.yml`: Playwright in shards, `--retries=0`; tests tagged `@quarantine` run in a job that never blocks.
- `security.yml`: gitleaks on the added commits, dependency review on PRs, CodeQL.
- `scripts/apply-ruleset.mjs <owner/repo> <checks...>`: PR required on the default branch (0 approvals, auto-merge
  keeps working), required checks, no force-push or deletion, linear history, no bypass for admins.
- `scripts/post-review-status.mjs`: posts `claude-review`; the harness runs it after `/review` and after each push.

## Adopting it in a repository
1. Copy `templates/caller-lite.yml` (or `caller-product.yml`) to `.github/workflows/ci.yml`; set OWNER.
2. `node scripts/apply-ruleset.mjs <owner/repo> "review / reviewed" "checks / ci" "security / no secrets"` (product: add `"e2e / e2e"`). A called workflow's check is named `<caller job> / <job>`.
3. Retire the repo's old workflows that the caller replaces.

## Before first use
- Pin the actions that carry a tag (`dependency-review-action@v4`, `codeql-action@v3`) and the gitleaks image to SHAs
  and a digest: `npx pinact run` for the actions. A tag can be moved under you; a SHA cannot.
- The repository must be public to be called from both accounts (techadmin-maneman, adwate-ui): GitHub lets a
  private reusable workflow be called only by repositories of the same owner.
- `gh` must be signed in (or switched, `gh auth switch`) to the account that owns the repo whose status it posts.
