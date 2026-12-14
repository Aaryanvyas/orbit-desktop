import { expect, it } from 'vitest';
import { EmptyDocx, docxText, hasDocxDocument } from '../src/main/docx';
import { fixtureZip } from '../src/main/docx-fixture';

const entryName = 'word/document.xml';
const wrap = (body: string) => fixtureZip({ [entryName]: '<w:document><w:body>' + body + '</w:body></w:document>' });
const run = (text: string) => '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>';

it('replaces out-of-range or malformed numeric references and keeps unknown named ones', () => {
  expect(docxText(wrap(run('a&#0;b&#xD800;c&#x110000;d&#xZZ;e')))).toEqual({ text: 'a\ufffdb\ufffdc\ufffdd\ufffde', truncated: false });
  expect(docxText(wrap(run('&#65;&#x42;&#X43;&#9;!')))).toEqual({ text: 'ABC\t!', truncated: false });
  expect(docxText(wrap(run('&nbsp; &copy; &amp;lt;'))).text).toBe('&nbsp; &copy; &lt;');
  expect(docxText(wrap(run('&constructor; &toString;'))).text).toBe('&constructor; &toString;');
});

it('keeps CDATA text inside runs and ignores text outside w:t', () => {
  expect(docxText(wrap('<w:p><w:r><w:t><![CDATA[a < b & c]]></w:t></w:r></w:p>')).text).toBe('a < b & c');
  expect(docxText(wrap('<w:p>loose text<w:r><w:t>kept</w:t></w:r></w:p>')).text).toBe('kept');
});

it('reads attributes that contain angle brackets and quotes', () => {
  const body = '<w:p w:rsidR="00A>1" w:x=\'say "hi"\'><w:r><w:t xml:space="preserve"> spaced </w:t></w:r></w:p>';
  expect(docxText(wrap(body)).text).toBe(' spaced');
});

it('rejects crossed, stray and unterminated tags', () => {
  for (const body of [
    '<w:p><w:r><w:t>x</w:r></w:t></w:p>',
    '</w:p>' + run('x'),
    run('x') + '<w:p',
    run('x') + '<w:p a="unterminated>',
  ]) {
    expect(() => docxText(wrap(body))).toThrow();
  }
});

it('raises EmptyDocx for documents that only hold deleted text, field codes or whitespace breaks', () => {
  for (const body of [
    '<w:p><w:r><w:delText>gone</w:delText></w:r></w:p>',
    '<w:p><w:r><w:instrText>PAGE</w:instrText></w:r></w:p>',
    '<w:p/><w:p><w:r><w:br/><w:tab/></w:r></w:p>',
  ]) {
    expect(() => docxText(wrap(body))).toThrow(EmptyDocx);
  }
});

it('collapses long runs of blank paragraphs to one empty line', () => {
  expect(docxText(wrap(run('one') + '<w:p/><w:p/><w:p/><w:p/>' + run('two'))).text).toBe('one\n\ntwo');
});

it('reports whether the document entry exists without parsing it', () => {
  expect(hasDocxDocument(fixtureZip({ [entryName]: 'not even xml' }))).toBe(true);
  expect(hasDocxDocument(fixtureZip({ 'word/other.xml': '<x/>' }))).toBe(false);
  expect(() => docxText(fixtureZip({ 'word/other.xml': '<x/>' }))).toThrow();
});
