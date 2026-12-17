import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { RenderMessage } from '../src/ui/visuals';
import { renderReady } from './render-ready';

vi.mock('../src/ui/reply-markdown', () => { throw Error('Local reply formatter missing'); });
vi.mock('../src/ui/math-plugins', () => { throw Error('Local math formatter missing'); });

it('keeps raw input inert and readable while loading and after a missing formatter', async () => {
  const text = 'Line one\n<script>no()</script>\n![chart](https://example.org/chart) **photo 37**';
  const photos = new Map([[37, { id: 'a'.repeat(32), name: 'chart.png', mime: 'image/png', kind: 'image' as const, size: 3 }]]);
  const reply = <RenderMessage text={text} photos={photos} openPhoto={vi.fn()}/>;
  const pending = renderToStaticMarkup(reply);
  const unavailable = await renderReady(reply);
  expect(pending).toContain('data-formatting="true"');
  expect(unavailable).not.toContain('data-formatting');
  for (const html of [pending, unavailable]) {
    expect(html).toContain('Line one\n&lt;script&gt;no()&lt;/script&gt;');
    expect(html).toContain('![chart](https://example.org/chart) **photo 37**</p>');
    expect(html).not.toMatch(/<script|<img|<a |<button|href=|src=|orbit-file:/);
  }
});

it('buffers incomplete links and final words even when formatting is unavailable', async () => {
  const html = await renderReady(<RenderMessage text={'First line\n\nRead these notes [link](https://example.org'} streaming/>);
  expect(html).toContain('First line</p>');
  expect(html).toContain('Read these notes</p>');
  expect(html).not.toContain('example.org');
});

it('keeps a math reply readable when its optional plugins are unavailable too', async () => {
  const html = await renderReady(<RenderMessage text="Solve $x^2$"/>);
  expect(html).toContain('<p class="plain-reply">Solve $x^2$</p>');
});
