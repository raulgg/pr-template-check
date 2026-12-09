// Creates, updates or deletes the action's comment on the pull request through
// the issue comments API. It never throws: a comment problem must not change
// the check's result.

import { hasMarker, sameContent } from './comment.js';

const TITLE = 'Pull request comment';

export const PERMISSION_NOTICE =
  'Could not update the pull request comment. The comment input needs the token to have the ' +
  '"pull-requests: write" permission. On pull_request events from forks and Dependabot, the token ' +
  'is read-only whatever the workflow asks for. The check result is not affected.';

/**
 * @typedef {{ id: number, body?: string | null, user?: { login?: string, type?: string } | null }} IssueComment
 */

/**
 * How to tell the comments this token wrote. A personal access token can name
 * its user. GITHUB_TOKEN and GitHub App tokens can't (the call returns 403),
 * and they always comment as a bot, so any bot author counts.
 * @param {any} octokit
 * @returns {Promise<(comment: IssueComment) => boolean>}
 */
async function ownedBy(octokit) {
  try {
    const { data } = await octokit.rest.users.getAuthenticated();
    if (data?.login) return (comment) => comment.user?.login === data.login;
  } catch {
    // Expected for GITHUB_TOKEN and App installation tokens.
  }
  return (comment) => comment.user?.type === 'Bot';
}

/** @param {unknown} error */
function statusOf(error) {
  return typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
}

/**
 * Makes the pull request show `body` in one comment, or no comment when `body`
 * is null. Only comments that carry the marker and that the token wrote are
 * touched. Of several, the newest is kept and the rest are deleted.
 * @param {{
 *   octokit: any,
 *   core: { info: (m: string) => void, notice: Function, warning: Function },
 *   repo: { owner: string, repo: string },
 *   issueNumber: number,
 *   body: string | null,
 * }} options
 */
export async function syncComment({ octokit, core, repo, issueNumber, body }) {
  try {
    const owned = await ownedBy(octokit);
    /** @type {IssueComment[]} */
    const comments = await octokit.paginate(octokit.rest.issues.listComments, {
      ...repo,
      issue_number: issueNumber,
      per_page: 100,
    });
    const ours = comments
      .filter((comment) => hasMarker(comment.body) && owned(comment))
      .sort((a, b) => a.id - b.id);
    const keep = body === null ? undefined : ours.at(-1);

    for (const comment of ours) {
      if (comment === keep) continue;
      try {
        await octokit.rest.issues.deleteComment({ ...repo, comment_id: comment.id });
      } catch (error) {
        // Another run deleted it first.
        if (statusOf(error) !== 404) throw error;
      }
      core.info(`Deleted the pull request comment ${comment.id}.`);
    }

    if (body === null) return;
    if (!keep) {
      const { data } = await octokit.rest.issues.createComment({ ...repo, issue_number: issueNumber, body });
      core.info(`Posted the pull request comment ${data?.id}.`);
    } else if (sameContent(keep.body ?? '', body)) {
      core.info(`The pull request comment ${keep.id} is up to date.`);
    } else {
      await octokit.rest.issues.updateComment({ ...repo, comment_id: keep.id, body });
      core.info(`Updated the pull request comment ${keep.id}.`);
    }
  } catch (error) {
    const status = statusOf(error);
    if (status === 403 || status === 404) {
      core.notice(PERMISSION_NOTICE, { title: TITLE });
    } else {
      const message = error instanceof Error ? error.message : String(error);
      core.warning(`Could not update the pull request comment: ${message}`, { title: TITLE });
    }
  }
}
