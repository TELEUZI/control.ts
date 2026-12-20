# Releasing control.ts

Start a short-lived branch from `main` and open a PR back to `main`.
For public package changes, run `pnpm run add-changeset`, select the affected
packages and describe the user-facing changes. Commit the generated Markdown
file with the code. For a change that needs no release, run
`pnpm exec changeset add --empty` and explain why in the PR.
Private apps and tools are excluded from versioning.

Run `pnpm exec changeset status --since=origin/main` to check the release plan.
CI checks the PR against its base commit so an older pending changeset cannot
cover a new change.

## Publishing

1. An admin squash-merges a green PR. The Release workflow creates or updates
   the `changeset-release/main` PR with package versions and changelogs.
2. Review that PR when ready to publish. Approve its workflow runs if GitHub
   requests approval. Check the version bumps and wait for CI before merging.
3. Merging the release PR triggers publishing. Verify the Release run, GitHub
   tags and the registry versions with `pnpm view @control.ts/control version`
   (substitute the package name). If publishing fails, check the registry and
   rerun the failed job after fixing the cause. Avoid bumping the same version
   twice.

The npm trusted publisher for each package uses GitHub repository
`TELEUZI/control.ts`, workflow `release.yml`, environment `npm-release`
and permission to publish. Only `main` can deploy to this environment.
No npm access token is required by the workflow.

For a new package, start at `0.0.0` with a minor changeset for `0.1.0`.
Register the package with npm and configure its trusted publisher before
merging its first release PR. See [npm staged publishing](https://docs.npmjs.com/staged-publishing/)
and [trusted publishing](https://docs.npmjs.com/trusted-publishers/).
