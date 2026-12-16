import { useEffect, useState } from 'react';
import type { Orbit } from '../shared';

export function subscribeToUpdates(orbit: Pick<Orbit, 'onUpdateReady' | 'updateReady'>, setReady: (ready: boolean) => void) {
  let waiting = true;
  const unsubscribe = orbit.onUpdateReady(value => { waiting = false; setReady(value); });
  void orbit.updateReady().then(result => { if (waiting && result.ok) setReady(result.value); }).catch(() => {});
  return () => { waiting = false; unsubscribe(); };
}

/** No notification or progress UI during checks. Only a verified download gets an action. */
export function UpdateAction({ busy, hasDrafts, notify }: {
  busy: boolean; hasDrafts: () => boolean; notify: (message: string) => void;
}) {
  const [ready, setReady] = useState(false);
  const [restarting, setRestarting] = useState(false);
  useEffect(() => subscribeToUpdates(window.orbit, setReady), []);

  async function restart() {
    if (!ready || busy || restarting) return;
    setRestarting(true);
    try {
      const result = await window.orbit.restartToUpdate(hasDrafts());
      if (!result.ok) notify(result.error);
    } catch { notify('Orbit couldn’t restart. Try again later.'); }
    finally { setRestarting(false); }
  }
  return ready ? <button type="button" className="restart-update" disabled={busy || restarting}
    title={busy ? 'Finish or pause your work before restarting.' : 'Restart Orbit to install the downloaded update.'}
    onClick={() => void restart()}>{restarting ? 'Restarting…' : 'Restart to update'}</button> : null;
}
