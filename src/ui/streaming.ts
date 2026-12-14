// A network delta can end halfway through a word or a Markdown delimiter.
// Only the preview is buffered. Saving, copying and the final render use the original reply.
const fenceStart = /^ {0,3}(`{3,}|~{3,})/;
const rule = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/;
const row = /^\s*\|/;

function stableLine(line: string): string {
  if (/^\s*(?:[#>*+`~-]+|\d+[.)]?)\s*$/.test(line)) return '';
  // Do not expose a link destination or briefly show an unstyled emphasis span.
  const link = line.match(/!?\[[^\]]*(?:\](?:\([^)]*)?)?$/);
  if (link) line = line.slice(0, link.index);
  const inline = /\\.|(`+|\*\*|__|~~)|(?<!\w)([*_])(?!\s)|(?<!\s)([*_])(?!\w)/g;
  let delimiter = '';
  let start = -1;
  for (const match of line.matchAll(inline)) {
    const token = match[1] ?? match[2] ?? match[3];
    if (!token) continue;
    if (token === delimiter) { delimiter = ''; start = -1; }
    else if (!delimiter && !match[3]) { delimiter = token; start = match.index; }
  }
  if (start !== -1) line = line.slice(0, start);
  // Ideographic text can break between characters. Long unbroken IDs can also
  // be painted incrementally because overflow-wrap:anywhere already breaks them.
  return line.replace(/[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{1,64}$/u,
    (word, start: number) => start && !/[\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(line[start - 1])
      ? word : '');
}

/** Split at real block boundaries so a new word doesn't reparse preceding paragraphs. */
export function streamingBlocks(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const last = lines.length - 1;
  const blocks: string[] = [];
  let fence = '';
  let start = 0;
  let table = false;
  const append = (end: number) => {
    const block = lines.slice(start, end).join('\n').trimEnd();
    if (block) blocks.push(block);
    start = end + 1;
  };
  for (let i = 0; i <= last; i++) {
    const line = lines[i];
    if (fence) {
      const clean = line.trim();
      if (clean.startsWith(fence) && !clean.replaceAll(fence[0], '')) fence = '';
      else if (i === last && fence.startsWith(clean)) lines[i] = '';
      continue;
    }
    const opening = fenceStart.exec(line);
    if (opening) {
      if (i === last) lines[i] = '';
      else fence = opening[1];
      continue;
    }
    if (!line.trim()) {
      table = false;
      // Preserve the parent list for indented continuations and loose items.
      if (!/^\s*(?:[-+*]|\d+[.)])\s/.test(lines[start]) && !/^ {2,}\S/.test(lines[i + 1] ?? '')) append(i);
      continue;
    }
    if (line.includes('|') && !table) {
      if (i === last || (i === last - 1 && (row.test(line) || /^\s*[:|-]/.test(lines[last])))) {
        if (row.test(line) || i !== last || /\s\|/.test(line)) {
          append(i);
          return blocks;
        }
      }
      table = i + 1 < last && rule.test(lines[i + 1]);
    }
    if (i === last) lines[i] = table ? '' : stableLine(line);
  }
  append(lines.length);
  return blocks;
}
