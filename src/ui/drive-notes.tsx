import { useState } from 'react';
import type { DriveAppNote } from '../drive-types';

export function DriveNotesEditor({ notes = [], onSaved }: {
  notes?: DriveAppNote[]; onSaved?: (notes: DriveAppNote[]) => void;
}) {
  const [program, setProgram] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  async function save(values: DriveAppNote[], summary: string) {
    setBusy(true);
    try {
      const result = await window.orbit.driveAppNotes(values);
      if (result.ok) { onSaved?.(result.value); setProgram(''); setNote(''); }
      setStatus(result.ok ? summary : result.error);
    } catch { setStatus('Couldn’t save the app notes. Try again.'); }
    finally { setBusy(false); }
  }

  return <details className="quick-settings">
    <summary>Notes for one app</summary>
    <p className="muted">Save a short preference, like “Prefer the Home tab”. Use the app's exact program filename.
      Never add passwords or private details. Notes stay here until you choose to share them for a matching window.
      They do not change approvals.</p>
    {notes.length > 0 && <ul aria-label="Saved app notes">
      {notes.map(item => <li key={item.program}>
        <strong>{item.program}</strong>{' · '}{item.note}{' '}
        <button className="secondary" type="button" disabled={busy} aria-label={'Edit note for ' + item.program}
          onClick={() => { setProgram(item.program); setNote(item.note); }}>Edit</button>{' '}
        <button className="secondary" type="button" disabled={busy} aria-label={'Remove note for ' + item.program}
          onClick={() => void save(notes.filter(n => n.program !== item.program), 'App note removed.')}>Remove</button>
      </li>)}
    </ul>}
    <div className="form-grid">
      <label>Program filename<input value={program} maxLength={53} placeholder="notepad.exe"
        disabled={busy} spellCheck={false} autoComplete="off" onChange={e => setProgram(e.target.value)}/></label>
      <label>Preference<input value={note} maxLength={120} placeholder="Prefer the Home tab"
        disabled={busy} onChange={e => setNote(e.target.value)}/></label>
    </div>
    <div className="form-actions"><button type="button" className="secondary" disabled={busy || !program.trim() || !note.trim()}
      onClick={() => {
        const name = program.trim().toLowerCase();
        void save([...notes.filter(n => n.program !== name), { program: name, note: note.trim() }], 'App note saved.');
      }}>Save app note</button></div>
    {status && <p role="status" className="muted">{status}</p>}
  </details>;
}
