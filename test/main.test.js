import { beforeEach, describe, expect, it } from 'vitest';
import { run } from '../src/main.js';
import { fakeOctokit } from './support/fake-repo.js';

function fakeCore(inputs = {}) {
  const log = { errors: [], warnings: [], notices: [], failed: null, summary: '' };
  const summary = {
    addHeading(text) { log.summary += `${text}\n`; return summary; },
    addRaw(text) { log.summary += `${text}\n`; return summary; },
    addTable(rows) { log.summary += `${JSON.stringify(rows)}\n`; return summary; },
    async write() { return summary; },
  };
  return {
    log,
    summary,
    getInput: (name) => inputs[name] ?? (name === 'token' ? 'token' : ''),
    info() {},
    debug() {},
    error: (message) => log.errors.push(message),
    warning: (message) => log.warnings.push(message),
    notice: (message) => log.notices.push(message),
    setFailed: (message) => { log.failed = message; },
  };
}

function fakeGithub(files, pullRequest, octokitOptions) {
  const octokit = fakeOctokit(files, octokitOptions);
  return {
    octokit,
    context: {
      eventName: pullRequest ? 'pull_request' : 'push',
      repo: { owner: 'o', repo: 'r' },
      serverUrl: 'https://github.com',
      runId: 42,
      payload: pullRequest ? { pull_request: { number: 7, base: { sha: 'base-sha' }, ...pullRequest } } : {},
    },
    getOctokit: () => octokit,
  };
}

const files = { '.github/pull_request_template.md': '<!-- Fill in. -->\n## Summary\n## Why\n' };

describe('run', () => {
  let core;
  beforeEach(() => { core = fakeCore(); });

  it('passes a description that follows the template', async () => {
    await run({ core, github: fakeGithub(files, { body: '## Summary\nx\n## Why\ny' }) });
    expect(core.log.failed).toBeNull();
    expect(core.log.errors).toEqual([]);
    expect(core.log.summary).toContain('✅ Found');
  });

  it('warns, without failing, about template comments left in the description', async () => {
    await run({ core, github: fakeGithub(files, { body: '<!-- Fill in. -->\n## Summary\nx\n## Why\ny' }) });
    expect(core.log.failed).toBeNull();
    expect(core.log.warnings).toEqual([
      'Replace or remove this comment from .github/pull_request_template.md: <!-- Fill in. -->',
    ]);
  });

  it('fails and names each missing and out-of-order heading', async () => {
    const github = fakeGithub(
      { '.github/pull_request_template.md': '## Summary\n## Why\n## Verification' },
      { body: '## Verification\nRan it.\n## Summary\nx' },
    );
    await run({ core, github });
    expect(core.log.errors).toEqual([
      'Add the "## Why" heading from .github/pull_request_template.md.',
      'Move the "## Verification" heading. The template headings go in this order: ## Summary, ## Why, ## Verification.',
    ]);
    expect(core.log.failed).toBe(
      'The description does not follow .github/pull_request_template.md: 1 missing, 1 out of order. Edit the description to fix it.',
    );
    expect(core.log.summary).toContain('❌ Missing');
    expect(core.log.summary).toContain('↕️ Out of order');
  });

  it('fails and names each section not filled in', async () => {
    const github = fakeGithub(
      { '.github/pull_request_template.md': '## Summary\n<!-- What. -->\n## Checks\n- [ ] Tests' },
      { body: '## Summary\n<!-- What. -->\n## Checks\n- [ ] Tests' },
    );
    await run({ core, github });
    expect(core.log.errors).toEqual([
      'Fill in the "## Summary" section: it is empty.',
      'Fill in the "## Checks" section: it still has the template\'s text.',
    ]);
    expect(core.log.failed).toBe(
      'The description does not follow .github/pull_request_template.md: 2 not filled in. Edit the description to fix it.',
    );
    expect(core.log.summary).toContain('✏️ Not filled in: empty');
  });

  it('checks only headings when require-section-content is false', async () => {
    core = fakeCore({ 'require-section-content': 'false' });
    await run({ core, github: fakeGithub(files, { body: '## Summary\n## Why' }) });
    expect(core.log.failed).toBeNull();
  });

  it('fails on a require-section-content value other than true or false', async () => {
    core = fakeCore({ 'require-section-content': 'yes' });
    await run({ core, github: fakeGithub(files, { body: '## Summary\nx\n## Why\ny' }) });
    expect(core.log.failed).toBe('Set the require-section-content input to true or false.');
  });

  it('treats an empty description as having no headings', async () => {
    await run({ core, github: fakeGithub(files, { body: null }) });
    expect(core.log.errors).toHaveLength(2);
    expect(core.log.failed).toMatch(/2 missing/);
  });

  it('passes with a notice when there is no template', async () => {
    await run({ core, github: fakeGithub({ 'README.md': '#' }, { body: '' }) });
    expect(core.log.failed).toBeNull();
    expect(core.log.notices).toHaveLength(1);
  });

  it('fails when the template-path input points at nothing', async () => {
    core = fakeCore({ 'template-path': 'nope.md' });
    await run({ core, github: fakeGithub(files, { body: '' }) });
    expect(core.log.failed).toBe('No pull request template at "nope.md" in the base commit base-sha.');
  });

  it('uses the template-path input', async () => {
    core = fakeCore({ 'template-path': 'custom.md' });
    await run({ core, github: fakeGithub({ ...files, 'custom.md': '## Custom' }, { body: '## Custom\nx' }) });
    expect(core.log.failed).toBeNull();
  });

  it('names the closest template when none of several match', async () => {
    const github = fakeGithub(
      { '.github/PULL_REQUEST_TEMPLATE/a.md': '## A\n## B', '.github/PULL_REQUEST_TEMPLATE/c.md': '## C' },
      { body: '## A\nx' },
    );
    await run({ core, github });
    expect(core.log.failed).toBe(
      'The description matches none of the 2 templates. The closest is .github/PULL_REQUEST_TEMPLATE/a.md: 1 missing. Edit the description to fix it.',
    );
  });

  describe('skip-authors', () => {
    const failing = { body: '' };

    it('skips an author that matches exactly, without reading the template', async () => {
      core = fakeCore({ 'skip-authors': 'dependabot[bot]' });
      const github = fakeGithub(files, { ...failing, user: { login: 'dependabot[bot]' } });
      await run({ core, github });
      expect(core.log.failed).toBeNull();
      expect(core.log.notices).toEqual(['Skipped: the pull request author dependabot[bot] is in skip-authors.']);
      expect(github.octokit.calls).toEqual([]);
    });

    it('matches the login case-insensitively', async () => {
      core = fakeCore({ 'skip-authors': 'DEPENDABOT[bot]' });
      await run({ core, github: fakeGithub(files, { ...failing, user: { login: 'Dependabot[Bot]' } }) });
      expect(core.log.failed).toBeNull();
      expect(core.log.notices).toHaveLength(1);
    });

    it('supports a * wildcard', async () => {
      core = fakeCore({ 'skip-authors': '*[bot]' });
      await run({ core, github: fakeGithub(files, { ...failing, user: { login: 'renovate[bot]' } }) });
      expect(core.log.failed).toBeNull();
      expect(core.log.notices).toEqual(['Skipped: the pull request author renovate[bot] is in skip-authors.']);
    });

    it('accepts commas and newlines mixed, with whitespace', async () => {
      core = fakeCore({ 'skip-authors': ' octocat ,\n  release-bot , \n renovate[bot]\n' });
      await run({ core, github: fakeGithub(files, { ...failing, user: { login: 'release-bot' } }) });
      expect(core.log.failed).toBeNull();
      expect(core.log.notices).toHaveLength(1);
    });

    it('still checks an author that does not match', async () => {
      core = fakeCore({ 'skip-authors': '*[bot], release-bot' });
      await run({ core, github: fakeGithub(files, { ...failing, user: { login: 'octocat' } }) });
      expect(core.log.notices).toEqual([]);
      expect(core.log.failed).toMatch(/2 missing/);
    });

    it('skips nobody when the input is empty', async () => {
      core = fakeCore({ 'skip-authors': '' });
      await run({ core, github: fakeGithub(files, { ...failing, user: { login: 'dependabot[bot]' } }) });
      expect(core.log.notices).toEqual([]);
      expect(core.log.failed).toMatch(/2 missing/);
    });
  });

  it('checks the current description on a re-run', async () => {
    const github = fakeGithub(files, { body: '## Summary\n## Why' });
    github.context.runAttempt = 2;
    github.octokit.rest.pulls = { get: async () => ({ data: { body: '## Summary\nx\n## Why\ny' } }) };
    await run({ core, github });
    expect(core.log.failed).toBeNull();
  });

  it('fails outside pull request events', async () => {
    await run({ core, github: fakeGithub(files, null) });
    expect(core.log.failed).toMatch(/pull_request/);
  });
});

describe('run with the comment input', () => {
  const MARKER = '<!-- pr-template-check -->';
  const bot = { login: 'github-actions[bot]', type: 'Bot' };
  const person = { login: 'octocat', type: 'User' };
  const failing = { body: '## Summary\nx' };
  const passing = { body: '## Summary\nx\n## Why\ny' };
  const writes = (octokit) => octokit.commentCalls.filter(({ method }) => method !== 'listComments');
  let core;
  beforeEach(() => { core = fakeCore({ comment: 'true' }); });

  it('makes no comment calls by default', async () => {
    core = fakeCore();
    const github = fakeGithub(files, failing, { comments: [{ id: 1, body: `${MARKER}\nold`, user: bot }] });
    await run({ core, github });
    expect(github.octokit.commentCalls).toEqual([]);
    expect(core.log.failed).toMatch(/1 missing/);
  });

  it('fails on a comment value other than true or false', async () => {
    core = fakeCore({ comment: 'yes' });
    await run({ core, github: fakeGithub(files, passing) });
    expect(core.log.failed).toBe('Set the comment input to true or false.');
  });

  it('posts a comment that lists the problems when the check fails', async () => {
    const github = fakeGithub(files, { body: '<!-- Fill in. -->\n## Summary\n' });
    await run({ core, github });
    expect(writes(github.octokit)).toEqual([
      expect.objectContaining({ method: 'createComment', owner: 'o', repo: 'r', issue_number: 7 }),
    ]);
    const [comment] = github.octokit.comments;
    expect(comment.body).toBe(
      [
        MARKER,
        '### ❌ Pull request template',
        '',
        'The description does not follow .github/pull_request_template.md: 1 missing, 1 not filled in. Edit the description to fix it.',
        '',
        '- Add the "## Why" heading from .github/pull_request_template.md.',
        '- Fill in the "## Summary" section: it is empty.',
        '',
        'Warnings:',
        '',
        '- ⚠️ Replace or remove this comment from .github/pull_request_template.md: &lt;!-- Fill in. --&gt;',
        '',
        '[See the check run](https://github.com/o/r/actions/runs/42). This comment updates when the description changes, and goes away once the description follows the template.',
      ].join('\n'),
    );
    expect(core.log.failed).toMatch(/1 missing, 1 not filled in/);
  });

  it('edits its comment in place on a later failing run', async () => {
    const github = fakeGithub(files, failing, { comments: [{ id: 1, body: `${MARKER}\nold problems`, user: bot }] });
    await run({ core, github });
    expect(writes(github.octokit)).toEqual([expect.objectContaining({ method: 'updateComment', comment_id: 1 })]);
    expect(github.octokit.comments[0].body).toContain('Add the "## Why" heading');
  });

  it('leaves its comment alone when only the run link would change', async () => {
    const first = fakeGithub(files, failing);
    await run({ core, github: first });
    const body = first.octokit.comments[0].body.replace('/runs/42', '/runs/41');
    const github = fakeGithub(files, failing, { comments: [{ id: 1, body, user: bot }] });
    await run({ core: fakeCore({ comment: 'true' }), github });
    expect(writes(github.octokit)).toEqual([]);
  });

  it('deletes its comment when the check passes', async () => {
    const github = fakeGithub(files, passing, { comments: [{ id: 1, body: `${MARKER}\nold`, user: bot }] });
    await run({ core, github });
    expect(writes(github.octokit)).toEqual([expect.objectContaining({ method: 'deleteComment', comment_id: 1 })]);
    expect(github.octokit.comments).toEqual([]);
    expect(core.log.failed).toBeNull();
  });

  it('posts nothing when the check passes with no comment', async () => {
    const github = fakeGithub(files, passing);
    await run({ core, github });
    expect(github.octokit.commentCalls.map(({ method }) => method)).toEqual(['listComments']);
  });

  it('keeps the newest of several marked comments and deletes the rest', async () => {
    const comments = [
      { id: 3, body: `${MARKER}\nnewest`, user: bot },
      { id: 1, body: `${MARKER}\noldest`, user: bot },
      { id: 2, body: `${MARKER}\nmiddle`, user: bot },
    ];
    const github = fakeGithub(files, failing, { comments });
    await run({ core, github });
    expect(writes(github.octokit).map(({ method, comment_id }) => [method, comment_id])).toEqual([
      ['deleteComment', 1],
      ['deleteComment', 2],
      ['updateComment', 3],
    ]);
  });

  it('deletes every marked comment when the check passes', async () => {
    const comments = [
      { id: 1, body: `${MARKER}\na`, user: bot },
      { id: 2, body: `${MARKER}\nb`, user: bot },
    ];
    const github = fakeGithub(files, passing, { comments });
    await run({ core, github });
    expect(github.octokit.comments).toEqual([]);
  });

  it('leaves comments without the marker, or by people, alone', async () => {
    const comments = [
      { id: 1, body: 'Looks good.', user: bot },
      { id: 2, body: `${MARKER}\ncopied by a person`, user: person },
      { id: 3, body: `Quoting: ${MARKER}`, user: bot },
    ];
    const github = fakeGithub(files, passing, { comments: [...comments] });
    await run({ core, github });
    expect(writes(github.octokit)).toEqual([]);

    const failingRun = fakeGithub(files, failing, { comments: [...comments] });
    await run({ core: fakeCore({ comment: 'true' }), github: failingRun });
    expect(writes(failingRun.octokit).map(({ method }) => method)).toEqual(['createComment']);
    expect(failingRun.octokit.comments.slice(0, 3)).toEqual(comments);
  });

  it("matches the token's user when the token can name it", async () => {
    const comments = [
      { id: 1, body: `${MARKER}\nby another bot`, user: bot },
      { id: 2, body: `${MARKER}\nby the token`, user: person },
    ];
    const github = fakeGithub(files, passing, { comments, authenticatedLogin: 'octocat' });
    await run({ core, github });
    expect(writes(github.octokit)).toEqual([expect.objectContaining({ method: 'deleteComment', comment_id: 2 })]);
  });

  it('logs a notice and keeps the result when the token cannot comment', async () => {
    const forbidden = Object.assign(new Error('Resource not accessible by integration'), { status: 403 });
    const github = fakeGithub(files, failing, {
      failComments: (method) => (method === 'createComment' ? forbidden : undefined),
    });
    await run({ core, github });
    expect(core.log.notices).toEqual([expect.stringContaining('"pull-requests: write"')]);
    expect(core.log.notices[0]).toMatch(/forks and Dependabot/);
    expect(core.log.warnings).toEqual([]);
    expect(core.log.failed).toBe(
      'The description does not follow .github/pull_request_template.md: 1 missing. Edit the description to fix it.',
    );
  });

  it('logs a notice, and still passes, when the token cannot list comments', async () => {
    const notFound = Object.assign(new Error('Not Found'), { status: 404 });
    const github = fakeGithub(files, passing, { failComments: () => notFound });
    await run({ core, github });
    expect(core.log.notices).toHaveLength(1);
    expect(core.log.failed).toBeNull();
  });

  it('logs a warning and keeps the result on any other comment error', async () => {
    const serverError = Object.assign(new Error('Server Error'), { status: 500 });
    const failRun = fakeGithub(files, failing, { failComments: () => serverError });
    await run({ core, github: failRun });
    expect(core.log.warnings).toEqual(['Could not update the pull request comment: Server Error']);
    expect(core.log.notices).toEqual([]);
    expect(core.log.failed).toMatch(/1 missing/);

    const passCore = fakeCore({ comment: 'true' });
    await run({ core: passCore, github: fakeGithub(files, passing, { failComments: () => serverError }) });
    expect(passCore.log.warnings).toHaveLength(1);
    expect(passCore.log.failed).toBeNull();
  });

  it('ignores a comment another run already deleted', async () => {
    const github = fakeGithub(files, passing, { comments: [{ id: 1, body: `${MARKER}\nold`, user: bot }] });
    const { deleteComment } = github.octokit.rest.issues;
    github.octokit.rest.issues.deleteComment = async (params) => {
      github.octokit.comments.length = 0;
      return deleteComment(params);
    };
    await run({ core, github });
    expect(core.log.notices).toEqual([]);
    expect(core.log.warnings).toEqual([]);
  });

  it('finds its comment on a later page', async () => {
    const comments = Array.from({ length: 250 }, (_, i) => ({ id: i + 1, body: `comment ${i}`, user: person }));
    comments[220] = { id: 221, body: `${MARKER}\nold`, user: bot };
    const github = fakeGithub(files, failing, { comments });
    await run({ core, github });
    const lists = github.octokit.commentCalls.filter(({ method }) => method === 'listComments');
    expect(lists.map(({ page, per_page }) => [page, per_page])).toEqual([[1, 100], [2, 100], [3, 100]]);
    expect(writes(github.octokit)).toEqual([expect.objectContaining({ method: 'updateComment', comment_id: 221 })]);
  });

  it('deletes an old comment when there is no template', async () => {
    const github = fakeGithub({ 'README.md': '#' }, { body: '' }, {
      comments: [{ id: 1, body: `${MARKER}\nold`, user: bot }],
    });
    await run({ core, github });
    expect(github.octokit.comments).toEqual([]);
    expect(core.log.failed).toBeNull();
    expect(core.log.notices).toHaveLength(1);
  });
});
