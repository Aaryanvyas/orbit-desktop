import { useEffect, useRef, useState } from 'react';
import type { Connection } from '../shared';

export function TalkButton({ connection, setGoal, setActive }: {
  connection?: Connection; setGoal: (text: string) => void; setActive: (active: boolean) => void;
}) {
  const [model, setModel] = useState(connection?.kind === 'custom' ? 'whisper-1' : 'gpt-transcribe');
  const [status, setStatus] = useState('');
  const [phase, setPhase] = useState<'idle' | 'holding' | 'checking' | 'review' | 'sending'>('idle');
  const seq = useRef(0);
  const held = useRef(false);

  function reset(message = '') {
    seq.current++;
    held.current = false;
    setActive(false);
    setPhase('idle');
    setStatus(message);
    void window.orbit.driveVoice('discard');
  }
  useEffect(() => {
    if (phase === 'idle') return;
    const cancel = () => reset('Voice cancelled.');
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || phase === 'sending') cancel(); };
    window.addEventListener('keydown', key);
    window.addEventListener('blur', cancel);
    if (phase === 'sending') window.addEventListener('pointermove', cancel);
    const timer = window.setTimeout(cancel, phase === 'holding' ? 12000 : 30000);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pointermove', cancel);
      window.clearTimeout(timer);
    };
  }, [phase]);
  useEffect(() => () => { seq.current++; void window.orbit.driveVoice('discard'); }, []);

  async function hold() {
    if (phase !== 'idle' || held.current) return;
    held.current = true;
    const id = ++seq.current;
    setActive(true);
    setPhase('holding');
    setStatus('Starting microphone…');
    const result = await window.orbit.driveVoice('hold', model);
    if (id !== seq.current) return;
    if (!result.ok) return reset(result.error);
    setStatus('Microphone on · Release to finish');
  }
  async function release() {
    if (!held.current) return;
    held.current = false;
    const id = ++seq.current;
    setPhase('checking');
    setStatus('Checking the phrase on this PC…');
    const result = await window.orbit.driveVoice('release');
    if (id !== seq.current) return;
    if (!result.ok) return reset(result.error);
    setPhase('review');
    setStatus('Windows heard “' + result.value + '”. Send audio only if the entire phrase is safe to share.');
  }
  async function send() {
    const id = ++seq.current;
    setPhase('sending');
    setStatus('Transcribing… Move or press Esc to cancel.');
    const result = await window.orbit.driveVoice('send');
    if (id !== seq.current) return;
    if (result.ok) setGoal(result.value);
    reset(result.ok ? 'Review the request before starting Drive.' : result.error);
  }

  if (!connection || !['openai', 'custom'].includes(connection.kind))
    return <p className="muted">Push-to-talk needs a connection that supports audio transcription.</p>;
  return <div className="quick-settings">
    <p className="muted">Hold for one short phrase, up to 12 seconds. Wait for “Microphone on”.
      Windows checks it locally before you choose whether to send the audio to {connection.name}.</p>
    <div className="form-grid"><label>Transcription model<input value={model} disabled={phase !== 'idle'}
      maxLength={80} onChange={event => setModel(event.target.value)}/></label></div>
    <div className="form-actions">
      {(phase === 'idle' || phase === 'holding') && <button type="button" className="secondary" aria-pressed={phase === 'holding'}
        onPointerDown={e => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          void hold();
        }}
        onPointerUp={() => void release()} onPointerCancel={() => reset()}
        onLostPointerCapture={() => { if (held.current) reset(); }}
        onKeyDown={e => { if (e.key === ' ' && !e.repeat) { e.preventDefault(); void hold(); } }}
        onKeyUp={e => { if (e.key === ' ') void release(); }}
        onBlur={() => { if (held.current) reset(); }}>Hold to talk</button>}
      {phase === 'review' && <button type="button" className="primary" onClick={() => void send()}>Send audio to transcribe</button>}
      {phase !== 'idle' && <button type="button" className="secondary" onClick={() => reset()}>Discard</button>}
    </div>
    {status && <p className="muted" role="status">{status}</p>}
  </div>;
}
