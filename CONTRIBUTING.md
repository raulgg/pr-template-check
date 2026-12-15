# Contributing

## Checks

```sh
npm ci
npm run lint       # ESLint, with the recommended rules
npm run typecheck  # tsc --noEmit over src/, using the JSDoc types
npm test
npm run build      # writes dist/, which is committed
```

CI runs all of them and fails when `dist/` is out of date, so commit `dist/` with every change to `src/` or to the dependencies.

## Dependabot

Dependabot opens one pull request a week for npm updates and one for GitHub Actions updates. Security updates for npm come in their own grouped pull request as soon as they're available.

Dependabot doesn't rebuild `dist/`. The [Dependabot dist](.github/workflows/dependabot-dist.yaml) workflow does it on Dependabot's pull requests:

1. A job with a read-only token installs the dependencies with `--ignore-scripts` and runs `npm run build`.
2. When `dist/` changed, a second job commits it as `build: rebuild dist` and pushes it to the pull request's branch. This job runs no dependency code.
3. A push made with `GITHUB_TOKEN` doesn't start `pull_request` workflows, so the job then starts CI on the branch with `workflow_dispatch`. The **Test and check dist** check shows up on the new head commit.

After that commit, Dependabot no longer rebases the pull request by itself. To bring it up to date, comment `@dependabot recreate`. The workflow rebuilds `dist/` again.

To rebuild by hand instead, for example on a pull request the workflow skipped:

```sh
gh pr checkout <number>
npm ci
npm run build
git add dist
git commit -m "build: rebuild dist"
git push
```

## Releasing

Releases follow [semantic versioning](https://semver.org). Users pin the major tag, such as `v1`, so a release must not break the inputs or behavior of the current major.

1. In a pull request, bump `version` in `package.json` and `package-lock.json`, with `npm version <version> --no-git-tag-version`. Merge it into `main`.
2. Tag the merge commit on `main` and push the tag:

   ```sh
   git switch main
   git pull
   git tag -a v1.3.0 -m v1.3.0
   git push origin v1.3.0
   ```

The [Release](.github/workflows/release.yaml) workflow then:

- checks that the tag matches `package.json` and is on `main`;
- runs the lint, type check and tests, and fails when `dist/` is out of date;
- creates a GitHub Release with generated notes;
- moves the major tag (`v1`) to the same commit, unless a newer `v1.x.y` already exists.

The release isn't published to the GitHub Marketplace. That only happens when someone publishes it from the web UI.

If the workflow fails, fix the problem in a new pull request and release the next patch version. Don't move a version tag that has been pushed.
