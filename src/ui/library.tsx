import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { AppData, PhoneHealth, PhoneStatus } from '../shared';
import { Icon } from './visuals';
import { HistoryPicker } from './history-picker';
import { ErrorNote } from './error-note';
import { moveFocus } from './keyboard';
import { itemName } from './personal';
import { phoneDot } from './phone-health';
// Loaded on first use to keep the main bundle small.
const Plugins = lazy(() => import('./plugins').then(module => ({ default: module.Plugins })));

export function Library({ data, update, close, usePrompt, openChat, initial = 'prompts', reviewPlugin = false }: {
  data: AppData; update: React.Dispatch<React.SetStateAction<AppData>>; close: () => void; usePrompt: (value: string) => void; openChat?: (id: string) => void;
  initial?: 'prompts' | 'persona' | 'backups' | 'plugins'; reviewPlugin?: boolean;
}) {
  const [tab, setTab] = useState(initial);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState(false);
  const [backupPending, setBackupPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const blocked = backupPending || saving;
  const [codeInvalid, setCodeInvalid] = useState(false);
  const codeField = useRef<HTMLTextAreaElement>(null);
  function note(text: string, failed = false) { setStatus(text); setError(failed); }
  async function submit(message: string, work: () => Promise<void>) {
    if (blocked) return;
    setSaving(true);
    note(message);
    try { await work(); }
    catch { note('Orbit could not confirm this change. Check the library and try again.', true); }
    finally { setSaving(false); }
  }
  async function fromCode() {
    if (tab === 'backups' || tab === 'plugins') return;
    const result = await window.orbit.importCode(tab, code);
    if (!result.ok) { note(result.error, true); setCodeInvalid(true); codeField.current?.focus(); return; }
    setCodeInvalid(false);
    update(result.value); setCode(''); note(tab === 'prompts' ? 'Prompt pack imported.' : 'Persona added to the library.');
  }
  async function copy(type: 'prompts' | 'persona', name?: string) {
    const result = await window.orbit.copyShareCode(type, name)
      .catch(() => ({ ok: false as const, error: 'The code could not be copied. Try again.' }));
    note(result.ok ? 'Share code copied.' : result.error, !result.ok);
  }
  async function importSession() {
    setBackupPending(true);
    note('Choose a Claude Code or Codex session to import…');
    const result = await window.orbit.importSession()
      .catch(() => ({ ok: false as const, error: 'The file did not open. Choose a file and try again.' }));
    setBackupPending(false);
    if (!result.ok) { note(result.error, true); return; }
    if (!result.value) { note(''); return; }
    update(result.value.data);
    if (result.value.added && openChat) { openChat(result.value.id); return; }
    note(result.value.added ? 'Imported ' + result.value.title + '.' : result.value.title + ' is already in your history.');
  }
  async function importBackup() {
    setBackupPending(true);
    note('Choose a backup file to import…');
    const result = await window.orbit.importBackup()
      .catch(() => ({ ok: false as const, error: 'The file did not open. Choose a file and try again.' }));
    setBackupPending(false);
    if (!result.ok) { note(result.error, true); return; }
    if (result.value) {
      update(result.value.data);
      note('Imported ' + result.value.added + ' chats. Skipped ' + result.value.skipped + ' already in your history.');
    } else note('');
  }
  return <section className="settings scroll library-page" aria-labelledby="library-title"><div className="page-inner">
    <div className="page-heading"><div><h1 id="library-title">Library</h1><p>Keep the prompts, personas and tools you use again.</p></div><button className="icon-plain" aria-label="Close library" title="Close library" onClick={close}><Icon name="close"/></button></div>
    <div className="segment library-tabs" role="group" aria-label="Library section" onKeyDown={event => moveFocus(event, 'horizontal')}>{(['prompts', 'persona', 'plugins', 'backups'] as const).map(value => <button key={value} className={value === tab ? 'selected' : ''} disabled={blocked} aria-pressed={value === tab} onClick={() => { setTab(value); setCode(''); setCodeInvalid(false); note(''); }}>{value === 'persona' ? 'Personas' : value === 'backups' ? 'Chat backups' : value === 'plugins' ? 'Plugins' : 'Saved prompts'}</button>)}</div>
    {status && (error ? <ErrorNote id="library-error" error={status}/> : <p className="page-notice" role="status">{status}</p>)}
    {tab === 'prompts' && <>
      <section className="setting-card"><div className="section-label"><span className="section-icon"><Icon name="book"/></span><div><h2>Saved prompts</h2><p>Use a prompt to put it in the composer.</p></div></div>
        <div className="saved-list" aria-busy={saving}>{data.prompts.map(prompt => <button key={prompt.text} className="saved-item" aria-label={'Use prompt ' + itemName(prompt.title || prompt.text)} onClick={() => usePrompt(prompt.text)}><span><strong>{prompt.title}</strong><small>{prompt.text}</small></span><Icon name="send" size={16}/></button>)}
          {!data.prompts.length && <p className="muted library-empty">No saved prompts yet. Write one and choose Save prompt, or import a prompt pack.</p>}</div>
        <form className="prompt-editor" onSubmit={event => {
          event.preventDefault();
          void submit('Saving prompt…', async () => {
            const result = await window.orbit.savePrompt({ title, text: body });
            if (!result.ok) { note(result.error, true); return; }
            update(result.value); setTitle(''); setBody(''); note('Prompt saved.');
          });
        }}>
          <label>Title<input disabled={saving} value={title} onChange={event => setTitle(event.target.value)} maxLength={60} placeholder="Optional name"/></label>
          <label>Prompt<textarea disabled={saving} value={body} onChange={event => setBody(event.target.value)} maxLength={4000} rows={2} placeholder="Enter a prompt you use often"/></label>
          <div className="form-actions"><button type="button" className="secondary" disabled={saving || !data.prompts.length} aria-describedby={data.prompts.length ? undefined : 'prompt-pack-reason'} onClick={() => void copy('prompts')}>Copy prompt pack</button><button className="primary" disabled={saving || !body.trim()} aria-describedby={body.trim() ? undefined : 'save-prompt-reason'}>Save prompt</button></div>
          {!data.prompts.length && <p id="prompt-pack-reason" className="visually-hidden">Save a prompt first to copy a prompt pack.</p>}
          {!body.trim() && <p id="save-prompt-reason" className="visually-hidden">Enter a prompt to save it.</p>}
        </form>
      </section>
    </>}
    {tab === 'persona' && <section className="setting-card"><div className="section-label"><span className="section-icon"><Icon name="bulb"/></span><div><h2>Personas</h2><p>Choose the instructions to use for new chats.</p></div></div><div className="saved-list">
      {data.personas.map(persona => <div className="persona-item" key={persona.name}><span><strong>{persona.name}</strong><small>{persona.tagline || 'Imported Orbit persona'}</small></span><button className="secondary" disabled={saving} aria-label={'Copy code for persona ' + itemName(persona.name)} onClick={() => void copy('persona', persona.name)}>Copy code</button><button className="primary" disabled={saving} aria-label={(persona.name === data.activePersona ? 'In use: ' : 'Use in new chats: ') + itemName(persona.name)} aria-pressed={persona.name === data.activePersona} onClick={() => {
        void submit('Updating persona…', async () => {
          const result = await window.orbit.persona(persona.name === data.activePersona ? undefined : persona.name);
          if (result.ok) { update(result.value); note(''); }
          else note(result.error, true);
        });
      }}>{persona.name === data.activePersona ? 'In use' : 'Use in new chats'}</button></div>)}
      {!data.personas.length && <p className="muted library-empty">No personas yet. Copy a persona code from Orbit on Android and import it below.</p>}
    </div></section>}
    {tab === 'plugins' && <Suspense fallback={<p className="muted" role="status">Loading plugins…</p>}><Plugins note={note} initialReview={reviewPlugin}/></Suspense>}
    {tab === 'plugins' ? null : tab !== 'backups' ? <details key={tab} className="setting-card library-import"
      open={tab === 'persona' && !data.personas.length}>
      <summary>{tab === 'prompts' ? 'Import a prompt pack' : 'Import a persona'}</summary>
      <form className="prompt-editor" onSubmit={event => {
        event.preventDefault(); void submit('Checking your code…', fromCode);
      }}>
        <label>{tab === 'prompts' ? 'Import an Orbit prompt pack' : 'Import an Orbit persona'}<textarea ref={codeField} readOnly={saving} value={code} aria-invalid={codeInvalid || undefined} aria-describedby={codeInvalid && error ? 'library-error' : undefined}
          onChange={event => { setCode(event.target.value); setCodeInvalid(false); }} placeholder={tab === 'prompts' ? 'orbit-prompts:v1:…' : 'orbit-persona:v1:…'} rows={2} maxLength={124000}/></label>
        <div className="form-actions align-end"><button className="primary" disabled={saving || !code.trim()} aria-describedby={code.trim() ? undefined : 'import-code-reason'}>Import code</button></div>
        {!code.trim() && <p id="import-code-reason" className="visually-hidden">Paste a share code to import it.</p>}
      </form>
    </details> : <section className="setting-card"><div className="section-label"><span className="section-icon"><Icon name="file"/></span><div><h2>Import Android chats</h2><p>Choose an Orbit chat backup JSON file. Existing chats stay in your library.</p></div></div><button className="primary" disabled={backupPending} onClick={() => void importBackup()}>Choose a backup</button></section>}
    {tab === 'backups' && <HistoryPicker blocked={blocked} busy={setBackupPending} update={update} open={openChat}/>}
    {tab === 'backups' && <details className="setting-card library-import"><summary>Import a session file</summary><div className="section-label"><span className="section-icon"><Icon name="file"/></span><div><h2>Continue a Claude Code or Codex session</h2><p>Choose a session file (.jsonl). Claude Code keeps them in .claude/projects and Codex in .codex/sessions, in your user folder. Orbit imports the conversation text; tool calls and their output stay out. The file is read on this PC and nothing is uploaded.</p></div></div><button className="secondary" disabled={backupPending} onClick={() => void importSession()}>Choose a session</button></details>}
  </div></section>;
}

type PhoneResult = { ok: true; value: PhoneStatus } | { ok: false; error: string };
const phoneRefreshFailed = 'Orbit could not check phone access. Try again.';

function ago(time?: number) {
  if (!time) return 'Never connected';
  const minutes = Math.round((Date.now() - time) / 60_000);
  return minutes < 1 ? 'Seen just now' : minutes < 60 ? 'Seen ' + minutes + ' min ago' : 'Seen ' + new Date(time).toLocaleDateString();
}

export const pairingExpiredNote = 'That pairing code expired. Choose Show pairing code to get a new one.';

/** True once a pairing code that was on screen has run out without a phone using it. */
export function pairingExpired(showing: boolean, shownUntil: number | undefined, now: number) {
  return !showing && shownUntil !== undefined && shownUntil <= now;
}

/** Pair Orbit Android with this PC, choose the folders it may work in, and revoke phones. */
export function Phone({ close, onHealth }: { close: () => void; onHealth?: (value: PhoneHealth) => void }) {
  const [status, setStatus] = useState<PhoneStatus>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const request = useRef(0);
  const [now, setNow] = useState(Date.now());
  const [shownUntil, setShownUntil] = useState<number>();
  function show(result: PhoneResult) {
    if (result.ok) {
      setStatus(result.value); onHealth?.(phoneDot(result.value)); setNotice(result.value.error ?? '');
      const offer = result.value.offer;
      // Remember when the last code ran out, so an expired code is explained instead of silently vanishing.
      setShownUntil(previous => offer ? offer.expires : previous !== undefined && previous <= Date.now() ? previous : undefined);
    }
    else setNotice(result.error);
  }
  async function refresh() {
    const order = ++request.current;
    const result = await window.orbit.phoneStatus().catch(() => ({ ok: false as const, error: phoneRefreshFailed }));
    if (request.current !== order) return;
    setRefreshFailed(!result.ok);
    show(result);
  }
  async function act(work: () => Promise<PhoneResult>) {
    if (busy) return;
    request.current++;
    setBusy(true);
    try {
      const result = await work().catch(() => ({ ok: false as const, error: 'That change did not finish. Check the connection and try again.' }));
      if (result.ok) {
        request.current++;
        setRefreshFailed(false);
      }
      show(result);
    } finally { setBusy(false); }
  }
  useEffect(() => {
    void refresh();
    const stop = window.orbit.onPhone(() => void refresh());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { request.current++; stop(); clearInterval(timer); };
  }, []);
  const offer = status?.offer && status.offer.expires > now ? status.offer : undefined;
  const left = offer ? Math.max(0, Math.round((offer.expires - now) / 1000)) : 0;
  const expired = pairingExpired(Boolean(offer), shownUntil, now);
  return <section className="settings scroll phone-page" aria-labelledby="phone-title"><div className="page-inner">
    <div className="page-heading"><div><h1 id="phone-title">Phone</h1><p>Start and follow tasks from Orbit on Android. Review each change before it runs.</p></div><button className="icon-plain" aria-label="Close phone" title="Close phone" onClick={close}><Icon name="close"/></button></div>
    {notice && <ErrorNote error={notice}/>}
    {refreshFailed && <button type="button" className="secondary phone-retry" disabled={busy} onClick={() => {
      setRefreshFailed(false); setNotice(''); void refresh();
    }}>Try again</button>}
    {!status ? (!refreshFailed && <p className="setting-card muted" role="status">Checking phone access…</p>)
      : !status.available ? (!notice && <p className="setting-card muted">Phone pairing is not available on this PC.</p>) : <>
    <section className="setting-card phone-access">
      <div className="section-label"><span className="section-icon"><Icon name="phone"/></span><div><h2>Phone access</h2>
        <p role="status">{status.listening ? 'On. Paired phones can reach this PC.' : 'Off. Nothing on this PC listens for phones.'}</p></div></div>
      <label className="checkbox"><input type="checkbox" role="switch" checked={Boolean(status?.enabled)} disabled={busy || !status}
        onChange={event => void act(() => window.orbit.phoneSettings({ enabled: event.target.checked }))}/> Let paired phones connect</label>
      <details className="phone-network"><summary>Network and task access</summary>
      {status.listening && <p className="muted">Listening on port {status.port}.</p>}
      <div className="settings-toggle"><label className="checkbox"><input type="checkbox" checked={Boolean(status?.fleetAccess)} disabled={busy || !status}
        onChange={event => void act(() => window.orbit.phoneSettings({ fleetAccess: event.target.checked }))}/> Allow fleet access</label>
      <p className="muted font-note">Paired phones can control text tasks and tasks in shared folders. New text tasks use your provider balance. Fleet approvals stay on this PC.</p></div>
      <div className="settings-toggle"><label className="checkbox"><input type="checkbox" checked={Boolean(status?.tailnet)} disabled={busy || !status}
        onChange={event => void act(() => window.orbit.phoneSettings({ tailnet: event.target.checked }))}/> Also accept phones on my Tailscale network</label>
      <p className="muted font-note">Off by default. With it on, phones signed in to your own Tailscale account can reach this PC away from home. Orbit never accepts connections from the open internet.</p></div>
      </details>
    </section>
    <section className="setting-card">
      <div className="section-label"><span className="section-icon"><Icon name="phone"/></span><div><h2>Pair a phone</h2><p>Open Orbit Desktop from your profile on Android. Scan the code or paste it, then check the fingerprint. The code works once for five minutes.</p></div></div>
      {offer && status?.qr ? <div className="phone-pairing">
        <svg className="phone-qr" role="img" aria-label="Pairing code" viewBox={'-4 -4 ' + (status.qr.size + 8) + ' ' + (status.qr.size + 8)} shapeRendering="crispEdges">
          <rect x="-4" y="-4" width={status.qr.size + 8} height={status.qr.size + 8} fill="#ffffff"/><path d={status.qr.path} fill="#000000"/></svg>
        <div><p role="status">Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>
          <p>PC fingerprint<br/><strong className="mono">{offer.fingerprint}</strong></p>
          {!status.hosts?.length && <p className="error" role="alert">This PC has no local network address. Connect to Wi-Fi or Ethernet first.</p>}
          <div className="form-actions"><button className="secondary" onClick={() => void window.orbit.copy(offer.qr).then(result => {
            setNotice(result.ok ? '' : result.error);
          }).catch(() => setNotice('The code could not be copied. Try again.'))}><Icon name="copy"/> Copy as text</button>
            <button className="secondary" disabled={busy} onClick={() => void act(() => window.orbit.phoneCancelPair())}>Cancel</button></div></div>
      </div> : <>
        {expired && <p className="muted" role="status">{pairingExpiredNote}</p>}
        <button className="primary" disabled={busy || !status?.listening} aria-describedby={status?.listening ? undefined : 'pair-reason'}
          onClick={() => void act(() => window.orbit.phonePair())}>Show pairing code</button></>}
      {!status?.listening && <p id="pair-reason" className="muted">Turn on Let paired phones connect to show a pairing code.</p>}
    </section>
    <section className="setting-card">
      <div className="section-label"><span className="section-icon"><Icon name="phone"/></span><div><h2>Paired phones</h2><p>Check that the code matches the one your phone shows. Revoke a phone you lose or no longer use.</p></div></div>
      {status?.devices?.length ? <ul className="phone-list">{status.devices.map(device => <li key={device.id}><span><strong>{device.name}</strong>
        <span className="muted">{device.connected ? 'Connected now' : ago(device.lastSeen)} · {device.fingerprint}</span></span>
        <button className="secondary danger-text" disabled={busy} aria-label={'Revoke phone ' + itemName(device.name)} onClick={() => void act(() => window.orbit.phoneRevoke(device.id))}>Revoke</button></li>)}</ul>
        : <p className="muted">No phones are paired.</p>}
    </section>
    <section className="setting-card">
      <div className="section-label"><span className="section-icon"><Icon name="folder"/></span><div><h2>Folders your phone can use</h2><p>Phone coding tasks stay in shared folders. Task controls determine which tools require approval.</p></div></div>
      {status?.folders?.length ? <ul className="phone-list">{status.folders.map(folder => <li key={folder.id}><span><strong>{folder.name}</strong><span className="muted">{folder.path}</span></span>
        <button className="secondary" disabled={busy} aria-label={'Remove folder ' + itemName(folder.name)} onClick={() => void act(() => window.orbit.phoneRemoveFolder(folder.id))}>Remove</button></li>)}</ul>
        : <p className="muted">No folders yet. Choose Add a folder to let your phone work in one.</p>}
      <button className="secondary phone-add-folder" disabled={busy || !status} onClick={() => void act(() => window.orbit.phoneAddFolder())}><Icon name="plus"/> Add a folder</button>
    </section>
    </>}
  </div></section>;
}
