import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EmptyChat } from '../src/ui/empty-chat';
import { Icon, ThoughtLine } from '../src/ui/visuals';

const css = readFileSync(new URL('../src/ui/theme.css', import.meta.url), 'utf8');

describe('Observatory', () => {
  it('defines the scale once and resolves all of its references', () => {
    const tokens = css.match(/--(?:space|type|radius|motion)-[a-z0-9-]+(?=:)/g) ?? [];
    expect(tokens).toEqual(expect.arrayContaining(['--space-4', '--type-heading', '--radius-card', '--motion-follow']));
    expect(new Set(tokens).size).toBe(tokens.length);
    for (const [, token] of css.matchAll(/var\((--(?:space|type|radius|motion)-[a-z0-9-]+)/g)) {
      expect(tokens).toContain(token);
    }
  });

  it('keeps the solar track decorative and the four actions named', () => {
    const html = renderToStaticMarkup(<EmptyChat name="Long name" setPrompt={() => undefined}/>);
    expect(html).toMatch(/<svg class="horizon"[^>]*aria-hidden="true"/);
    expect(html).toContain('class="horizon-dot"');
    expect(html.match(/<button/g)).toHaveLength(4);
    expect(html.match(/<strong>[^<]+<\/strong>/g)).toHaveLength(4);
  });

  it('does not repeat the assistant mark on a thinking disclosure', () => {
    const html = renderToStaticMarkup(<ThoughtLine text="Study the table" milliseconds={4500}/>);
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('class="mark"');
    for (const name of ['controls', 'fleet'] as const) {
      expect(renderToStaticMarkup(<Icon name={name}/>)).toContain('stroke-width="1.75"');
    }
  });
});
