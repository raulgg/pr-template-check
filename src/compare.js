// Compares a pull request description with a pull request template.

import { containsComment, extractComments, extractSections, stripFrontMatter } from './markdown.js';

/**
 * @typedef {import('./markdown.js').Heading} Heading
 * @typedef {'found' | 'missing' | 'out-of-order'} HeadingStatus
 * @typedef {'empty' | 'unchanged'} UnfilledReason
 * @typedef {{ heading: Heading, status: HeadingStatus, unfilled: UnfilledReason | null }} HeadingResult
 * @typedef {{
 *   ok: boolean,
 *   headings: HeadingResult[],
 *   missing: Heading[],
 *   outOfOrder: Heading[],
 *   unfilled: { heading: Heading, reason: UnfilledReason }[],
 *   leftoverComments: string[],
 * }} Comparison
 * @typedef {{ requireContent?: boolean }} CompareOptions
 */

/**
 * Indexes of the template headings that form the longest run found in the body
 * in the same order (a longest common subsequence by key).
 * @param {Heading[]} template
 * @param {Heading[]} body
 * @returns {Map<number, number>} template index → body index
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

  const inOrder = new Map();
  let t = 0;
  let b = 0;
  while (t < template.length && b < body.length) {
    if (template[t].key === body[b].key) {
      inOrder.set(t, b);
      t++;
      b++;
    } else if (lengths[t + 1][b] > lengths[t][b + 1]) {
      // On a tie, skip the body heading: earlier template headings keep their place.
      t++;
    } else {
      b++;
    }
  }
  return inOrder;
}

/**
 * Checks the description against one template.
 *
 * It passes when every template heading appears in the description, with the
 * same level and text, in the same order, and, with `requireContent`, when each
 * of those sections is filled in: not empty, and not the template's own text.
 * Extra headings are allowed anywhere. Template comments left in the
 * description are reported but do not fail it.
 *
 * @param {string} template
 * @param {string} body
 * @param {CompareOptions} [options]
 * @returns {Comparison}
 */
export function compare(template, body, { requireContent = true } = {}) {
  const templateText = stripFrontMatter(template);
  const wantedSections = extractSections(templateText);
  const foundSections = extractSections(body);
  const wanted = wantedSections.map((section) => section.heading);
  const found = foundSections.map((section) => section.heading);
  const inOrder = longestInOrder(wanted, found);

  // Body headings that are not part of the in-order run, by key, in order.
  const used = new Set(inOrder.values());
  const spare = new Map();
  found.forEach((heading, index) => {
    if (used.has(index)) return;
    spare.set(heading.key, [...(spare.get(heading.key) ?? []), index]);
  });

  /** @type {HeadingResult[]} */
  const headings = wanted.map((heading, index) => {
    /** @type {HeadingStatus} */
    let status = 'found';
    let bodyIndex = inOrder.get(index);
    if (bodyIndex === undefined) {
      bodyIndex = spare.get(heading.key)?.shift();
      status = bodyIndex === undefined ? 'missing' : 'out-of-order';
    }

    /** @type {UnfilledReason | null} */
    let unfilled = null;
    if (requireContent && bodyIndex !== undefined && !wantedSections[index].isContainer) {
      const text = foundSections[bodyIndex].text;
      if (text === '') unfilled = 'empty';
      else if (text === wantedSections[index].text) unfilled = 'unchanged';
    }
    return { heading, status, unfilled };
  });

  const missing = headings.filter((h) => h.status === 'missing').map((h) => h.heading);
  const outOfOrder = headings.filter((h) => h.status === 'out-of-order').map((h) => h.heading);
  const unfilled = headings.flatMap((h) => (h.unfilled ? [{ heading: h.heading, reason: h.unfilled }] : []));
  const leftoverComments = extractComments(templateText).filter((comment) =>
    containsComment(body, comment),
  );

  return {
    ok: missing.length === 0 && outOfOrder.length === 0 && unfilled.length === 0,
    headings,
    missing,
    outOfOrder,
    unfilled,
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
 * @param {CompareOptions} [options]
 * @returns {{ template: T, comparison: Comparison } | null}
 */
export function compareWithAny(templates, body, options) {
  let best = null;
  for (const template of templates) {
    const comparison = compare(template.content, body, options);
    if (comparison.ok) return { template, comparison };
    const problems =
      comparison.missing.length + comparison.outOfOrder.length + comparison.unfilled.length;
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
