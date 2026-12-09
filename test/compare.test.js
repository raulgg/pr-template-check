import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compare, compareWithAny, formatHeading } from '../src/compare.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const raycastTemplate = fixture('raycast/pull_request_template.md');
const names = (headings) => headings.map(formatHeading);
// Heading rules only: these bodies have no text under their headings.
const headingsOnly = (template, body) => compare(template, body, { requireContent: false });

const template = `<!-- Keep it short. -->

## Summary

<!-- What changed. -->

## Why

<!-- Why. -->

## Verification

- [ ] Tests
`;

describe('compare', () => {
  it('passes the template as-is on headings, and warns about each comment in it', () => {
    const result = headingsOnly(template, template);
    expect(result.ok).toBe(true);
    expect(result.leftoverComments).toEqual([
      '<!-- Keep it short. -->',
      '<!-- What changed. -->',
      '<!-- Why. -->',
    ]);
  });

  it('passes a well-formed description with no warnings', () => {
    const body = '## Summary\n\nAdds a thing.\n\n## Why\n\nBecause.\n\n## Verification\n\n- [x] Tests\n';
    const result = compare(template, body);
    expect(result).toMatchObject({ ok: true, missing: [], outOfOrder: [], leftoverComments: [] });
    expect(result.headings.map((h) => h.status)).toEqual(['found', 'found', 'found']);
  });

  it('allows extra headings anywhere', () => {
    const body = '# Title\n## Context\n## Summary\n### Details\n## Why\n## Notes\n## Verification\n## Screenshots';
    expect(headingsOnly(template, body).ok).toBe(true);
  });

  it('matches heading text case-insensitively, with whitespace trimmed', () => {
    expect(headingsOnly(template, '##   SUMMARY  \n## why\n##  Verification ##').ok).toBe(true);
  });

  it('matches the heading level', () => {
    const result = compare(template, '### Summary\n## Why\n## Verification');
    expect(result.ok).toBe(false);
    expect(names(result.missing)).toEqual(['## Summary']);
  });

  it('fails on a missing heading and names it', () => {
    const result = compare(template, '## Summary\n\ntext\n\n## Verification\n');
    expect(result.ok).toBe(false);
    expect(names(result.missing)).toEqual(['## Why']);
    expect(result.outOfOrder).toEqual([]);
  });

  it('fails on headings out of order and names them', () => {
    const result = compare(template, '## Why\n## Summary\n## Verification');
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual([]);
    expect(names(result.outOfOrder)).toEqual(['## Why']);
    expect(result.headings.map((h) => h.status)).toEqual(['found', 'out-of-order', 'found']);
  });

  it('reports missing and out-of-order headings together', () => {
    const result = compare(template, '## Verification\n## Summary');
    expect(names(result.missing)).toEqual(['## Why']);
    expect(names(result.outOfOrder)).toEqual(['## Verification']);
  });

  it('handles CRLF in the template and the description', () => {
    const crlf = (text) => text.replace(/\n/g, '\r\n');
    const body = '## Summary\n\nx\n\n## Why\n\ny\n\n## Verification\n\n- [x] Tests\n';
    expect(compare(crlf(template), crlf(body)).ok).toBe(true);
    expect(headingsOnly(crlf(template), crlf(template)).leftoverComments).toHaveLength(3);
  });

  it('ignores headings in code fences in the template and the description', () => {
    const fencedTemplate = `${template}\n\`\`\`md\n## Example output\n\`\`\`\n`;
    expect(headingsOnly(fencedTemplate, '## Summary\n## Why\n## Verification').ok).toBe(true);

    const result = compare(template, '## Summary\n```\n## Why\n```\n## Verification');
    expect(names(result.missing)).toEqual(['## Why']);
  });

  it('ignores headings in HTML comments in the template and the description', () => {
    const commentedTemplate = `${template}\n<!--\n## Screenshots\n-->\n`;
    expect(headingsOnly(commentedTemplate, '## Summary\n## Why\n## Verification').ok).toBe(true);

    const result = compare(template, '## Summary\n<!-- ## Why -->\n## Verification');
    expect(names(result.missing)).toEqual(['## Why']);
  });

  it('passes any template with no headings', () => {
    expect(compare('Describe the change.', '').ok).toBe(true);
  });
});

describe('compare, section content', () => {
  const unfilled = (result) => result.unfilled.map((u) => `${formatHeading(u.heading)}: ${u.reason}`);

  it('fails an empty section', () => {
    expect(unfilled(compare(template, '## Summary\nx\n## Why\n\n## Verification\n- [x] Tests'))).toEqual([
      '## Why: empty',
    ]);
  });

  it("fails a section that holds only the template's comment", () => {
    const body = '## Summary\n<!-- What changed. -->\n## Why\n<!-- Why. -->\n## Verification\n- [x] Tests';
    const result = compare(template, body);
    expect(unfilled(result)).toEqual(['## Summary: empty', '## Why: empty']);
    expect(result.leftoverComments).toHaveLength(2);
  });

  it("fails a section that still has the template's text", () => {
    const withText = '## Summary\n\nDescribe the change.\n\n## Why\n\nx';
    expect(unfilled(compare(withText, '## Summary\nDescribe   the change.\n## Why\nBecause.'))).toEqual([
      "## Summary: unchanged",
    ]);
  });

  it('fails an unchanged checklist, and passes one with a box ticked', () => {
    const checklist = '## Checks\n- [ ] Tests\n- [ ] Docs\n';
    expect(unfilled(compare(checklist, '## Checks\n- [ ] Tests\n- [ ] Docs'))).toEqual(['## Checks: unchanged']);
    expect(compare(checklist, '## Checks\n- [x] Tests\n- [ ] Docs').ok).toBe(true);
  });

  it('counts text under a sub-heading the author added', () => {
    expect(compare('## Summary\n## Why', '## Summary\n### Details\nx\n## Why\ny').ok).toBe(true);
  });

  it('ends a section at an extra heading of the same level', () => {
    expect(unfilled(compare('## Summary\n## Why', '## Summary\n## Context\nx\n## Why\ny'))).toEqual([
      '## Summary: empty',
    ]);
  });

  it('does not check a container heading, only its sub-headings', () => {
    const nested = '## Testing\n### Unit\n<!-- Which tests. -->\n### Manual\n<!-- What you tried. -->';
    expect(unfilled(compare(nested, '## Testing\n### Unit\nAdded.\n### Manual\n'))).toEqual([
      '### Manual: empty',
    ]);
    expect(compare(nested, '## Testing\n### Unit\nAdded.\n### Manual\nTried it.').ok).toBe(true);
  });

  it('counts code in a fence as content', () => {
    expect(compare('## Logs\n## Why', '## Logs\n```\nerror: boom\n```\n## Why\ny').ok).toBe(true);
    expect(unfilled(compare('## Logs\n## Why', '## Logs\n```\n```\n## Why\ny'))).toEqual(['## Logs: empty']);
  });

  it('reads sections with CRLF line endings', () => {
    const body = '## Summary\r\n\r\n## Why\r\nBecause.\r\n## Verification\r\n- [x] Tests\r\n';
    expect(unfilled(compare(template.replace(/\n/g, '\r\n'), body))).toEqual(['## Summary: empty']);
  });

  it('checks the content of a heading that is out of order', () => {
    const result = compare(template, '## Why\n## Summary\nx\n## Verification\n- [x] Tests');
    expect(names(result.outOfOrder)).toEqual(['## Why']);
    expect(unfilled(result)).toEqual(['## Why: empty']);
  });

  it('checks a setext heading section', () => {
    expect(compare('Summary\n-------\n\nWhy\n---', 'Summary\n---\nx\n\nWhy\n---\ny').ok).toBe(true);
  });

  it('does not check content with requireContent off', () => {
    expect(compare(template, template, { requireContent: false }).ok).toBe(true);
  });
});

describe('compareWithAny', () => {
  const templates = [
    { path: '.github/PULL_REQUEST_TEMPLATE/bug.md', content: '## Bug\n## Fix\n## Tests' },
    { path: '.github/PULL_REQUEST_TEMPLATE/feature.md', content: '---\nname: Feature\n---\n## Feature\n## Tests' },
  ];

  it('passes when the description matches any one template', () => {
    const result = compareWithAny(templates, '## Feature\n\nNew.\n\n## Tests\n\nAdded.\n');
    expect(result.comparison.ok).toBe(true);
    expect(result.template.path).toBe('.github/PULL_REQUEST_TEMPLATE/feature.md');
  });

  it('counts unfilled sections when it picks a template', () => {
    const result = compareWithAny(templates, '## Feature\n## Tests\nAdded.');
    expect(result.comparison.ok).toBe(false);
    expect(result.template.path).toBe('.github/PULL_REQUEST_TEMPLATE/feature.md');
    expect(names(result.comparison.unfilled.map((u) => u.heading))).toEqual(['## Feature']);
  });

  it('reports against the closest template when none match', () => {
    const result = compareWithAny(templates, '## Bug\nCrash.\n## Tests\nAdded.');
    expect(result.comparison.ok).toBe(false);
    expect(result.template.path).toBe('.github/PULL_REQUEST_TEMPLATE/bug.md');
    expect(names(result.comparison.missing)).toEqual(['## Fix']);
  });
});

describe('raulgg/raycast-extension-x-search', () => {
  it('passes the template as-is on headings, and warns about its comments', () => {
    const result = headingsOnly(raycastTemplate, raycastTemplate);
    expect(result.ok).toBe(true);
    expect(result.leftoverComments).toHaveLength(4);
  });

  it('fails the template as-is, because no section is filled in', () => {
    const result = compare(raycastTemplate, raycastTemplate);
    expect(result.ok).toBe(false);
    expect(result.unfilled.map((u) => [formatHeading(u.heading), u.reason])).toEqual([
      ['## Summary', 'empty'],
      ['## Why', 'empty'],
      ['## Verification', 'unchanged'],
    ]);
  });

  it('passes the description of pull request #19', () => {
    const result = compare(raycastTemplate, fixture('raycast/pr-19-body.md'));
    expect(result).toMatchObject({
      ok: true,
      missing: [],
      outOfOrder: [],
      unfilled: [],
      leftoverComments: [],
    });
    expect(names(result.headings.map((h) => h.heading))).toEqual([
      '## Summary',
      '## Why',
      '## Verification',
    ]);
  });
});
