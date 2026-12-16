import { useState } from 'react';
import type { DriveLauncherOptions } from '../drive-types';

export function DriveLauncherPanel({ value = { tray: false, shortcut: false }, onSaved }: {
  value?: DriveLauncherOptions; onSaved?: (options: DriveLauncherOptions) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function save(options: DriveLauncherOptions) {
    setBusy(true);
    try {
      const result = await window.orbit.driveLauncher(options);
      if (result.ok) onSaved?.(result.value.options);
      setNotice(result.ok ? result.value.notice : result.error);
    } catch { setNotice('Couldn’t change Drive’s Windows shortcuts. Try again.'); }
    finally { setBusy(false); }
  }
  return <details className="quick-settings">
    <summary>Windows tray and shortcut</summary>
    <p className="muted">These open Drive Settings or stop a session. They never turn on capture or the microphone.
      They are available while Orbit is open.</p>
    <label className="checkbox"><input type="checkbox" checked={value.tray} disabled={busy}
      onChange={event => void save({ ...value, tray: event.target.checked })}/> Show Drive in the Windows tray</label>
    <label className="checkbox"><input type="checkbox" checked={value.shortcut} disabled={busy}
      onChange={event => void save({ ...value, shortcut: event.target.checked })}/> Open Drive Settings with Ctrl + Alt + Shift + D</label>
    {notice && <p className="muted" role="status">{notice}</p>}
  </details>;
}
