# PR Template Check

A GitHub Action that checks a pull request description follows the repository's own pull request template. It works with any template and needs no configuration.

## What it checks

- **Headings, in order.** Every heading in the template must appear in the description, with the same level and text, in the same order. Text is compared case-insensitively, with whitespace trimmed. Authors can add their own headings anywhere.
- **Sections filled in.** Each template section in the description must have something in it, and must differ from the template's own text. A section that holds only the template's comment counts as empty. Any edit counts as filled in, including ticking a checkbox or writing "N/A".
- **Template comments.** Each HTML comment from the template that is still in the description gets a warning. Warnings don't fail the check.

A section runs from its heading to the next heading of the same or a higher level, so text under sub-headings the author adds counts. Text in code fences counts. A template heading followed straight away by its own sub-headings, such as `## Testing` then `### Unit`, isn't checked itself: its sub-headings are. To check only the headings and their order, set `require-section-content: false`.

Headings inside code fences and HTML comments don't count, in the template or the description. ATX (`## Title`) and setext (`Title` over `---`) headings both count. CRLF line endings are fine.

When the check fails, it names each missing heading, each heading out of order, and each section not filled in, and writes a table to the job summary. With `comment: true`, it also lists them in a comment on the pull request. See [Comment on the pull request](#comment-on-the-pull-request).

## Usage

Add `.github/workflows/pull-request-template.yaml`:

```yaml
name: Pull Request Template

on:
  pull_request:
    types: [opened, edited, reopened, synchronize]

permissions:
  contents: read

jobs:
  follows-template:
    name: Follows the template
    runs-on: ubuntu-latest
    steps:
      - uses: raulgg/pr-template-check@v1
```

The `edited` type runs the check again whenever someone edits the description.

A re-run of a job reuses the original event, so the action reads the current description through the API instead. In a public repository, `contents: read` is enough for this. In a private repository, add `pull-requests: read`; without it, a re-run warns and checks the description from the original event. Editing the description always checks the current one.

## Comment on the pull request

By default, problems show as annotations and in the job summary, so people and agents that read only the pull request see a failed check and have to open it. Set `comment: true` to also list the problems in a comment on the pull request:

```yaml
name: Pull Request Template

on:
  pull_request:
    types: [opened, edited, reopened, synchronize]

permissions:
  contents: read
  pull-requests: write

# opened and edited can fire seconds apart. Let only the newest run touch the comment.
concurrency:
  group: pull-request-template-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  follows-template:
    name: Follows the template
    runs-on: ubuntu-latest
    steps:
      - uses: raulgg/pr-template-check@v1
        with:
          comment: true
```

The action keeps one comment per pull request:

- When the check fails, it posts the comment. On later failing runs it edits the same comment, which sends no new notification, and leaves it alone when the problems haven't changed.
- When the check passes, it deletes the comment. It never comments on a pull request that passes the first time. It deletes rather than hides the comment, because agents that read comments through the API still see hidden ones.
- When the base commit has no template, it deletes any old comment.

The comment carries a hidden `<!-- pr-template-check -->` marker. The action only touches comments that start with the marker and that its token wrote. With `GITHUB_TOKEN` or a GitHub App token, that means comments by a bot account. With a personal access token, it means comments by the token's user. If several such comments exist, it keeps the newest and deletes the rest.

A comment problem never changes the check result. When the token can't comment (a 403 or 404), the action logs a notice that names the permission it needs. Any other comment error is a warning.

### Forks and Dependabot

On `pull_request` events from forks and from Dependabot, GitHub gives the workflow a read-only token, whatever `permissions` asks for. The check still runs, but the action can't comment, and logs a notice instead.

To comment on those pull requests too, trigger on `pull_request_target` instead of `pull_request`. That event runs in the context of the base branch with a token that can write. It is risky for workflows that check out and run the pull request's code, and safe for this action: it never checks out the pull request's code, and it reads the template from the base commit through the API. Keep the workflow that way. Don't add a checkout of the pull request's head, or any step that runs its code, to a `pull_request_target` workflow.

## Finding the template

The action reads the template from the pull request's **base** commit through the GitHub API, with no checkout. A pull request can't change the template it is checked against.

It looks in `.github/`, the repository root, and `docs/`, in that order, for:

- `pull_request_template.md`, in any case. The first one found is used.
- A `PULL_REQUEST_TEMPLATE/` folder, in any case. Every `.md` file in it is a template.

With several templates, the description passes when it matches any one of them. When none matches, the action reports the problems against the closest one.

With no template, the action logs a notice and passes.

## Inputs

| Input | Default | Description |
| --- | --- | --- |
| `template-path` | | Path to the template, or to a folder of templates, in the repository. Overrides the search. The check fails when nothing is at this path. |
| `require-section-content` | `true` | Whether each template section must be filled in. Set it to `false` to check only the headings and their order, for example when a template has sections meant to stay as written. |
| `comment` | `false` | Whether to comment on the pull request when the check fails, and delete the comment once it passes. It needs `pull-requests: write`. See [Comment on the pull request](#comment-on-the-pull-request). |
| `skip-authors` | | Pull request authors to skip, as logins separated by commas or newlines. Matching ignores case, and `*` matches any characters. For a skipped author, the action logs a notice and passes without reading the template. See [Skipping bots](#skipping-bots). |
| `token` | `${{ github.token }}` | Token that reads the template. It needs `contents: read`, `pull-requests: read` for re-runs in private repositories, and `pull-requests: write` when `comment` is `true`. |

## Skipping bots

Pull requests from Dependabot, Renovate, release bots and similar don't follow your template. To pass them, list their logins in `skip-authors`. `*[bot]` matches every GitHub App bot:

```yaml
      - uses: raulgg/pr-template-check@v1
        with:
          skip-authors: '*[bot]'
```

Bot accounts that aren't GitHub Apps have plain logins, so list them by name, for example `'*[bot], release-bot'`.

Alternatively, skip the whole job with an `if:` on the job:

```yaml
jobs:
  follows-template:
    name: Follows the template
    if: ${{ !endsWith(github.event.pull_request.user.login, '[bot]') }}
```

With `if:`, the check shows as skipped instead of passed. Rulesets treat a skipped required check as passing, so the pull request can still merge. With `skip-authors`, the check runs and passes, and the log names the skipped author.

## Make the check required

1. Merge the workflow into the default branch and open a pull request, so that the check has run at least once.
2. Go to **Settings → Rules → Rulesets** and create or edit a branch ruleset that targets the default branch.
3. Turn on **Require status checks to pass**, select **Add checks**, and add **Follows the template**.
4. Set **Enforcement status** to **Active** and save.

With the GitHub CLI, add this rule to the ruleset's `rules`:

```json
{
  "type": "required_status_checks",
  "parameters": {
    "strict_required_status_checks_policy": false,
    "required_status_checks": [{ "context": "Follows the template" }]
  }
}
```

## Security

The description comes from the event payload, or from the API on a re-run, and never passes through a shell. By default, the action only reads repository contents, so `permissions: contents: read` is enough. With `comment: true`, it also needs `pull-requests: write`, and only creates, edits and deletes its own comment. The action never checks out or runs the pull request's code.

## Development

```sh
npm ci
npm test
npm run build   # writes dist/, which is committed
```

CI runs the tests and fails when `dist/` is out of date.

The source is split by intent:

- `src/template.js` finds the templates at the base commit.
- `src/markdown.js` extracts headings and HTML comments.
- `src/compare.js` compares the description with the templates.
- `src/messages.js` words each problem, for the annotations and the comment.
- `src/comment.js` builds the pull request comment.
- `src/pr-comment.js` creates, edits and deletes the comment through the API.
- `src/authors.js` matches the pull request author against `skip-authors`.
- `src/main.js` reads the event and inputs, and reports the result.

## License

MIT. The heading extraction is adapted from [bpmn-io/actions](https://github.com/bpmn-io/actions); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
