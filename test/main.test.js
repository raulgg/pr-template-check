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

function fakeGithub(files, pullRequest) {
  const octokit = fakeOctokit(files);
  return {
    octokit,
    context: {
      eventName: pullRequest ? 'pull_request' : 'push',
      repo: { owner: 'o', repo: 'r' },
      payload: pullRequest ? { pull_request: { base: { sha: 'base-sha' }, ...pullRequest } } : {},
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

  it('fails outside pull request events', async () => {
    await run({ core, github: fakeGithub(files, null) });
    expect(core.log.failed).toMatch(/pull_request/);
  });
});
