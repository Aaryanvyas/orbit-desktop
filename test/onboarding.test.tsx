import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { presets, requiresProviderKey, type ProviderKind } from '../src/shared';
import { Onboarding } from '../src/ui/onboarding';

it('offers every provider during initial setup and requires keys for hosted presets', () => {
  const screen = renderToStaticMarkup(<Onboarding connections={[]} onFinish={() => {}} onSkip={() => {}}/>);
  for (const kind of Object.keys(presets) as ProviderKind[]) {
    expect(screen).toContain('data-provider="' + kind + '"');
    expect(requiresProviderKey(kind)).toBe(!['codex', 'custom', 'lmstudio', 'ollama'].includes(kind));
  }
});
