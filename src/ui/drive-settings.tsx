import { useEffect, useState } from 'react';
import type { DriveRequest } from '../drive-types';
import type { Connection } from '../shared';
import { Icon } from './visuals';
import { TalkButton } from './drive-voice';

export function DriveSettings({ connection }: { connection?: Connection }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<DriveRequest['mode']>('dry');
  const [app, setApp] = useState<DriveRequest['app']>('Calculator');
  const [vision, setVision] = useState(false);
  const [goal, setGoal] = useState('');
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => () => { void window.orbit.driveEnable(false); }, []);

  async function toggle(value: boolean) {
    const result = await window.orbit.driveEnable(value);
    setEnabled(result.ok && value);
    setNotice(result.ok ? '' : result.error);
    setMode('dry');
    setGoal('');
    setVision(false);
    setSpeaking(false);
  }

  async function start() {
    setBusy(true);
    setNotice('Screen session active. Move to pause or press Esc twice to stop.');
    try {
      const result = await window.orbit.driveRun({ mode, app, goal: goal.trim(), vision });
      setNotice(result.ok ? result.value : result.error);
    } finally { setBusy(false); }
  }

  return <section className="setting-card" aria-labelledby="drive-title">
    <div className="section-label"><span className="section-icon"><Icon name="bolt"/></span>
      <div><h2 id="drive-title">Drive for Windows</h2><p>Plan a step or control a supported foreground app.</p></div>
    </div>
    <label className="checkbox"><input type="checkbox" role="switch" checked={enabled}
      onChange={event => void toggle(event.target.checked)}/> Enable Drive until I leave Settings</label>
    {enabled && <>
      <p className="muted">Open the target app directly behind Orbit. Start minimizes Orbit and sends your request and
        numbered controls to {connection ? connection.name + ' · ' + connection.model : 'the selected model'}.
        Never include passwords or private information.</p>
      <div className="form-grid">
        <label>App<select disabled={busy} value={app} onChange={event => setApp(event.target.value as DriveRequest['app'])}>
          <option>Calculator</option><option>Notepad</option><option>Paint</option>
        </select></label>
        <label>Mode<select disabled={busy} value={mode} onChange={event => setMode(event.target.value as DriveRequest['mode'])}>
          <option value="dry">Dry-run</option><option value="ask">Ask each step</option><option value="drive">Drive</option>
        </select></label>
        <label className="wide">What should Drive do?<input disabled={busy} value={goal} autoComplete="off" spellCheck={false}
          maxLength={240} placeholder="Click plus" onChange={event => setGoal(event.target.value)}/></label>
      </div>
      {!busy && <TalkButton connection={connection} setGoal={setGoal} setActive={setSpeaking}/>}
      <label className="checkbox"><input type="checkbox" checked={vision} disabled={busy}
        onChange={event => setVision(event.target.checked)}/> Include changed, masked images for a vision model</label>
      <p className="muted">{mode === 'dry' ? 'Preview one step without sending input.'
        : mode === 'ask' ? 'Press F8 to confirm each step.' : 'Arithmetic and editor navigation can run automatically. Other actions need F8.'}
        {' '}Move to pause. Press Esc twice to stop. Sessions end after 12 steps or two minutes.</p>
      <div className="form-actions">
        {busy ? <button className="secondary" onClick={() => void window.orbit.driveStop()}>Stop Drive</button>
          : <button className="primary" disabled={speaking || !goal.trim() || !connection?.model} onClick={() => void start()}>
            {mode === 'dry' ? 'Start dry-run' : mode === 'ask' ? 'Start with approvals' : 'Start Drive'}</button>}
      </div>
    </>}
    {notice && <p className="muted" role="status">{notice}</p>}
  </section>;
}
