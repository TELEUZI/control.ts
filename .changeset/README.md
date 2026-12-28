# Releasing control.ts

**Merge a feature PR to ship code to `main`. Merge the release PR when you want to publish to npm.**
Several feature PRs can share one release. Start feature branches from `main` and open PRs back to it.

| Stage       | You                                                                                   | Automation                                                                                     |
| ----------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Feature     | Write code, tests and a changeset. Open a PR.                                         | Git hooks check the commit. GitHub runs CI and benchmarks.                                     |
| Integration | An admin resolves outstanding discussions and squash-merges the PR.                   | GitHub deletes the remote feature branch. Changesets prepares or updates the release PR.       |
| Release     | Review versions and changelogs, approve workflow runs if prompted, then squash-merge. | GitHub Actions builds, checks and publishes packages, pushes tags and creates GitHub Releases. |

## 1. Start a feature branch

Run commands from the workspace root with the Node version in [`.nvmrc`](../.nvmrc) and the pnpm version pinned in [`package.json`](../package.json). The examples use a router feature.

```bash
git switch main
git pull --ff-only
git switch -c feat/router-redirects
pnpm install --frozen-lockfile
```

## 2. Describe the change for consumers

Run `pnpm run add-changeset`. Select the affected public packages, choose a bump for each and write a short changelog entry. Commit the generated Markdown file in `.changeset/` with the feature. Leave package versions and changelogs to the release bot.

| Bump    | Typical change                 | From `0.2.0` |
| ------- | ------------------------------ | ------------ |
| `patch` | Fix an active link comparison  | `0.2.1`      |
| `minor` | Add an optional navigation API | `0.3.0`      |
| `major` | Remove a public API            | `1.0.0`      |

A major bump from `0.x` starts the stable series. Review the [compatibility contract](../docs/compatibility-and-lifecycle.md) before choosing it. For breaking changes, describe how callers should migrate.

One changeset can cover multiple packages. For example, a feature that adds router redirects and fixes a related Signals issue could generate `.changeset/quiet-movies-run.md`.

```md
---
'@control.ts/router': minor
'@control.ts/signals': patch
---

Add redirect support to the router and prevent duplicate signal updates during redirects.
```

- **Follow-up commits** can update the same changeset. Use separate files for independent changes that deserve separate release notes.
- **No release needed** for a public package change such as a test-only fix? Run `pnpm exec changeset add --empty`, commit the file and explain the choice in the PR.
- **Private apps and tools** are excluded from versioning. Changes confined to them generally need no changeset.

## 3. Open and merge the feature PR

Review the diff, stage the intended files and check the planned releases. Replace the example paths and commit message with your own.

```bash
git status --short
git add -p packages/router packages/signals
git add .changeset/quiet-movies-run.md
git diff --cached
git commit -m "feat(router): support redirects"
git fetch origin main
pnpm exec changeset status --since=origin/main
git push -u origin feat/router-redirects
gh pr create --base main --fill
```

Use `git add` explicitly for new source and test files. Husky runs [lint-staged](../.lintstagedrc) for matching files and [commitlint](../commitlint.config.mjs) checks Conventional Commits. Review any formatting or lint fixes before pushing.

[CI](../.github/workflows/main.yml) runs on PRs targeting `main`. It checks for a changeset relative to the PR base, so an older pending release note cannot cover a new PR. It also runs lint, type checks, builds, tests, packed exports, generated HTML tag checks, bundle budgets and documentation examples.

Push fixes to the same branch. CI and [Benchmark](../.github/workflows/benchmark.yml) cancel superseded runs for that PR. Benchmark compares the PR with its base. Review its results and any CodeQL findings alongside the required CI job.

Only repository admins can merge. GitHub requires the **lint, types, build, test and package exports** check and resolved review conversations. The required approval count is zero. Use **Squash and merge**. Direct pushes, force pushes and deletion of `main` are blocked.

After merging, sync the local checkout with `git switch main`, `git pull --ff-only` and `git fetch --prune`. Pruning removes stale remote-tracking references. Local feature branches remain until you delete them. A squash creates a new commit, so check for unmerged local work before deleting a branch.

## 4. Choose when to publish

Every push to `main` starts [Release](../.github/workflows/release.yml). With pending changesets, the bot opens or refreshes **chore: release package(s)** from `changeset-release/main`. It updates versions, changelogs and affected internal dependencies, then removes the consumed changeset files in that PR.

Leave the release PR open to batch more work. For a package at `0.2.0`, two patches in the same release yield `0.2.1`. A patch and two minors yield `0.3.0`. Changesets keeps the notes and applies the highest requested bump once per package. Check the [configuration](./config.json) for internal dependency updates.

When ready to release, follow these steps.

1. Check the bot's diff, including the package list, versions and migration notes. For a new package, complete the [first publication setup](#first-publication-of-a-new-package) first.
2. If GitHub shows **Approve workflows to run** or `action_required`, review the bot commit and approve the CI and Benchmark runs. This permits the jobs to start. It does not merge the PR. The bot's version PR skips the changeset-presence check because it consumes the pending files.
3. Wait for CI and squash-merge the release PR. With no pending changesets, Release runs `pnpm exec changeset publish` after building and checking the packed exports. It attempts to publish any public workspace versions missing from npm. This can also happen on another push to `main` with no pending changesets.
4. Verify the [workflow run](https://github.com/TELEUZI/control.ts/actions/workflows/release.yml), [GitHub Releases](https://github.com/TELEUZI/control.ts/releases) and [tags](https://github.com/TELEUZI/control.ts/tags). Check the exact version and the `latest` tag for each published package as shown below.

```bash
pnpm view @control.ts/router@0.1.0 version
pnpm view @control.ts/router dist-tags
```

## First publication of a new package

Start at `0.0.0` with a minor changeset for `0.1.0`. Each new public package needs its own npm registration and [trusted publisher](https://docs.npmjs.com/trusted-publishers/). Existing packages keep their configuration across releases.

1. Verify the package name, repository URL, public access and packed contents. If the name is unregistered, [npm staged publishing](https://docs.npmjs.com/staged-publishing/) can register it. Staging a new name creates a public `0.0.0-stage` placeholder. Review the staged archive and its version before approving anything in npm. Leave the intended release version for GitHub Actions to publish.
2. In the npm package settings, add **GitHub Actions** under **Trusted Publisher**. Use owner `TELEUZI`, repository `control.ts`, workflow filename `release.yml` and environment `npm-release`. Enable **Allow npm publish**. Confirm with 2FA when prompted.
3. Merge the release PR while the publisher is pending validation. After the first successful OIDC publish, check that npm shows **Valid**. Only `main` can deploy to the GitHub environment. Routine releases need no stored `NPM_TOKEN` or interactive npm login.

## Recover a failed release

- **No release PR appeared.** Check the Release run for the latest push to `main`. Look for an existing bot PR and check whether any nonempty changesets remain.
- **npm requests an OTP or rejects OIDC.** Compare all four trusted publisher fields with the workflow. Check the job's `id-token: write` permission, the environment branch restriction and npm's publisher status.
- **The job failed after publishing some packages.** Check each exact version and its tag before retrying. Registry updates can take time. After fixing the cause, rerun the failed job if its commit is still the intended release. Verify tags and GitHub Releases separately for versions already on npm. Do not bump a version solely to retry a failed job.
