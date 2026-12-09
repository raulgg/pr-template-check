// Reads the headings and the HTML comments of a Markdown document.
//
// Heading extraction is adapted from `getHeaders` in bpmn-io/actions
// (src/pull-request-quality/util.js), Copyright (c) 2014-present Camunda
// Services GmbH, MIT-style license. See THIRD_PARTY_NOTICES.md.

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
// Lines that cannot continue a paragraph that a setext underline turns into a heading.
const NOT_PARAGRAPH = /^ {0,3}(?:[-+*][ \t]|\d{1,9}[.)][ \t]|>|\||<)|^(?: {4}|\t)/;

/**
 * Splits Markdown into lines, with CRLF and CR turned into LF.
 * @param {string} markdown
 */
function lines(markdown) {
  return String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
}

/**
 * Walks the document once. Lines inside code fences come back as `null`.
 * HTML comments are cut out of the other lines and returned separately.
 * @param {string} markdown
 * @returns {{ text: (string | null)[], comments: string[] }}
 */
function scan(markdown) {
  const text = [];
  const comments = [];
  let fence = null;
  let comment = null;

  for (const line of lines(markdown)) {
    if (fence) {
      const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
        fence = null;
      }
      text.push(null);
      continue;
    }

    let rest = line;
    let kept = '';
    // A line that starts with a comment, or ends one, is an HTML block: no heading on it.
    let htmlBlock = /^ {0,3}<!--/.test(line);

    if (comment !== null) {
      htmlBlock = true;
      const end = rest.indexOf('-->');
      if (end === -1) {
        comment += `\n${rest}`;
        text.push('');
        continue;
      }
      comments.push(`${comment}\n${rest.slice(0, end + 3)}`);
      comment = null;
      rest = rest.slice(end + 3);
    } else {
      const open = rest.match(FENCE_OPEN);
      if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
        fence = open[1];
        text.push(null);
        continue;
      }
    }

    for (;;) {
      const start = rest.indexOf('<!--');
      if (start === -1) {
        kept += rest;
        break;
      }
      kept += rest.slice(0, start);
      const end = rest.indexOf('-->', start + 4);
      if (end === -1) {
        comment = rest.slice(start);
        break;
      }
      comments.push(rest.slice(start, end + 3));
      rest = rest.slice(end + 3);
    }

    text.push(htmlBlock ? '' : kept);
  }

  return { text, comments };
}

/**
 * Drops YAML front matter, which templates in PULL_REQUEST_TEMPLATE/ may have.
 * @param {string} markdown
 */
export function stripFrontMatter(markdown) {
  const all = lines(markdown);
  if (all[0]?.trim() !== '---') return all.join('\n');
  const end = all.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line));
  return end === -1 ? all.join('\n') : all.slice(end + 1).join('\n');
}

/**
 * The text two headings compare by: trimmed, inner whitespace collapsed, lower case.
 * @param {string} text
 */
export function normalizeHeadingText(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * @typedef {{ level: number, text: string, key: string }} Heading
 * `text` is the heading as written; `key` is the level and the normalized text.
 */

/**
 * @param {number} level
 * @param {string} text
 * @returns {Heading}
 */
function heading(level, text) {
  const clean = text.trim().replace(/\s+/g, ' ');
  return { level, text: clean, key: `${level} ${normalizeHeadingText(clean)}` };
}

/**
 * The ATX (`## Title`) and setext (`Title` over `===` or `---`) headings of a
 * document, in order. Headings inside code fences and HTML comments are left out.
 * @param {string} markdown
 * @returns {Heading[]}
 */
export function extractHeadings(markdown) {
  const { text } = scan(markdown);
  const headings = [];
  let paragraph = [];

  for (const line of text) {
    if (line === null || line.trim() === '') {
      paragraph = [];
      continue;
    }

    const atx = line.match(ATX_HEADING);
    if (atx) {
      const title = (atx[2] ?? '').replace(/(?:^|[ \t]+)#+$/, '');
      if (title.trim()) headings.push(heading(atx[1].length, title));
      paragraph = [];
      continue;
    }

    const underline = line.match(SETEXT_UNDERLINE);
    if (underline && paragraph.length > 0) {
      headings.push(heading(underline[1][0] === '=' ? 1 : 2, paragraph.join(' ')));
      paragraph = [];
      continue;
    }

    if (NOT_PARAGRAPH.test(line) || /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) {
      paragraph = [];
    } else {
      paragraph.push(line);
    }
  }

  return headings;
}

/**
 * The HTML comments of a document, outside code fences, in order and without repeats.
 * Line endings are LF.
 * @param {string} markdown
 * @returns {string[]}
 */
export function extractComments(markdown) {
  return [...new Set(scan(markdown).comments)];
}

/**
 * Whether a document still holds this comment, outside code fences. Whitespace
 * differences are ignored.
 * @param {string} markdown
 * @param {string} comment
 */
export function containsComment(markdown, comment) {
  const squash = (value) => value.replace(/\s+/g, ' ').trim();
  const wanted = squash(comment);
  return scan(markdown).comments.some((found) => squash(found) === wanted);
}
