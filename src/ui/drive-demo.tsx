import { useRef, useState } from 'react';
import type { DriveDemo, DriveDemoChoice } from '../drive-types';

const examples = {
  navigation: 'Point at Plus in Calculator',
  change: 'Review Save in a sample editor',
  refused: 'Try a blocked window',
} satisfies Record<DriveDemoChoice, string>;

export function DriveDemoPanel() {
  const [example, setExample] = useState<DriveDemoChoice>('navigation');
  const [trial, setTrial] = useState<DriveDemo>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);

  async function show() {
    const id = ++turn.current;
    setBusy(true);
    setStatus('Checking the demo…');
    setTrial(undefined);
    try {
      const result = await window.orbit.driveDemo(example);
      if (id !== turn.current) return;
      if (!result.ok) setStatus(result.error);
      else { setTrial(result.value); setStatus('Demo complete. No input sent.'); }
    } catch {
      if (id === turn.current) setStatus('Couldn’t open the demo. Try again.');
    } finally { if (id === turn.current) setBusy(false); }
  }

  return <details className="quick-settings" onToggle={event => {
    if (!event.currentTarget.open) { turn.current++; setStatus(''); setBusy(false); setTrial(undefined); }
  }}>
    <summary>Try Drive without sharing your screen</summary>
    <p className="muted">These are sample windows. No model, screen capture, microphone or input is used.</p>
    <label>Demo example<select value={example} disabled={busy} onChange={event => {
      setExample(event.target.value as DriveDemoChoice);
      setTrial(undefined);
      setStatus('');
    }}>
      {Object.entries(examples).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
    </select></label>
    <div className="form-actions"><button type="button" className="secondary" disabled={busy}
      onClick={() => void show()}>Run demo</button></div>
    {trial && <dl className="form-grid" aria-label="Demo result">
      <div><dt>Window</dt><dd>{trial.window}</dd></div>
      <div><dt>Request</dt><dd>{trial.request}</dd></div>
      <div><dt>Would happen</dt><dd>{trial.proposed ? trial.asks
        ? trial.proposed + ' waits for your F8 approval in a live session.'
        : 'Drive points out ' + trial.proposed + '. You click it in Guide.'
        : 'Drive refuses this window without reading its controls.'}</dd></div>
      <div><dt>Did happen</dt><dd>Preview only.</dd></div>
    </dl>}
    {status && <p className="muted" role="status">{status}</p>}
  </details>;
}
