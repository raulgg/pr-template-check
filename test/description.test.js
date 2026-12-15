import { describe, expect, it } from 'vitest';
import { readDescription } from '../src/description.js';

function setup({ current = '## Current', fail } = {}) {
  const calls = [];
  const warnings = [];
  const octokit = {
    rest: {
      pulls: {
        get: async (params) => {
          calls.push(params);
          if (fail) throw fail;
          return { data: { body: current } };
        },
      },
    },
  };
  const core = { info() {}, warning: (message) => warnings.push(message) };
  const read = (runAttempt, body = '## From event') =>
    readDescription({ octokit, core, repo: { owner: 'o', repo: 'r' }, pullRequest: { number: 7, body }, runAttempt });
  return { calls, warnings, read };
}

describe('readDescription', () => {
  it('uses the event payload on the first attempt, with no API call', async () => {
    const { calls, read } = setup();
    expect(await read(1)).toBe('## From event');
    expect(await read(undefined)).toBe('## From event');
    expect(await read(Number.NaN)).toBe('## From event');
    expect(calls).toEqual([]);
  });

  it('reads the current description through the API on a re-run', async () => {
    const { calls, warnings, read } = setup();
    expect(await read(2)).toBe('## Current');
    expect(calls).toEqual([{ owner: 'o', repo: 'r', pull_number: 7 }]);
    expect(warnings).toEqual([]);
  });

  it('treats a missing description as empty', async () => {
    expect(await setup({ current: null }).read(2)).toBe('');
    expect(await setup().read(1, null)).toBe('');
  });

  it('falls back to the event payload with a warning when the API call fails', async () => {
    const fail = Object.assign(new Error('Resource not accessible by integration'), { status: 403 });
    const { warnings, read } = setup({ fail });
    expect(await read(3)).toBe('## From event');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Resource not accessible by integration');
    expect(warnings[0]).toContain('pull-requests read permission');
  });
});
