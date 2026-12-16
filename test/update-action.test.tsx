import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { subscribeToUpdates, UpdateAction } from '../src/ui/update-action';

// Seed the two states, since a server-side render never runs the preload subscription.
const state = vi.hoisted(() => ({ ready: false, restarting: false, index: 0 }));
vi.mock('react', async importOriginal => {
  const real = await importOriginal<typeof import('react')>();
  return { ...real, useState: () => real.useState(state.index++ ? state.restarting : state.ready) };
});

function render(ready: boolean, busy = false, restarting = false) {
  Object.assign(state, { ready, restarting, index: 0 });
  return renderToStaticMarkup(<UpdateAction busy={busy} hasDrafts={() => false} notify={() => {}}/>);
}

describe('quiet update action', () => {
  it('appears only for a ready update and blocks repeated or busy restarts', () => {
    expect(render(false)).toBe('');
    expect(render(true)).toContain('Restart to update</button>');
    expect(render(true)).not.toContain('disabled');
    expect(render(true, true)).toMatch(/disabled="".+Finish or pause/);
    expect(render(true, false, true)).toMatch(/disabled="".+Restarting…/);
  });
  it('keeps a newer event if the initial IPC answer arrives late, then unsubscribes', async () => {
    let onChange: (value: boolean) => void = () => {};
    const off = vi.fn();
    const show = vi.fn();
    const close = subscribeToUpdates({
      updateReady: async () => ({ ok: true, value: false }),
      onUpdateReady: listener => { onChange = listener; return off; },
    }, show);
    onChange(true);
    await Promise.resolve();
    expect(show.mock.calls).toEqual([[true]]);
    onChange(false);
    expect(show.mock.calls).toEqual([[true], [false]]);
    close();
    expect(off).toHaveBeenCalledOnce();
  });
  it('recovers an already downloaded update across a renderer reload', async () => {
    const show = vi.fn();
    const close = subscribeToUpdates({
      updateReady: async () => ({ ok: true, value: true }), onUpdateReady: () => () => {},
    }, show);
    await Promise.resolve();
    expect(show).toHaveBeenCalledWith(true);
    close();
  });
});
