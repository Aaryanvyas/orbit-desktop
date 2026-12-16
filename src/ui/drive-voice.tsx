import { useEffect, useRef, useState } from 'react';
import type { Connection } from '../shared';

export function TalkButton({ connection, setGoal, setActive }: {
  connection?: Connection; setGoal: (text: string) => void; setActive: (active: boolean) => void;
}) {
  const [model, setModel] = useState(connection?.kind === 'custom' ? 'whisper-1' : 'gpt-transcribe');
  const [source, setSource] = useState<'pc' | 'service'>('pc');
  const [language, setLanguage] = useState('');
  const [languages, setLanguages] = useState<string[]>();
  const [preview, setPreview] = useState('');
  const canSend = connection?.kind === 'openai' || connection?.kind === 'custom';
  const local = source !== 'service' || !canSend;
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
    setPreview('');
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
  useEffect(() => {
    let active = true;
    void window.orbit.driveSpeechLanguages().then(result => {
      if (active) setLanguages(result.ok ? result.value : []);
    }).catch(() => { if (active) setLanguages([]); });
    return () => { active = false; };
  }, []);

  async function hold() {
    if (phase !== 'idle' || held.current) return;
    held.current = true;
    const id = ++seq.current;
    setActive(true);
    setPhase('holding');
    setStatus('Starting microphone…');
    const result = await window.orbit.driveVoice('hold', local ? { source: 'pc', language } : { source: 'service', model });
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
    setPreview(result.value);
    setPhase('review');
    setStatus(local ? 'Review the text Windows heard.' : 'Share audio only if the entire clip is safe to send.');
  }
  async function use() {
    const id = ++seq.current;
    const result = await window.orbit.driveVoice('use');
    if (id !== seq.current) return;
    if (result.ok) setGoal(result.value);
    reset(result.ok ? 'Text ready to edit. Drive has not started.' : result.error);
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

  return <div className="quick-settings">
    <p className="muted">Hold for up to 12 seconds. Wait for “Microphone on”. Review the text before you start Drive.
      {local ? ' Voice stays on this PC.' : ' Windows checks the clip before you choose whether to send it to ' + connection?.name + '.'}</p>
    <div className="form-grid">
      {canSend && <label>Voice processing<select disabled={phase !== 'idle'} value={source}
        onChange={e => setSource(e.target.value === 'service' ? 'service' : 'pc')}>
        <option value="pc">On this PC</option><option value="service">With the selected connection</option>
      </select></label>}
      {local ? <label>Speech language<select disabled={phase !== 'idle' || !languages?.length} value={language}
        onChange={e => setLanguage(e.target.value)}>
        <option value="">Windows default</option>
        {languages?.map(code => <option key={code} value={code}>{code}</option>)}
      </select></label> : <label>Transcription model<input value={model} disabled={phase !== 'idle'}
        maxLength={80} onChange={e => setModel(e.target.value)}/></label>}
    </div>
    {languages?.length === 0 && <p className="muted">No Windows speech language detected. Check Time &amp; language → Speech.</p>}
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
      {phase === 'review' && (local
        ? <button type="button" className="primary" onClick={() => void use()}>Use this text</button>
        : <button type="button" className="primary" onClick={() => void send()}>Send audio to transcribe</button>)}
      {phase !== 'idle' && <button type="button" className="secondary" onClick={() => reset()}>Discard</button>}
    </div>
    {status && <p className="muted" role="status">{status}</p>}
    {preview && phase === 'review' && <p lang={local ? language || undefined : undefined}>“{preview}”</p>}
  </div>;
}
