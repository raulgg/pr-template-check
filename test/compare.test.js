import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compare, compareWithAny, formatHeading } from '../src/compare.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const raycastTemplate = fixture('raycast/pull_request_template.md');
const names = (headings) => headings.map(formatHeading);

const template = `<!-- Keep it short. -->

## Summary

<!-- What changed. -->

## Why

<!-- Why. -->

## Verification

- [ ] Tests
`;

describe('compare', () => {
  it('passes the template as-is, and warns about each comment in it', () => {
    const result = compare(template, template);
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
    expect(compare(template, body).ok).toBe(true);
  });

  it('matches heading text case-insensitively, with whitespace trimmed', () => {
    expect(compare(template, '##   SUMMARY  \n## why\n##  Verification ##').ok).toBe(true);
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
    const body = '## Summary\n\nx\n\n## Why\n\ny\n\n## Verification\n';
    expect(compare(crlf(template), crlf(body)).ok).toBe(true);
    expect(compare(crlf(template), crlf(template)).leftoverComments).toHaveLength(3);
  });

  it('ignores headings in code fences in the template and the description', () => {
    const fencedTemplate = `${template}\n\`\`\`md\n## Example output\n\`\`\`\n`;
    expect(compare(fencedTemplate, '## Summary\n## Why\n## Verification').ok).toBe(true);

    const result = compare(template, '## Summary\n```\n## Why\n```\n## Verification');
    expect(names(result.missing)).toEqual(['## Why']);
  });

  it('ignores headings in HTML comments in the template and the description', () => {
    const commentedTemplate = `${template}\n<!--\n## Screenshots\n-->\n`;
    expect(compare(commentedTemplate, '## Summary\n## Why\n## Verification').ok).toBe(true);

    const result = compare(template, '## Summary\n<!-- ## Why -->\n## Verification');
    expect(names(result.missing)).toEqual(['## Why']);
  });

  it('passes any template with no headings', () => {
    expect(compare('Describe the change.', '').ok).toBe(true);
  });
});

describe('compareWithAny', () => {
  const templates = [
    { path: '.github/PULL_REQUEST_TEMPLATE/bug.md', content: '## Bug\n## Fix\n## Tests' },
    { path: '.github/PULL_REQUEST_TEMPLATE/feature.md', content: '---\nname: Feature\n---\n## Feature\n## Tests' },
  ];

  it('passes when the description matches any one template', () => {
    const result = compareWithAny(templates, '## Feature\n\nNew.\n\n## Tests\n');
    expect(result.comparison.ok).toBe(true);
    expect(result.template.path).toBe('.github/PULL_REQUEST_TEMPLATE/feature.md');
  });

  it('reports against the closest template when none match', () => {
    const result = compareWithAny(templates, '## Bug\n## Tests');
    expect(result.comparison.ok).toBe(false);
    expect(result.template.path).toBe('.github/PULL_REQUEST_TEMPLATE/bug.md');
    expect(names(result.comparison.missing)).toEqual(['## Fix']);
  });
});

describe('raulgg/raycast-extension-x-search', () => {
  it('passes the template as-is on headings, and warns about its comments', () => {
    const result = compare(raycastTemplate, raycastTemplate);
    expect(result.ok).toBe(true);
    expect(result.leftoverComments).toHaveLength(4);
  });

  it('passes the description of pull request #19', () => {
    const result = compare(raycastTemplate, fixture('raycast/pr-19-body.md'));
    expect(result).toMatchObject({ ok: true, missing: [], outOfOrder: [], leftoverComments: [] });
    expect(names(result.headings.map((h) => h.heading))).toEqual([
      '## Summary',
      '## Why',
      '## Verification',
    ]);
  });
});
