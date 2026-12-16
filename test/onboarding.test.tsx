import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { presets, requiresProviderKey, type ProviderKind } from '../src/shared';
import { decodeHistory } from '../src/main/history-codec';
import { Onboarding, setupChoices, setupProblem } from '../src/ui/onboarding';

it('starts with exactly three routes and a skip button, not a wall of providers or credential fields', () => {
  const screen = renderToStaticMarkup(<Onboarding connections={[]} onFinish={() => {}} onSkip={() => {}}/>);
  expect(screen.match(/data-route=/g)).toHaveLength(3);
  for (const title of ['Sign in with ChatGPT', 'Use an API key', 'Use a local model', 'Skip setup']) expect(screen).toContain(title);
  expect(screen).toContain('Step 1 of 2');
  expect(screen).toContain('class="onboard-track" aria-hidden="true"');
  expect(screen).toContain('class="provider-choices" role="group" aria-labelledby="onboard-heading"');
  expect(screen.match(/<button /g)).toHaveLength(4);
  expect(screen.match(/class="section-icon"/g)).toHaveLength(3);
  expect(screen).not.toContain('<input');
});

it('keeps every provider reachable exactly once without asking a local or signed-in account for a key', () => {
  const routes = setupChoices.map(route => [...route.providers]).flat();
  expect(routes.sort()).toEqual(Object.keys(presets).sort());
  for (const kind of Object.keys(presets) as ProviderKind[]) {
    expect(requiresProviderKey(kind)).toBe(!['codex', 'custom', 'lmstudio', 'ollama'].includes(kind));
    const connection = { kind, id: '', name: presets[kind].label, url: presets[kind].url || 'http://localhost:9000/v1', model: 'default' };
    expect(setupProblem(connection, '', ['default'])?.field).toBe(requiresProviderKey(kind) ? 'key' : undefined);
  }
});

it('honors a saved skip or completion across restarts, with and without a connection', () => {
  const local = { id: 'local', kind: 'ollama', name: 'Ollama', url: presets.ollama.url, model: 'small' };
  for (const connections of [[], [local]]) {
    const old = decodeHistory(JSON.stringify({ firstRun: false, connections, threads: [] })).data;
    expect(old.firstRun).toBe(false);
    expect(decodeHistory(JSON.stringify(old)).data.firstRun).toBe(false);
  }
});
