import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isLocalProvider, presets, requiresProviderKey, type Connection, type ProviderKind } from '../shared';
import { OllamaSetup } from './ollama-setup';
import { CodexSignIn } from './codex-sign-in';
import { Icon, Mark } from './visuals';

export const setupChoices = [
  { id: 'plan', title: 'Sign in with ChatGPT', hint: 'Use your plan through the installed Codex CLI.', icon: 'chat', providers: ['codex'] },
  { id: 'key', title: 'Use an API key', hint: 'Connect to a hosted provider or a compatible server.', icon: 'gear',
    providers: ['openai', 'anthropic', 'google', 'openrouter', 'custom'] },
  { id: 'local', title: 'Use a local model', hint: 'Get a model in Ollama or choose one in LM Studio.', icon: 'bolt',
    providers: ['ollama', 'lmstudio'] },
] as const;
type Choice = (typeof setupChoices)[number];

function setupError(message: string, kind: ProviderKind) {
  if (/rate limited|hit a limit|429/.test(message)) return 'The provider is rate limited or out of quota. Check your quota or try again later.';
  if (/rejected the API key|turned down the API key|denied access/.test(message)) return 'The provider rejected access. Check your API key and whether it can use this model.';
  if (/rejected the request \(404\)/.test(message)) return 'The model or endpoint was not found. Check the base URL and the model ID.';
  if (isLocalProvider(kind) && /not listening|nothing is listening|too long|could not reach/i.test(message)) {
    return 'Could not reach ' + presets[kind].label + '. Start its local server and try again.';
  }
  return message;
}

export type SetupField = 'url' | 'model' | 'key';

/** The first field that prevents a connection test, in the order the fields appear, with the message to show. */
export function setupProblem(connection: Connection, key: string, models: string[]): { field: SetupField; message: string } | undefined {
  const local = isLocalProvider(connection.kind);
  if (connection.kind === 'custom' && !connection.url.trim()) return { field: 'url', message: 'Enter the base URL of your server.' };
  if (local && !models.includes(connection.model)) {
    return { field: 'model', message: models.length ? 'Choose a model to continue.' : 'No model is loaded yet. Choose Refresh models after starting ' + presets[connection.kind].label + '.' };
  }
  if (!local && !connection.model.trim()) return { field: 'model', message: 'Enter a model ID, or choose Load models to pick one.' };
  if (!local && requiresProviderKey(connection.kind) && !connection.keyMask && !key.trim()) return { field: 'key', message: 'Enter your API key.' };
  return undefined;
}

function errorField(message: string): SetupField | undefined {
  if (/API key|rejected access/i.test(message)) return 'key';
  if (/base URL|endpoint/i.test(message)) return 'url';
  return undefined;
}

export function Onboarding({ connections, onFinish, onSkip }: {
  connections: Connection[]; onFinish: (connection: Connection) => void; onSkip: () => void;
}) {
  const [choice, setChoice] = useState<Choice>();
  const [connection, setConnection] = useState<Connection>();
  const [signedIn, setSignedIn] = useState(false);
  const [key, setKey] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [invalid, setInvalid] = useState<SetupField>();
  const title = useRef<HTMLHeadingElement>(null);
  const urlField = useRef<HTMLInputElement>(null);
  const modelInput = useRef<HTMLInputElement>(null);
  const modelSelect = useRef<HTMLSelectElement>(null);
  const keyField = useRef<HTMLInputElement>(null);
  useEffect(() => { title.current?.focus(); }, [choice]);

  function clearResult() {
    setError('');
    setInvalid(undefined);
    setReply('');
  }

  function loadedModels(list: string[], preferred?: string) {
    clearResult();
    setModels(list);
    if (list.length) setConnection(current => current && ({
      ...current, model: preferred ?? (list.includes(current.model) ? current.model : list[0]),
    }));
  }

  function problemAt(message: string, field?: SetupField) {
    setError(message);
    setInvalid(field);
    const input = field === 'url' ? urlField.current : field === 'key' ? keyField.current
      : field === 'model' ? modelSelect.current ?? modelInput.current : undefined;
    requestAnimationFrame(() => input?.focus());
  }

  async function detect(picked: Connection) {
    clearResult();
    setModels([]);
    setBusy('Checking for models…');
    try {
      const result = isLocalProvider(picked.kind)
        ? await window.orbit.probeLocal(picked.kind) : await window.orbit.models(picked, key);
      if (!result.ok) {
        const message = setupError(result.error, picked.kind);
        problemAt(message, errorField(message));
      } else if (!result.value.length) {
        setError(picked.kind === 'lmstudio' ? 'Load a model in LM Studio, then choose Refresh models.'
          : 'This server returned no models. Enter a model ID or check the server.');
      } else loadedModels(result.value);
    } catch { setError('Couldn’t check models. Try again.'); }
    finally { setBusy(''); }
  }

  function choose(route: Choice, kind: ProviderKind = route.providers[0]) {
    const picked = connections.find(item => item.kind === kind) ??
      { id: '', kind, name: presets[kind].label, url: presets[kind].url, model: kind === 'codex' ? 'default' : '' };
    setChoice(route);
    setConnection(picked);
    setSignedIn(false);
    setKey('');
    setModels([]);
    clearResult();
    if (kind === 'lmstudio') void detect(picked);
  }

  const kind = connection?.kind;
  const local = isLocalProvider(kind);
  const loaded = models.includes(connection?.model ?? '');
  const waiting = Boolean(busy);
  const unavailable = waiting || (kind === 'codex' && !signedIn) || (local && !loaded);

  async function test(event?: FormEvent) {
    event?.preventDefault();
    if (!connection || unavailable) return;
    const problem = setupProblem(connection, key, models);
    if (problem) { problemAt(problem.message, problem.field); return; }
    clearResult();
    setBusy('Waiting for the model…');
    try {
      const result = await window.orbit.testConnection(connection, key);
      if (!result.ok) {
        const message = setupError(result.error, connection.kind);
        problemAt(message, errorField(message));
      } else setReply(result.value);
    } catch { setError('Couldn’t complete the connection test. Try again.'); }
    finally { setBusy(''); }
  }

  async function save() {
    if (!connection || !reply || unavailable) return;
    setError('');
    setBusy('Saving the connection…');
    try {
      const result = await window.orbit.saveConnection(connection, key);
      if (result.ok) { setKey(''); onFinish(result.value); }
      else setError(result.error);
    } catch { setError('Couldn’t save the connection. Try again.'); }
    finally { setBusy(''); }
  }

  async function skip() {
    if (waiting) return;
    setError('');
    setBusy('Opening Orbit…');
    try {
      const result = await window.orbit.dismissSetup();
      if (result.ok) { setKey(''); onSkip(); }
      else setError(result.error);
    } catch { setError('Couldn’t save your choice. Try again.'); }
    finally { setBusy(''); }
  }

  const problemProps = (field: SetupField) => invalid === field && error
    ? { 'aria-invalid': true as const, 'aria-describedby': 'onboard-error' } : {};
  return <main className="onboarding scroll" aria-labelledby="onboard-heading">
    <div className="onboard-content">
      <header className="onboard-heading">
        <span className="onboard-mark"><Mark size={36}/></span>
        <div><p className="onboard-step">Welcome to Orbit <span aria-hidden="true">·</span> Step {choice ? 2 : 1} of 2</p>
          <h1 id="onboard-heading" tabIndex={-1} ref={title}>{choice?.title ?? 'How do you want to connect?'}</h1>
          <p>{choice ? 'Test with a short greeting. Your first chat starts with an example you can edit.'
            : 'Choose one to get started. You can change it in Settings.'}</p>
        </div>
      </header>
      {!choice && <div className="provider-choices">{setupChoices.map(route => <button type="button" key={route.id}
        className="provider-choice" data-route={route.id} disabled={waiting} onClick={() => choose(route)}>
        <span className="section-icon"><Icon name={route.icon}/></span>
        <span><strong>{route.title}</strong><small>{route.hint}</small></span>
      </button>)}</div>}
      {choice && connection && <form className="onboard-panel" noValidate onSubmit={event => void test(event)}>
        <div className="form-grid onboard-fields">
          {choice.id !== 'plan' && <label className="wide">Provider<select data-provider value={kind} disabled={waiting}
            onChange={event => choose(choice, event.target.value as ProviderKind)}>
            {choice.providers.map(provider => <option key={provider} value={provider}>{presets[provider].label}</option>)}
          </select></label>}
          {kind === 'custom' && <label className="wide">Base URL<input type="url" required maxLength={2048}
            placeholder="http://localhost:8000/v1" value={connection.url} disabled={waiting} ref={urlField} {...problemProps('url')}
            onChange={event => { setConnection({ ...connection, url: event.target.value }); setModels([]); clearResult(); }}/></label>}
          {kind === 'codex' && <CodexSignIn disabled={waiting} onReady={ready => { setSignedIn(ready); clearResult(); }}/>}
          {kind === 'ollama' && <OllamaSetup disabled={waiting} onModels={loadedModels}/>}
          {local ? <label className="wide">Model<select value={loaded ? connection.model : ''} disabled={waiting || !models.length}
            ref={modelSelect} {...problemProps('model')} aria-describedby={!models.length ? 'onboard-models-reason' : undefined}
            onChange={event => { setConnection({ ...connection, model: event.target.value }); clearResult(); }}>
            <option value="" disabled>{waiting ? 'Looking for models…' : 'Choose a model'}</option>
            {models.map(model => <option key={model} value={model}>{model}</option>)}
          </select></label> : kind !== 'codex' && <>
            <label>Model ID<input required value={connection.model} list="onboard-models" maxLength={256}
              disabled={waiting} placeholder="Enter a model ID" ref={modelInput} {...problemProps('model')}
              onChange={event => { setConnection({ ...connection, model: event.target.value }); clearResult(); }}/>
              <datalist id="onboard-models">{models.map(model => <option key={model} value={model}/>)}</datalist>
            </label>
            <label>API key {kind === 'custom' && '(optional)'}<input type="password" autoComplete="off"
              required={requiresProviderKey(connection.kind) && !connection.keyMask} maxLength={4096} value={key}
              placeholder={connection.keyMask ? 'Saved key' : 'Enter your API key'} disabled={waiting} ref={keyField} {...problemProps('key')}
              onChange={event => { setKey(event.target.value); setModels([]); clearResult(); }}/></label>
          </>}
        </div>
        {local && !models.length && <p id="onboard-models-reason" className="visually-hidden">Select an installed model after the server responds.</p>}
        {reply && <div className="onboard-reply" role="status"><strong>Connected</strong><p>{reply}</p></div>}
        <div className="form-actions onboard-controls">
          {!reply && kind !== 'codex' && kind !== 'ollama' && <button className="secondary" type="button" disabled={waiting}
            onClick={() => void detect(connection)}>{local ? 'Refresh models' : 'Load models'}</button>}
          <button className={reply ? 'secondary' : 'primary'} type="submit" data-test disabled={unavailable}>
            {reply ? 'Test again' : 'Test connection'}</button>
          {reply && <button type="button" className="primary" data-start disabled={unavailable} onClick={() => void save()}>Start chatting</button>}
        </div>
      </form>}
      {busy && <p className="onboard-status" role="status">{busy}</p>}
      {error && <p id="onboard-error" className="onboard-status error" role="alert">{error}</p>}
      <footer className="onboard-footer">
        {choice && <button type="button" className="secondary" disabled={waiting} onClick={() => {
          setChoice(undefined); setConnection(undefined); setKey(''); setModels([]); clearResult();
        }}>Back</button>}
        <button type="button" className="setup-later" disabled={waiting} onClick={() => void skip()}>Skip setup</button>
      </footer>
    </div>
  </main>;
}
