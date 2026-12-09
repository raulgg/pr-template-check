import { describe, expect, it } from 'vitest';
import { extractComments, extractHeadings, stripFrontMatter } from '../src/markdown.js';

const titles = (markdown) => extractHeadings(markdown).map((h) => `${h.level} ${h.text}`);

describe('extractHeadings', () => {
  it('reads ATX headings with their level and text', () => {
    expect(titles('# One\n\n## Two  \n### Three ###\n####   Four\n#NotAHeading\n#')).toEqual([
      '1 One',
      '2 Two',
      '3 Three',
      '4 Four',
    ]);
  });

  it('reads setext headings', () => {
    expect(titles('Title\n=====\n\nSection\n---\n\ntext')).toEqual(['1 Title', '2 Section']);
  });

  it('does not read a thematic break or a list item before --- as a heading', () => {
    expect(titles('---\n\n- item\n---\n\n***')).toEqual([]);
  });

  it('handles CRLF line endings', () => {
    expect(titles('## Summary\r\n\r\ntext\r\n\r\nWhy\r\n---\r\n')).toEqual(['2 Summary', '2 Why']);
  });

  it('skips headings inside code fences', () => {
    const markdown = [
      '## Before',
      '```md',
      '## In backticks',
      '```',
      '~~~~',
      '## In tildes',
      '~~~',
      '```',
      '## Still in tildes',
      '~~~~',
      '## After',
    ].join('\n');
    expect(titles(markdown)).toEqual(['2 Before', '2 After']);
  });

  it('skips headings inside HTML comments, on one line or several', () => {
    const markdown = [
      '<!-- ## Hidden -->',
      '## Shown <!-- note -->',
      '<!--',
      '## Also hidden',
      '-->',
      '<!-- a --> ## Not at line start',
      '## Last',
    ].join('\n');
    expect(titles(markdown)).toEqual(['2 Shown', '2 Last']);
  });
});

describe('extractComments', () => {
  it('returns comments outside code fences, once each, with LF line endings', () => {
    const markdown = '<!-- one -->\r\n```\r\n<!-- fenced -->\r\n```\r\n<!--\r\ntwo\r\n-->\r\n<!-- one -->';
    expect(extractComments(markdown)).toEqual(['<!-- one -->', '<!--\ntwo\n-->']);
  });
});

describe('stripFrontMatter', () => {
  it('drops YAML front matter', () => {
    expect(stripFrontMatter('---\nname: Bug\n---\n## Summary')).toBe('## Summary');
  });
});
