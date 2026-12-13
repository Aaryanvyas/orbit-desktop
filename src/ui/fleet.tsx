import { useEffect, useState } from 'react';
import type { ProviderKind } from '../shared';
import { presets } from '../shared';
import { fleetLimits, type FleetHealth, type FleetKey, type FleetSnapshot, type FleetTask, type FleetTaskStatus } from '../fleet-types';
import { Icon } from './visuals';

const poolProviders = ['openai', 'anthropic', 'google', 'openrouter', 'custom'] as const;

const statusLabels: Record<FleetTaskStatus, string> = {
  queued: 'Queued',
  'waiting-key': 'Waiting for a key',
  running: 'Running',
  paused: 'Paused',
  'needs-attention': 'Needs your attention',
  done: 'Done',
  stopped: 'Stopped',
};

const healthLabels: Partial<Record<FleetHealth, string>> = {
  stalled: 'Stalled',
  drifting: 'Drifting from the goal',
  looping: 'Repeating itself',
  finished: 'Finished',
};

const keyLabels: Record<FleetKey['state'], string> = {
  ready: 'Ready',
  busy: 'In use',
  cooling: 'Resting',
  disabled: 'Off',
};

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

function formatWait(ms: number) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 90) return `${seconds} s`;
  return `${Math.ceil(seconds / 60)} min`;
}

function excerpt(text: string, limit = 360) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit).trimEnd()}…` : clean;
}

function taskTone(task: FleetTask) {
  if (task.status === 'done') return 'done';
  if (task.status === 'needs-attention' || task.health === 'stalled' || task.health === 'drifting' || task.health === 'looping') return 'warn';
  if (task.status === 'running') return 'live';
  return 'idle';
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** Keys, concurrency and tasks for the fleet. Each running task holds one key. */
export function Fleet({ close }: { close: () => void }) {
  const [snapshot, setSnapshot] = useState<FleetSnapshot>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState<(typeof poolProviders)[number]>('openai');
  const [keysText, setKeysText] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [label, setLabel] = useState('');
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [model, setModel] = useState('');
  const [taskProvider, setTaskProvider] = useState<ProviderKind | 'any'>('any');
  const [maxTurns, setMaxTurns] = useState(40);
  const [open, setOpen] = useState<string>();
  const [now, setNow] = useState(Date.now());

  function apply<T>(result: Result<T>, done?: (value: T) => void) {
    if (result.ok) { setNotice(''); done?.(result.value); }
    else setNotice(result.error);
  }
  async function refresh() {
    const result = await window.orbit.fleetSnapshot();
    if (result.ok) setSnapshot(result.value);
  }
  async function run<T>(work: () => Promise<Result<T>>, done?: (value: T) => void) {
    setBusy(true);
    try { apply(await work(), done); await refresh(); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => { setNow(Date.now()); void refresh(); }, 1500);
    return () => clearInterval(poll);
  }, []);

  const keys = snapshot?.keys ?? [];
  const tasks = snapshot?.tasks ?? [];
  const totals = snapshot?.totals;
  const providerChoices = [...new Set(keys.map(key => key.provider))];

  return <section className="settings scroll fleet"><div className="page-inner">
    <div className="page-heading">
      <div><h1>Task fleet</h1><p>Run several long tasks at once. Each task takes one API key at a time, and Orbit keeps an eye on each one so it doesn't stall or drift.</p></div>
      <button className="icon-plain" aria-label="Close fleet" title="Close fleet" onClick={close}><Icon name="close"/></button>
    </div>
    {notice && <p className="error" role="status">{notice}</p>}

    <div className="fleet-summary" aria-label="Fleet totals">
      <Stat label="Running" value={totals ? `${totals.running} of ${snapshot?.concurrency ?? 0}` : '…'}/>
      <Stat label="Queued" value={String(totals?.queued ?? 0)}/>
      <Stat label="Keys ready" value={totals ? `${totals.ready} of ${totals.keys}` : '…'}/>
      <Stat label="Requests" value={compact.format(totals?.requests ?? 0)}/>
      <Stat label="Tokens" value={compact.format(totals?.tokens ?? 0)}/>
      <Stat label="Rate limits hit" value={compact.format(totals?.rateLimits ?? 0)}/>
    </div>

    <section className="setting-card">
      <div className="section-label"><span className="section-icon"><Icon name="bolt"/></span><div><h2>Keys</h2>
        <p>Keep up to {fleetLimits.maxKeys} keys from one or more providers. Keys are encrypted by Windows and never shown again. A key that hits a rate limit rests for a while, and the other keys keep working.</p></div></div>
      <div className="fleet-form">
        <label>Provider
          <select value={provider} onChange={event => setProvider(event.target.value as typeof provider)}>
            {poolProviders.map(item => <option key={item} value={item}>{presets[item].label}</option>)}
          </select>
        </label>
        {provider === 'custom' && <label>API address
          <input value={baseUrl} placeholder="https://example.com/v1" onChange={event => setBaseUrl(event.target.value)}/>
        </label>}
        <label>Name prefix <span className="hint">optional</span>
          <input value={label} maxLength={40} placeholder={presets[provider].label} onChange={event => setLabel(event.target.value)}/>
        </label>
        <label className="fleet-wide">Keys, one per line
          <textarea rows={4} value={keysText} spellCheck={false} placeholder="Paste keys here. Blank lines are ignored." onChange={event => setKeysText(event.target.value)}/>
        </label>
        <div className="fleet-actions">
          <button disabled={busy || !keysText.trim()} onClick={() => void run(() => window.orbit.fleetAddKeys({ provider, text: keysText, baseUrl, label }), result => {
            setKeysText('');
            setNotice(`Added ${result.added} ${result.added === 1 ? 'key' : 'keys'}.${result.duplicates ? ` ${result.duplicates} already in the pool.` : ''}${result.rejected ? ` ${result.rejected} lines were skipped.` : ''}`);
          })}>Add keys</button>
        </div>
      </div>
      {keys.length > 0 && <ul className="fleet-keys" aria-label="Saved keys">
        {keys.map(key => <li key={key.id}>
          <span className="fleet-key-name"><strong>{key.label}</strong><small>{presets[key.provider].label} · {key.mask}</small></span>
          <span className={'fleet-pill ' + key.state}>{keyLabels[key.state]}{key.state === 'cooling' && key.cooldownUntil ? ` · ${formatWait(key.cooldownUntil - now)}` : ''}</span>
          <span className="fleet-key-usage">{key.requests} requests · {compact.format(key.tokens)} tokens{key.rateLimits ? ` · ${key.rateLimits} limits` : ''}</span>
          {key.disabledReason && <span className="fleet-key-note">{key.disabledReason}</span>}
          <span className="fleet-row-actions">
            <button className="secondary" disabled={busy} onClick={() => void run(() => window.orbit.fleetUpdateKey(key.id, { enabled: !key.enabled }))}>{key.enabled ? 'Turn off' : 'Turn on'}</button>
            <button className="secondary" disabled={busy || key.state === 'busy'} title={key.state === 'busy' ? 'Stop the task using this key first' : 'Remove this key'} onClick={() => void run(() => window.orbit.fleetRemoveKey(key.id))}>Remove</button>
          </span>
        </li>)}
      </ul>}
      <label className="fleet-concurrency">Tasks at once
        <input type="range" min={fleetLimits.minConcurrency} max={fleetLimits.maxConcurrency} value={snapshot?.concurrency ?? fleetLimits.defaultConcurrency}
          onChange={event => void run(() => window.orbit.fleetConcurrency(Number(event.target.value)))}/>
        <strong>{snapshot?.concurrency ?? fleetLimits.defaultConcurrency}</strong>
      </label>
    </section>

    <section className="setting-card">
      <div className="section-label"><span className="section-icon"><Icon name="book"/></span><div><h2>New task</h2>
        <p>Describe the result you want. Orbit works toward it one turn at a time, saves a checkpoint after each step, and keeps going until the model reports it done or you stop it.</p></div></div>
      <div className="fleet-form">
        <label>Title <span className="hint">optional</span>
          <input value={title} maxLength={fleetLimits.maxTitleLength} onChange={event => setTitle(event.target.value)}/>
        </label>
        <label>Model
          <input value={model} placeholder="Model name, as your provider lists it" onChange={event => setModel(event.target.value)}/>
        </label>
        <label>Provider
          <select value={taskProvider} onChange={event => setTaskProvider(event.target.value as ProviderKind | 'any')}>
            <option value="any">Any provider with a key</option>
            {providerChoices.map(item => <option key={item} value={item}>{presets[item].label}</option>)}
          </select>
        </label>
        <label>Turn limit
          <input type="number" min={1} max={fleetLimits.maxTurns} value={maxTurns} onChange={event => setMaxTurns(Number(event.target.value))}/>
        </label>
        <label className="fleet-wide">Goal
          <textarea rows={5} value={goal} maxLength={fleetLimits.maxGoalLength} placeholder="For example: review the billing service for retry bugs and save the findings to a markdown report in C:\Projects\billing." onChange={event => setGoal(event.target.value)}/>
        </label>
        <div className="fleet-actions">
          <button disabled={busy || !goal.trim() || !model.trim()} onClick={() => void run(() => window.orbit.fleetCreateTask({ title, goal, model, provider: taskProvider, maxTurns }), () => {
            setGoal(''); setTitle('');
          })}>Start task</button>
        </div>
      </div>
    </section>

    <section className="fleet-tasks" aria-label="Tasks">
      <div className="section-label"><div><h2>Tasks</h2><p>{tasks.length ? 'Newest first. Open a task to see its turns.' : 'Nothing running yet. Start a task above.'}</p></div></div>
      {tasks.map(task => <article key={task.id} className={'fleet-task ' + taskTone(task)}>
        <header>
          <div className="fleet-task-title"><strong>{task.title}</strong>
            <small>{statusLabels[task.status]}{task.health !== 'finished' && healthLabels[task.health] ? ` · ${healthLabels[task.health]}` : ''} · {task.turns.length} of {task.maxTurns} turns · {task.model}</small>
          </div>
          <span className="fleet-row-actions">
            {(task.status === 'queued' || task.status === 'waiting-key' || task.status === 'running') && <button className="secondary" disabled={busy} onClick={() => void run(() => window.orbit.fleetControl(task.id, 'pause'))}>Pause</button>}
            {(task.status === 'paused' || task.status === 'needs-attention' || task.status === 'stopped') && <button className="secondary" disabled={busy} onClick={() => void run(() => window.orbit.fleetControl(task.id, 'resume'))}>Resume</button>}
            {task.status !== 'done' && task.status !== 'stopped' && <button className="secondary" disabled={busy} onClick={() => void run(() => window.orbit.fleetControl(task.id, 'stop'))}>Stop</button>}
            <button className="secondary" disabled={busy} onClick={() => void run(() => window.orbit.fleetControl(task.id, 'remove'))}>Remove</button>
          </span>
        </header>
        {task.healthNote && <p className="fleet-note">{task.healthNote}</p>}
        {task.error && <p className="error">{task.error}</p>}
        {task.checkpoint && <p className="fleet-checkpoint"><strong>Checkpoint</strong> {excerpt(task.checkpoint, 260)}</p>}
        <button className="fleet-toggle" aria-expanded={open === task.id} onClick={() => setOpen(open === task.id ? undefined : task.id)}>
          {open === task.id ? 'Hide turns' : `Show turns (${task.turns.length})`}
        </button>
        {open === task.id && <ol className="fleet-turns">
          {task.turns.length === 0 && <li className="fleet-turn-empty">No turns yet.</li>}
          {task.turns.slice(-12).reverse().map(turn => <li key={turn.index}>
            <span className="fleet-turn-meta">Turn {turn.index} · {turn.keyLabel} · {turn.status === 'done' ? 'Finished' : turn.status === 'stalled' ? 'No response, retried' : 'Failed'}</span>
            {turn.text && <p>{excerpt(turn.text)}</p>}
          </li>)}
        </ol>}
      </article>)}
    </section>
  </div></section>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="fleet-stat"><span>{label}</span><strong>{value}</strong></div>;
}
