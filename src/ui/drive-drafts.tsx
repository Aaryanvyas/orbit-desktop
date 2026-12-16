import { useState } from 'react';
import type { DriveDraft } from '../drive-types';

export function DriveDraftsPanel({ values = [], draft, busy, onLoad, onSaved }: {
  values?: DriveDraft[]; draft: string; busy: boolean; onLoad: (goal: string) => void; onSaved?: (values: DriveDraft[]) => void;
}) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  async function save(next: DriveDraft[], message: string) {
    setSaving(true);
    try {
      const result = await window.orbit.driveDrafts(next);
      if (result.ok) { setName(''); onSaved?.(result.value); }
      setNotice(result.ok ? message : result.error);
    } catch { setNotice('Couldn’t save your Drive drafts. Try again.'); }
    finally { setSaving(false); }
  }

  return <details className="quick-settings">
    <summary>Saved dry runs</summary>
    <p className="muted">Save a request you wrote, not a recording of Drive’s steps.
      Loading it only fills a new Dry-run. Nothing starts until you choose Start.</p>
    {values.length > 0 ? <ul aria-label="Saved Drive drafts">
      {values.map(item => <li key={item.name}><strong>{item.name}</strong>{' '}
        <button type="button" className="secondary" disabled={busy || saving} aria-label={'Load ' + item.name + ' as a dry run'}
          onClick={() => onLoad(item.goal)}>Load</button>{' '}
        <button type="button" className="secondary" disabled={busy || saving} aria-label={'Remove saved draft ' + item.name}
          onClick={() => void save(values.filter(v => v.name !== item.name), 'Saved dry run removed.')}>Remove</button>
      </li>)}
    </ul> : <p className="muted">No saved dry runs yet.</p>}
    <label>Draft name<input maxLength={32} value={name} disabled={busy || saving} placeholder="Check a menu"
      onChange={e => setName(e.target.value)}/></label>
    <div className="form-actions"><button type="button" className="secondary" disabled={busy || saving || !name.trim() || !draft.trim()}
      onClick={() => {
        const label = name.trim();
        void save([...values.filter(v => v.name.toLowerCase() !== label.toLowerCase()), { name: label, goal: draft.trim() }],
          'Saved as a dry-run draft.');
      }}>Save current request</button></div>
    {notice && <p className="muted" role="status">{notice}</p>}
  </details>;
}
