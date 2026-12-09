// Runs the check: reads the description and the templates, compares them, and
// reports the result as annotations, a job summary, and the step outcome.

import * as actionsCore from '@actions/core';
import * as actionsGithub from '@actions/github';
import { compareWithAny, formatHeading } from './compare.js';
import { findTemplates, readTemplatePath } from './template.js';

const STATUS_LABELS = {
  found: '✅ Found',
  missing: '❌ Missing',
  'out-of-order': '↕️ Out of order',
};

const UNFILLED_LABELS = {
  empty: '✏️ Not filled in: empty',
  unchanged: "✏️ Not filled in: the template's text",
};

const UNFILLED_REASONS = {
  empty: 'it is empty',
  unchanged: "it still has the template's text",
};

/** @param {string} text */
function shorten(text, max = 200) {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

/**
 * @param {typeof actionsCore} core
 * @param {{ path: string }} template
 * @param {import('./compare.js').Comparison} comparison
 * @param {string} headline
 */
async function writeSummary(core, template, comparison, headline) {
  try {
    core.summary
      .addHeading('Pull request template', 3)
      .addRaw(`<p>${escapeHtml(headline)}</p>`, true)
      .addRaw(`<p>Template: <code>${escapeHtml(template.path)}</code></p>`, true);
    if (comparison.headings.length > 0) {
      core.summary.addTable([
        [
          { data: 'Template heading', header: true },
          { data: 'In the description', header: true },
        ],
        ...comparison.headings.map(({ heading, status, unfilled }) => [
          `<code>${escapeHtml(formatHeading(heading))}</code>`,
          status === 'found' && unfilled
            ? UNFILLED_LABELS[unfilled]
            : [STATUS_LABELS[status], unfilled && UNFILLED_LABELS[unfilled]].filter(Boolean).join('<br>'),
        ]),
      ]);
    } else {
      core.summary.addRaw('<p>The template has no headings.</p>', true);
    }
    if (comparison.leftoverComments.length > 0) {
      core.summary.addRaw(
        `<p>⚠️ ${comparison.leftoverComments.length} template comment(s) left in the description.</p>`,
        true,
      );
    }
    await core.summary.write();
  } catch (error) {
    core.debug(`Could not write the job summary: ${error}`);
  }
}

/** @param {string} text */
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * @param {{ core?: typeof actionsCore, github?: typeof actionsGithub }} [deps]
 */
export async function run({ core = actionsCore, github = actionsGithub } = {}) {
  try {
    const pullRequest = github.context.payload.pull_request;
    if (!pullRequest) {
      core.setFailed(
        `Run this action on pull_request or pull_request_target events. This run is for "${github.context.eventName}".`,
      );
      return;
    }

    // The description comes from the event payload, never through a shell.
    const body = typeof pullRequest.body === 'string' ? pullRequest.body : '';
    const templatePath = core.getInput('template-path').trim();
    const requireContentInput = core.getInput('require-section-content').trim().toLowerCase() || 'true';
    if (requireContentInput !== 'true' && requireContentInput !== 'false') {
      core.setFailed('Set the require-section-content input to true or false.');
      return;
    }
    const requireContent = requireContentInput === 'true';
    const octokit = github.getOctokit(core.getInput('token', { required: true }));
    const at = { ...github.context.repo, ref: pullRequest.base.sha };

    const templates = templatePath
      ? await readTemplatePath(octokit, at, templatePath)
      : await findTemplates(octokit, at);

    if (templates.length === 0) {
      if (templatePath) {
        core.setFailed(`No pull request template at "${templatePath}" in the base commit ${at.ref}.`);
      } else {
        core.notice(
          'This repository has no pull request template in the base commit, so there is nothing to check.',
          { title: 'Pull request template' },
        );
      }
      return;
    }

    core.info(`Templates: ${templates.map((template) => template.path).join(', ')}`);
    const result = /** @type {NonNullable<ReturnType<typeof compareWithAny>>} */ (
      compareWithAny(templates, body, { requireContent })
    );
    const { template, comparison } = result;

    for (const comment of comparison.leftoverComments) {
      core.warning(`Replace or remove this comment from ${template.path}: ${shorten(comment)}`, {
        title: 'Template comment left in the description',
      });
    }

    if (comparison.ok) {
      const headline = `The description follows ${template.path}.`;
      core.info(headline);
      await writeSummary(core, template, comparison, headline);
      return;
    }

    const order = comparison.headings.map(({ heading }) => formatHeading(heading)).join(', ');
    for (const heading of comparison.missing) {
      core.error(`Add the "${formatHeading(heading)}" heading from ${template.path}.`, {
        title: 'Missing heading',
      });
    }
    for (const heading of comparison.outOfOrder) {
      core.error(
        `Move the "${formatHeading(heading)}" heading. The template headings go in this order: ${order}.`,
        { title: 'Heading out of order' },
      );
    }

    for (const { heading, reason } of comparison.unfilled) {
      core.error(`Fill in the "${formatHeading(heading)}" section: ${UNFILLED_REASONS[reason]}.`, {
        title: 'Section not filled in',
      });
    }

    const counts = [
      comparison.missing.length && `${comparison.missing.length} missing`,
      comparison.outOfOrder.length && `${comparison.outOfOrder.length} out of order`,
      comparison.unfilled.length && `${comparison.unfilled.length} not filled in`,
    ]
      .filter(Boolean)
      .join(', ');
    const closest =
      templates.length > 1
        ? `The description matches none of the ${templates.length} templates. The closest is ${template.path}`
        : `The description does not follow ${template.path}`;
    const headline = `${closest}: ${counts}. Edit the description to fix it.`;
    await writeSummary(core, template, comparison, headline);
    core.setFailed(headline);
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));
  }
}
