// Builds the pull request comment that lists the problems with a description.
// This module has no API calls; src/pr-comment.js posts what it builds.

/** Hidden marker that identifies the action's comment. */
export const MARKER = '<!-- pr-template-check -->';

const RUN_LINK_LABEL = '[See the check run]';

/**
 * Escapes text so that Markdown shows it as written. HTML comments copied
 * from the template would otherwise disappear from the comment.
 * @param {string} text
 */
function escape(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * @param {{
 *   headline: string,
 *   problems: import('./messages.js').Problems,
 *   runUrl: string,
 * }} report
 * @returns {string}
 */
export function buildComment({ headline, problems, runUrl }) {
  const lines = [MARKER, '### ❌ Pull request template', '', escape(headline), ''];
  for (const { message } of problems.errors) lines.push(`- ${escape(message)}`);
  if (problems.warnings.length > 0) {
    lines.push('', 'Warnings:', '');
    for (const { message } of problems.warnings) lines.push(`- ⚠️ ${escape(message)}`);
  }
  lines.push(
    '',
    `${RUN_LINK_LABEL}(${runUrl}). This comment updates when the description changes, and goes away once the description follows the template.`,
  );
  return lines.join('\n');
}

/**
 * Whether a comment body carries the marker.
 * @param {unknown} body
 */
export function hasMarker(body) {
  return typeof body === 'string' && body.trimStart().startsWith(MARKER);
}

/**
 * Whether two comment bodies say the same thing. The run link differs on
 * every run, so it doesn't count: an edit only for a new link would be noise.
 * @param {string} a
 * @param {string} b
 */
export function sameContent(a, b) {
  const withoutRunLink = (/** @type {string} */ body) =>
    body
      .replace(/\r\n/g, '\n')
      .split('\n')
      .filter((line) => !line.startsWith(RUN_LINK_LABEL))
      .join('\n')
      .trim();
  return withoutRunLink(a) === withoutRunLink(b);
}
