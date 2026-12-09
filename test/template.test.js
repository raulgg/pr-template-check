import { describe, expect, it } from 'vitest';
import { findTemplates, readTemplatePath } from '../src/template.js';
import { fakeOctokit } from './support/fake-repo.js';

const at = { owner: 'o', repo: 'r', ref: 'base-sha' };
const paths = (templates) => templates.map((t) => t.path);

describe('findTemplates', () => {
  it('reads the template in .github/ at the base commit', async () => {
    const octokit = fakeOctokit({
      '.github/pull_request_template.md': '## Summary',
      'README.md': '# Readme',
    });
    const templates = await findTemplates(octokit, at);
    expect(templates).toEqual([{ path: '.github/pull_request_template.md', content: '## Summary' }]);
    expect(octokit.calls.every((call) => call.ref === 'base-sha')).toBe(true);
  });

  it('matches the file name in any case, in the root and in docs/', async () => {
    expect(paths(await findTemplates(fakeOctokit({ 'PULL_REQUEST_TEMPLATE.md': 'x' }), at))).toEqual([
      'PULL_REQUEST_TEMPLATE.md',
    ]);
    expect(
      paths(await findTemplates(fakeOctokit({ 'docs/Pull_Request_Template.MD': 'x' }), at)),
    ).toEqual(['docs/Pull_Request_Template.MD']);
  });

  it('prefers .github/, then the root, then docs/', async () => {
    const octokit = fakeOctokit({
      'docs/pull_request_template.md': 'docs',
      'pull_request_template.md': 'root',
      '.github/PULL_REQUEST_TEMPLATE.md': 'github',
    });
    expect(paths(await findTemplates(octokit, at))).toEqual(['.github/PULL_REQUEST_TEMPLATE.md']);
  });

  it('reads every Markdown template in a PULL_REQUEST_TEMPLATE folder', async () => {
    const octokit = fakeOctokit({
      '.github/PULL_REQUEST_TEMPLATE/feature.md': '## Feature',
      '.github/PULL_REQUEST_TEMPLATE/bug.md': '## Bug',
      '.github/PULL_REQUEST_TEMPLATE/notes.txt': 'not a template',
    });
    expect(paths(await findTemplates(octokit, at))).toEqual([
      '.github/PULL_REQUEST_TEMPLATE/bug.md',
      '.github/PULL_REQUEST_TEMPLATE/feature.md',
    ]);
  });

  it('returns nothing when the repository has no template', async () => {
    expect(await findTemplates(fakeOctokit({ 'README.md': '# Readme' }), at)).toEqual([]);
  });

  it('rethrows errors other than not found', async () => {
    const octokit = {
      rest: { repos: { getContent: async () => Promise.reject(Object.assign(new Error('Bad credentials'), { status: 401 })) } },
    };
    await expect(findTemplates(octokit, at)).rejects.toThrow('Bad credentials');
  });
});

describe('readTemplatePath', () => {
  const octokit = fakeOctokit({
    'templates/pr.md': '## Summary',
    'templates/more/a.md': '## A',
  });

  it('reads one file', async () => {
    expect(paths(await readTemplatePath(octokit, at, './templates/pr.md'))).toEqual(['templates/pr.md']);
  });

  it('reads a folder of templates', async () => {
    expect(paths(await readTemplatePath(octokit, at, 'templates/more/'))).toEqual(['templates/more/a.md']);
  });

  it('returns nothing for a path that does not exist', async () => {
    expect(await readTemplatePath(octokit, at, 'missing.md')).toEqual([]);
  });
});
