// Compares a pull request description with a pull request template.

import { containsComment, extractComments, extractHeadings, stripFrontMatter } from './markdown.js';

/**
 * @typedef {import('./markdown.js').Heading} Heading
 * @typedef {'found' | 'missing' | 'out-of-order'} HeadingStatus
 * @typedef {{
 *   ok: boolean,
 *   headings: { heading: Heading, status: HeadingStatus }[],
 *   missing: Heading[],
 *   outOfOrder: Heading[],
 *   leftoverComments: string[],
 * }} Comparison
 */

/**
 * Indexes of the template headings that form the longest run found in the body
 * in the same order (a longest common subsequence by key).
 * @param {Heading[]} template
 * @param {Heading[]} body
 * @returns {{ inOrder: Set<number>, usedInBody: Set<number> }}
 */
function longestInOrder(template, body) {
  const rows = template.length + 1;
  const cols = body.length + 1;
  const lengths = Array.from({ length: rows }, () => new Array(cols).fill(0));

  for (let t = template.length - 1; t >= 0; t--) {
    for (let b = body.length - 1; b >= 0; b--) {
      lengths[t][b] =
        template[t].key === body[b].key
          ? lengths[t + 1][b + 1] + 1
          : Math.max(lengths[t + 1][b], lengths[t][b + 1]);
    }
  }

  const inOrder = new Set();
  const usedInBody = new Set();
  let t = 0;
  let b = 0;
  while (t < template.length && b < body.length) {
    if (template[t].key === body[b].key) {
      inOrder.add(t);
      usedInBody.add(b);
      t++;
      b++;
    } else if (lengths[t + 1][b] > lengths[t][b + 1]) {
      // On a tie, skip the body heading: earlier template headings keep their place.
      t++;
    } else {
      b++;
    }
  }
  return { inOrder, usedInBody };
}

/**
 * Checks the description against one template.
 *
 * It passes when every template heading appears in the description, with the
 * same level and text, in the same order. Extra headings are allowed anywhere.
 * Template comments left in the description are reported but do not fail it.
 *
 * @param {string} template
 * @param {string} body
 * @returns {Comparison}
 */
export function compare(template, body) {
  const templateText = stripFrontMatter(template);
  const wanted = extractHeadings(templateText);
  const found = extractHeadings(body);
  const { inOrder, usedInBody } = longestInOrder(wanted, found);

  // Headings the body has but that are not part of the in-order run.
  const spare = new Map();
  found.forEach((heading, index) => {
    if (!usedInBody.has(index)) spare.set(heading.key, (spare.get(heading.key) ?? 0) + 1);
  });

  const headings = wanted.map((heading, index) => {
    if (inOrder.has(index)) return { heading, status: /** @type {HeadingStatus} */ ('found') };
    const left = spare.get(heading.key) ?? 0;
    if (left > 0) {
      spare.set(heading.key, left - 1);
      return { heading, status: /** @type {HeadingStatus} */ ('out-of-order') };
    }
    return { heading, status: /** @type {HeadingStatus} */ ('missing') };
  });

  const missing = headings.filter((h) => h.status === 'missing').map((h) => h.heading);
  const outOfOrder = headings.filter((h) => h.status === 'out-of-order').map((h) => h.heading);
  const leftoverComments = extractComments(templateText).filter((comment) =>
    containsComment(body, comment),
  );

  return {
    ok: missing.length === 0 && outOfOrder.length === 0,
    headings,
    missing,
    outOfOrder,
    leftoverComments,
  };
}

/**
 * Checks the description against each template. It passes when any one matches.
 * The result names the first template that matches, or else the closest one.
 *
 * @template {{ path: string, content: string }} T
 * @param {T[]} templates
 * @param {string} body
 * @returns {{ template: T, comparison: Comparison } | null}
 */
export function compareWithAny(templates, body) {
  let best = null;
  for (const template of templates) {
    const comparison = compare(template.content, body);
    if (comparison.ok) return { template, comparison };
    const problems = comparison.missing.length + comparison.outOfOrder.length;
    if (!best || problems < best.problems) best = { template, comparison, problems };
  }
  return best && { template: best.template, comparison: best.comparison };
}

/**
 * A heading as Markdown, such as `## Summary`.
 * @param {Heading} heading
 */
export function formatHeading(heading) {
  return `${'#'.repeat(heading.level)} ${heading.text}`;
}
