// Runs the check: reads the description and the templates, compares them, and
// reports the result as annotations, a job summary, an optional pull request
// comment, and the step outcome.

import * as actionsCore from '@actions/core';
import * as actionsGithub from '@actions/github';
import { matchAuthor, parseAuthorPatterns } from './authors.js';
import { buildComment } from './comment.js';
import { compareWithAny, formatHeading } from './compare.js';
import { readDescription } from './description.js';
import { describeProblems, describeResult } from './messages.js';
import { syncComment } from './pr-comment.js';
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

/**
 * @param {typeof actionsCore} core
 * @param {string} name
 * @param {'true' | 'false'} fallback
 * @returns {boolean | null} null when the input is neither true nor false
 */
function getBoolean(core, name, fallback) {
  const value = core.getInput(name).trim().toLowerCase() || fallback;
  return value === 'true' ? true : value === 'false' ? false : null;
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

    const author = pullRequest.user?.login ?? '';
    if (matchAuthor(author, parseAuthorPatterns(core.getInput('skip-authors')))) {
      core.notice(`Skipped: the pull request author ${author} is in skip-authors.`, {
        title: 'Pull request template',
      });
      return;
    }

    const templatePath = core.getInput('template-path').trim();
    const requireContent = getBoolean(core, 'require-section-content', 'true');
    if (requireContent === null) {
      core.setFailed('Set the require-section-content input to true or false.');
      return;
    }
    const comment = getBoolean(core, 'comment', 'false');
    if (comment === null) {
      core.setFailed('Set the comment input to true or false.');
      return;
    }
    const octokit = github.getOctokit(core.getInput('token', { required: true }));
    const repo = github.context.repo;
    const body = await readDescription({
      octokit,
      core,
      repo,
      pullRequest,
      runAttempt: github.context.runAttempt,
    });
    const at = { ...repo, ref: pullRequest.base.sha };
    /** @param {string | null} commentBody the comment to show, or null for none */
    const updateComment = async (commentBody) => {
      if (!comment) return;
      await syncComment({ octokit, core, repo, issueNumber: pullRequest.number, body: commentBody });
    };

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
        await updateComment(null);
      }
      return;
    }

    core.info(`Templates: ${templates.map((template) => template.path).join(', ')}`);
    const result = /** @type {NonNullable<ReturnType<typeof compareWithAny>>} */ (
      compareWithAny(templates, body, { requireContent })
    );
    const { template, comparison } = result;
    const problems = describeProblems(template, comparison);
    const headline = describeResult(templates.length, template, comparison);

    for (const { title, message } of problems.warnings) core.warning(message, { title });

    if (comparison.ok) {
      core.info(headline);
      await writeSummary(core, template, comparison, headline);
      await updateComment(null);
      return;
    }

    for (const { title, message } of problems.errors) core.error(message, { title });
    await writeSummary(core, template, comparison, headline);
    const { serverUrl, runId } = github.context;
    const runUrl = `${serverUrl}/${repo.owner}/${repo.repo}/actions/runs/${runId}`;
    await updateComment(buildComment({ headline, problems, runUrl }));
    core.setFailed(headline);
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));
  }
}
