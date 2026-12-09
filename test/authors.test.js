import { describe, expect, it } from 'vitest';
import { matchAuthor, parseAuthorPatterns } from '../src/authors.js';

describe('parseAuthorPatterns', () => {
  it('splits on commas and newlines, trims, and drops blanks', () => {
    expect(parseAuthorPatterns(' dependabot[bot] , renovate[bot]\n\n  release-bot ,\r\n*[bot]  \n')).toEqual([
      'dependabot[bot]',
      'renovate[bot]',
      'release-bot',
      '*[bot]',
    ]);
  });

  it('returns nothing for an empty input', () => {
    expect(parseAuthorPatterns('')).toEqual([]);
    expect(parseAuthorPatterns(' \n , ')).toEqual([]);
  });
});

describe('matchAuthor', () => {
  it('matches an exact login', () => {
    expect(matchAuthor('dependabot[bot]', ['dependabot[bot]'])).toBe('dependabot[bot]');
  });

  it('ignores case', () => {
    expect(matchAuthor('Dependabot[BOT]', ['dependabot[bot]'])).toBe('dependabot[bot]');
  });

  it('treats * as a wildcard and other characters literally', () => {
    expect(matchAuthor('renovate[bot]', ['*[bot]'])).toBe('*[bot]');
    expect(matchAuthor('octocat', ['*[bot]'])).toBeUndefined();
    expect(matchAuthor('botb', ['*[bot]'])).toBeUndefined();
    expect(matchAuthor('release-bot', ['release-*'])).toBe('release-*');
    expect(matchAuthor('xrelease-bot', ['release-*'])).toBeUndefined();
  });

  it('matches nobody with no patterns or no login', () => {
    expect(matchAuthor('dependabot[bot]', [])).toBeUndefined();
    expect(matchAuthor('', ['*'])).toBeUndefined();
  });
});
