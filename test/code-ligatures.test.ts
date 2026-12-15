import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', 'src', 'ui', 'theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

it('turns off ligatures everywhere the code font is used', () => {
  // A font shorthand resets ligatures, so each rule that sets the code font must be listed in the no-ligature rule.
  const rule = css.match(/([^{}]+)\{\s*font-variant-ligatures:none;\s*\}/);
  expect(rule).not.toBeNull();
  const covered = new Set(rule![1].split(',').map(selector => selector.trim()));
  const users = [...css.matchAll(/([^{}]+)\{[^}]*var\(--code-font\)[^}]*\}/g)]
    .flatMap(match => match[1].split(',').map(selector => selector.trim()))
    .filter(selector => selector && selector !== ':root');
  expect(users.length).toBeGreaterThan(5);
  expect(users.filter(selector => !covered.has(selector))).toEqual([]);
});
