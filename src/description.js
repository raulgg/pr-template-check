// Reads the pull request description to check.

/**
 * The description from the event payload, or, on a re-run, the current one.
 *
 * A re-run reuses the original event payload, so its description can be out of
 * date. On a re-run (attempt 2 or later), this reads the pull request through
 * the API instead. If that fails, for example because the token can't read
 * pull requests in a private repository, it warns and uses the payload.
 * The description never passes through a shell.
 *
 * @param {{
 *   octokit: { rest: { pulls: { get: Function } } },
 *   core: { info: Function, warning: Function },
 *   repo: { owner: string, repo: string },
 *   pullRequest: { number: number, body?: string | null },
 *   runAttempt?: number,
 * }} options
 * @returns {Promise<string>}
 */
export async function readDescription({ octokit, core, repo, pullRequest, runAttempt }) {
  const fromEvent = typeof pullRequest.body === 'string' ? pullRequest.body : '';
  if (!(Number(runAttempt) > 1)) return fromEvent;

  try {
    const { data } = await octokit.rest.pulls.get({ ...repo, pull_number: pullRequest.number });
    core.info(`Re-run ${runAttempt}: checking the current description, read through the API.`);
    return typeof data.body === 'string' ? data.body : '';
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    core.warning(
      `This re-run checked the description from the original event, which may be out of date: ` +
        `reading the current one failed (${reason}). Grant the pull-requests read permission ` +
        `to check the current description on re-runs.`,
      { title: 'Description from the original event' },
    );
    return fromEvent;
  }
}
