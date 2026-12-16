import { useState } from 'react';
import type { AppData, MemoryItem, PersonalSettings, Thread } from '../shared';
import { Icon } from './visuals';
import { ErrorNote } from './error-note';

/** Shortens an item's text so an action button can name it without reading out a whole paragraph. */
export function itemName(text: string, limit = 60) {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return 'without a name';
  return flat.length > limit ? flat.slice(0, limit - 3).trimEnd() + '...' : flat;
}

interface SettingsProps { data: AppData; update: (next: AppData) => void }

export function Personal({ data, update }: SettingsProps) {
  const [fields, setFields] = useState<PersonalSettings>(() => data.personal ?? { name: '', about: '', reply: '' });
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const result = await window.orbit.setPersonal(fields);
      if (result.ok) { setFields(result.value); update({ ...data, personal: result.value }); setStatus('Saved'); }
      else setStatus(result.error);
    } catch { setStatus('Your profile did not save. Try again.'); }
    finally { setBusy(false); }
  }
  return <section className="setting-card" role="group" aria-labelledby="settings-profile"><div className="section-label">
    <span className="section-icon"><Icon name="profile"/></span><h2 id="settings-profile">Personal</h2></div>
    <form className="personal-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label>Name<input value={fields.name} maxLength={80} onChange={event => setFields({ ...fields, name: event.target.value })}/></label>
      <label>What should Orbit know about you?<textarea value={fields.about} maxLength={1500} rows={3}
        onChange={event => setFields({ ...fields, about: event.target.value })}/></label>
      <label>How should Orbit reply?<textarea value={fields.reply} maxLength={1500} rows={3}
        onChange={event => setFields({ ...fields, reply: event.target.value })}/></label>
      <div className="form-actions">{!busy && status && status !== 'Saved' ? <ErrorNote error={status}/>
        : <span role="status" className="muted">{busy ? 'Saving…' : status}</span>}<button className="primary" disabled={busy}>Save</button></div>
    </form>
  </section>;
}

export function Memory({ data, update }: SettingsProps) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function change(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); }
    catch { setError('Memory did not update. Try again.'); }
    finally { setBusy(false); }
  }
  async function toggle(value: boolean) {
    const result = await window.orbit.setUseMemory(value);
    if (result.ok) update({ ...data, useMemory: value }); else setError(result.error);
  }
  async function remove(item: MemoryItem) {
    const result = await window.orbit.removeMemory(item.id);
    if (result.ok) update({ ...data, memory: data.memory?.filter(memory => memory.id !== item.id) }); else setError(result.error);
  }
  return <section className="setting-card" role="group" aria-labelledby="settings-memory"><div className="section-label">
    <span className="section-icon"><Icon name="book"/></span><div><h2 id="settings-memory">Memory</h2>
    <p>Orbit uses these in every chat. Only you add them.</p></div></div>
    <label className="checkbox"><input type="checkbox" role="switch" checked={Boolean(data.useMemory)}
      disabled={busy} onChange={event => {
        const value = event.target.checked;
        void change(() => toggle(value));
      }}/> Use memory in chats</label>
    <div className="memory-list" aria-busy={busy}>{data.memory?.map(item => <div key={item.id}><p>{item.text}</p>
      <button type="button" className="icon-plain danger-text" aria-label={'Delete memory ' + itemName(item.text)} title="Delete memory"
        disabled={busy} onClick={() => void change(() => remove(item))}><Icon name="close" size={16}/></button>
    </div>)}</div>
    {busy && <p className="muted" role="status">Updating memory…</p>}
    {!data.memory?.length && <p className="muted">Nothing saved yet. Choose Remember this on a message to add it here.</p>}
    {error && <ErrorNote error={error}/>}
  </section>;
}

export function ArchivedChats({ chats, unarchive, remove }: {
  chats: Thread[]; unarchive: (chat: Thread) => void | Promise<string | undefined>; remove: (chat: Thread) => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function restore(chat: Thread) {
    if (busy) return;
    setBusy(true); setError('');
    try { setError((await unarchive(chat)) || ''); }
    catch { setError('This chat could not be restored. Try again.'); }
    finally { setBusy(false); }
  }
  return <section className="setting-card" role="group" aria-labelledby="settings-archive"><div className="section-label">
    <span className="section-icon"><Icon name="archive"/></span><h2 id="settings-archive">Archived chats</h2></div>
    {busy && <p className="muted" role="status">Restoring chat…</p>}
    {error && <ErrorNote error={error}/>}
    {chats.map(chat => <div className="archived-chat" key={chat.id}><span>{chat.title}</span>
      <button type="button" className="secondary" aria-label={'Unarchive chat ' + itemName(chat.title)} disabled={busy} onClick={() => void restore(chat)}>Unarchive</button>
      <button type="button" className="secondary danger-text" aria-label={'Delete chat ' + itemName(chat.title)} disabled={busy} onClick={() => remove(chat)}>Delete</button>
    </div>)}
    {!chats.length && <p className="muted">No archived chats. Choose Archive in a chat’s menu to keep it here.</p>}
  </section>;
}
