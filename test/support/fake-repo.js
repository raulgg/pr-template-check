// A fake Octokit that serves repository contents from a map of path to text.

export function fakeOctokit(files) {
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
  return { rest: { repos: { getContent } }, calls };
}
