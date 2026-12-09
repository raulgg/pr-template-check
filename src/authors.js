// Matches a pull request author against the skip-authors input: logins
// separated by commas or newlines, compared case-insensitively, where `*`
// matches any run of characters (so `*[bot]` matches every GitHub App bot).

/**
 * @param {string} input
 * @returns {string[]}
 */
export function parseAuthorPatterns(input) {
  return input
    .split(/[,\n]/)
    .map((pattern) => pattern.trim())
    .filter(Boolean);
}

/** @param {string} pattern */
function toRegExp(pattern) {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}$`, 'i');
}

/**
 * Returns the first pattern that matches the login, or undefined.
 * @param {string} login
 * @param {string[]} patterns
 */
export function matchAuthor(login, patterns) {
  if (!login) return undefined;
  return patterns.find((pattern) => toRegExp(pattern).test(login));
}
