// Finds the pull request templates of a repository at a commit, through the
// GitHub API, with no checkout.

const TEMPLATE_FILE = /^pull_request_template\.md$/i;
const TEMPLATE_FOLDER = /^pull_request_template$/i;
const MARKDOWN_FILE = /\.md$/i;

// The places GitHub looks for a pull request template, in its order.
export const SEARCH_DIRECTORIES = ['.github', '', 'docs'];

/**
 * @typedef {{ path: string, content: string }} Template
 * @typedef {{ owner: string, repo: string, ref: string }} Location
 * @typedef {{ rest: { repos: { getContent: Function } } }} Octokit
 */

/**
 * @param {unknown} error
 */
function isNotFound(error) {
  return /** @type {{ status?: number }} */ (error)?.status === 404;
}

/**
 * The entries of a directory, or `null` when the directory or file does not exist.
 * @param {Octokit} octokit
 * @param {Location} at
 * @param {string} path
 */
async function getContent(octokit, at, path) {
  try {
    const { data } = await octokit.rest.repos.getContent({ ...at, path });
    return data;
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/**
 * @param {Octokit} octokit
 * @param {Location} at
 * @param {string} path
 * @returns {Promise<Template | null>}
 */
async function readFile(octokit, at, path) {
  const data = await getContent(octokit, at, path);
  if (!data || Array.isArray(data) || data.type !== 'file') return null;
  if (typeof data.content !== 'string' || data.encoding !== 'base64') {
    throw new Error(`Could not read ${path}: the API did not return its content.`);
  }
  return { path, content: Buffer.from(data.content, 'base64').toString('utf8') };
}

/**
 * The Markdown templates in a PULL_REQUEST_TEMPLATE folder, sorted by path.
 * @param {Octokit} octokit
 * @param {Location} at
 * @param {{ type: string, name: string, path: string }[]} entries
 */
async function readFolder(octokit, at, entries) {
  const files = entries
    .filter((entry) => entry.type === 'file' && MARKDOWN_FILE.test(entry.name))
    .map((entry) => entry.path)
    .sort();
  const templates = await Promise.all(files.map((path) => readFile(octokit, at, path)));
  return templates.filter((template) => template !== null);
}

/**
 * Reads the template at `path`: one file, or a folder of Markdown templates.
 * @param {Octokit} octokit
 * @param {Location} at
 * @param {string} path
 * @returns {Promise<Template[]>}
 */
export async function readTemplatePath(octokit, at, path) {
  const clean = path.trim().replace(/^\.?\/+/, '').replace(/\/+$/, '');
  const data = await getContent(octokit, at, clean);
  if (!data) return [];
  if (Array.isArray(data)) return readFolder(octokit, at, data);
  const file = await readFile(octokit, at, clean);
  return file ? [file] : [];
}

/**
 * Finds the templates GitHub would offer for a pull request.
 *
 * In `.github/`, the repository root, and `docs/`, it looks for
 * `pull_request_template.md` and a `PULL_REQUEST_TEMPLATE/` folder, in any case.
 * It returns the first single template found, then every template in the
 * first folder found.
 *
 * @param {Octokit} octokit
 * @param {Location} at
 * @returns {Promise<Template[]>}
 */
export async function findTemplates(octokit, at) {
  const listings = await Promise.all(
    SEARCH_DIRECTORIES.map((directory) => getContent(octokit, at, directory)),
  );

  let single = null;
  let folder = null;
  for (const listing of listings) {
    if (!Array.isArray(listing)) continue;
    single ??= listing.find((entry) => entry.type === 'file' && TEMPLATE_FILE.test(entry.name));
    folder ??= listing.find((entry) => entry.type === 'dir' && TEMPLATE_FOLDER.test(entry.name));
  }

  const templates = [];
  if (single) {
    const file = await readFile(octokit, at, single.path);
    if (file) templates.push(file);
  }
  if (folder) {
    const entries = await getContent(octokit, at, folder.path);
    if (Array.isArray(entries)) templates.push(...(await readFolder(octokit, at, entries)));
  }
  return templates;
}
