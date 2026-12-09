// A fake Octokit that serves repository contents from a map of path to text,
// and keeps a pull request's issue comments in memory.

/**
 * @param {Record<string, string>} files
 * @param {{
 *   comments?: { id: number, body: string, user: { login: string, type: string } }[],
 *   failComments?: (method: string) => unknown,
 *   authenticatedLogin?: string,
 * }} [options]
 *   comments: the pull request's comments, edited in place.
 *   failComments: returns an error to throw from an issues method, or nothing.
 *   authenticatedLogin: the token's user; without it, getAuthenticated returns 403 like GITHUB_TOKEN.
 */
export function fakeOctokit(files, { comments = [], failComments = () => undefined, authenticatedLogin } = {}) {
  const calls = [];
  const getContent = async ({ path, ref }) => {
    calls.push({ path, ref });
    if (Object.hasOwn(files, path)) {
      return {
        data: {
          type: 'file',
          name: path.split('/').pop(),
          path,
          encoding: 'base64',
          content: Buffer.from(files[path]).toString('base64'),
        },
      };
    }
    const prefix = path === '' ? '' : `${path}/`;
    const children = new Map();
    for (const file of Object.keys(files)) {
      if (!file.startsWith(prefix)) continue;
      const [name, ...rest] = file.slice(prefix.length).split('/');
      children.set(name, rest.length > 0 ? 'dir' : 'file');
    }
    if (children.size === 0) {
      throw Object.assign(new Error('Not Found'), { status: 404 });
    }
    return {
      data: [...children].map(([name, type]) => ({ name, type, path: `${prefix}${name}` })),
    };
  };

  const commentCalls = [];
  let nextId = Math.max(1000, ...comments.map((comment) => comment.id)) + 1;
  const bot = { login: 'github-actions[bot]', type: 'Bot' };
  /** @param {string} method @param {Function} fn */
  const issuesMethod = (method, fn) => async (params) => {
    commentCalls.push({ method, ...params });
    const error = failComments(method);
    if (error) throw error;
    return fn(params);
  };
  const find = (id) => {
    const index = comments.findIndex((comment) => comment.id === id);
    if (index === -1) throw Object.assign(new Error('Not Found'), { status: 404 });
    return index;
  };
  const issues = {
    listComments: issuesMethod('listComments', async ({ per_page = 30, page = 1 }) => ({
      data: comments.slice((page - 1) * per_page, page * per_page).map((comment) => ({ ...comment })),
    })),
    createComment: issuesMethod('createComment', async ({ body }) => {
      const comment = { id: nextId++, body, user: bot };
      comments.push(comment);
      return { data: { ...comment } };
    }),
    updateComment: issuesMethod('updateComment', async ({ comment_id, body }) => {
      comments[find(comment_id)].body = body;
      return { data: {} };
    }),
    deleteComment: issuesMethod('deleteComment', async ({ comment_id }) => {
      comments.splice(find(comment_id), 1);
      return { data: {} };
    }),
  };
  const users = {
    async getAuthenticated() {
      if (!authenticatedLogin) {
        throw Object.assign(new Error('Resource not accessible by integration'), { status: 403 });
      }
      return { data: { login: authenticatedLogin } };
    },
  };
  // Like Octokit's paginate: requests pages until one comes back short.
  const paginate = async (method, params) => {
    const all = [];
    for (let page = 1; ; page++) {
      const { data } = await method({ ...params, page });
      all.push(...data);
      if (data.length < (params.per_page ?? 30)) return all;
    }
  };
  return { rest: { repos: { getContent }, issues, users }, paginate, calls, comments, commentCalls };
}
