# PR Template Check

A GitHub Action that checks a pull request description follows the repository's own pull request template. It works with any template and needs no configuration.

## What it checks

- **Headings, in order.** Every heading in the template must appear in the description, with the same level and text, in the same order. Text is compared case-insensitively, with whitespace trimmed. Authors can add their own headings anywhere.
- **Sections filled in.** Each template section in the description must have something in it, and must differ from the template's own text. A section that holds only the template's comment counts as empty. Any edit counts as filled in, including ticking a checkbox or writing "N/A".
- **Template comments.** Each HTML comment from the template that is still in the description gets a warning. Warnings don't fail the check.

A section runs from its heading to the next heading of the same or a higher level, so text under sub-headings the author adds counts. Text in code fences counts. A template heading followed straight away by its own sub-headings, such as `## Testing` then `### Unit`, isn't checked itself: its sub-headings are. To check only the headings and their order, set `require-section-content: false`.

Headings inside code fences and HTML comments don't count, in the template or the description. ATX (`## Title`) and setext (`Title` over `---`) headings both count. CRLF line endings are fine.

When the check fails, it names each missing heading, each heading out of order, and each section not filled in, and writes a table to the job summary.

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

The `edited` type runs the check again whenever someone edits the description. Re-running a failed job uses the description from the original event, so edit the description to run the check again.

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
| `token` | `${{ github.token }}` | Token that reads the template. It needs `contents: read`. |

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

The description comes from the event payload and never passes through a shell. The action only reads repository contents, so `permissions: contents: read` is enough.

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
- `src/main.js` reads the event and inputs, and reports the result.

## License

MIT. The heading extraction is adapted from [bpmn-io/actions](https://github.com/bpmn-io/actions); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
