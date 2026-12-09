// Words for the result of a check, shared by the annotations, the job summary
// and the pull request comment.

import { formatHeading } from './compare.js';

/**
 * @typedef {{ title: string, message: string }} Problem
 * @typedef {{ errors: Problem[], warnings: Problem[] }} Problems
 */

const UNFILLED_REASONS = {
  empty: 'it is empty',
  unchanged: "it still has the template's text",
};

/** @param {string} text */
export function shorten(text, max = 200) {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

/**
 * Each problem with the description, as errors that fail the check and
 * warnings that don't.
 * @param {{ path: string }} template
 * @param {import('./compare.js').Comparison} comparison
 * @returns {Problems}
 */
export function describeProblems(template, comparison) {
  const order = comparison.headings.map(({ heading }) => formatHeading(heading)).join(', ');
  const errors = [
    ...comparison.missing.map((heading) => ({
      title: 'Missing heading',
      message: `Add the "${formatHeading(heading)}" heading from ${template.path}.`,
    })),
    ...comparison.outOfOrder.map((heading) => ({
      title: 'Heading out of order',
      message: `Move the "${formatHeading(heading)}" heading. The template headings go in this order: ${order}.`,
    })),
    ...comparison.unfilled.map(({ heading, reason }) => ({
      title: 'Section not filled in',
      message: `Fill in the "${formatHeading(heading)}" section: ${UNFILLED_REASONS[reason]}.`,
    })),
  ];
  const warnings = comparison.leftoverComments.map((comment) => ({
    title: 'Template comment left in the description',
    message: `Replace or remove this comment from ${template.path}: ${shorten(comment)}`,
  }));
  return { errors, warnings };
}

/**
 * One line that says whether the description follows the template.
 * @param {number} templateCount
 * @param {{ path: string }} template
 * @param {import('./compare.js').Comparison} comparison
 */
export function describeResult(templateCount, template, comparison) {
  if (comparison.ok) return `The description follows ${template.path}.`;
  const counts = [
    comparison.missing.length && `${comparison.missing.length} missing`,
    comparison.outOfOrder.length && `${comparison.outOfOrder.length} out of order`,
    comparison.unfilled.length && `${comparison.unfilled.length} not filled in`,
  ]
    .filter(Boolean)
    .join(', ');
  const closest =
    templateCount > 1
      ? `The description matches none of the ${templateCount} templates. The closest is ${template.path}`
      : `The description does not follow ${template.path}`;
  return `${closest}: ${counts}. Edit the description to fix it.`;
}
