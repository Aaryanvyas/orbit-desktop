import { externalKey, permissions, type Permission } from '../preferences';
import { useEffect, useRef, useState } from 'react';
import type { ProviderKind } from '../shared';
import { presets } from '../shared';
import { budgetRemainingMs, fleetLimits, type FleetHealth, type FleetKey, type FleetSnapshot, type FleetTask } from '../fleet-types';
import { Icon } from './visuals';
import { moveFocus } from './keyboard';
import { fleetWatch } from '../continuity-status';
import type { McpStatus } from '../main/mcp/registry';
import { ErrorNote } from './error-note';

const poolProviders = ['openai', 'anthropic', 'google', 'openrouter', 'custom'] as const;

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

/** Tooltips that say what each key state means and what happens next. */
export const keyHints: Partial<Record<FleetKey['state'], string>> = {
  cooling: 'The provider asked Orbit to wait. Orbit uses this key again when the wait ends.',
  disabled: 'Orbit does not use this key. Choose Turn on to use it again.',
};

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

function formatWait(ms: number) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 90) return `${seconds} s`;
  return `${Math.ceil(seconds / 60)} min`;
}

/** Remaining time budget for the task row, such as "1 h 20 min left". Empty when the task has no budget. */
export function formatBudget(task: Pick<FleetTask, 'budgetMs' | 'budgetUsedMs'>): string {
  const left = budgetRemainingMs(task);
  if (left === undefined) return '';
  if (left <= 0) return 'Time budget used';
  const minutes = Math.ceil(left / 60_000);
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min left` : `${hours} h left`;
}

/** A calm message when the time budget field holds a value Fleet cannot use. Empty means no limit. */
export function budgetProblem(value: string): string | undefined {
  const text = value.trim();
  if (!text) return undefined;
  const hours = Number(text);
  if (!Number.isFinite(hours) || hours < fleetLimits.minBudgetHours || hours > fleetLimits.maxBudgetHours) {
    return `Enter a time budget from ${fleetLimits.minBudgetHours} to ${fleetLimits.maxBudgetHours} hours, or leave it empty for no limit.`;
  }
  return undefined;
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

/** What a screen reader hears about a task: its status, or the prompt that waits for an answer. */
export function fleetTaskStatus(task: FleetTask): string {
  if (task.approval) return 'Waiting for your approval';
  if (task.question) return 'Has a question for you';
  return fleetWatch(task.status, task.turns.filter(turn => turn.status === 'stalled').length).label;
}

/** One polite announcement for the tasks whose status changed since the last snapshot. Empty when none changed. */
export function fleetAnnouncement(before: ReadonlyMap<string, string> | undefined, tasks: readonly FleetTask[]): string {
  if (!before) return '';
  return tasks.flatMap(task => {
    const was = before.get(task.id);
    const now = fleetTaskStatus(task);
    return was !== undefined && was !== now ? [`${task.title}: ${now}.`] : [];
  }).join(' ');
}

/** The id of the element that takes focus when a task starts waiting on an answer. */
export function fleetPromptTarget(task: FleetTask): string | undefined {
  if (task.approval) return 'fleet-approval-' + task.id;
  if (task.question) return 'fleet-question-' + task.id;
  return undefined;
}

function promptKey(task: FleetTask) {
  return task.approval ? 'approval:' + task.approval.id : task.question ? 'question:' + task.question : '';
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** Keys, concurrency and tasks for the fleet. Each running task holds one key. */
export function Fleet({ close, policy, change }: { close: () => void; policy?: Record<string, Permission>; change: (key: string, mode: Permission) => void }) {
  const [section, setSection] = useState('tasks');
  const [answers, setAnswers] = useState<Record<string, string>>({});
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
  const [budgetHours, setBudgetHours] = useState('');
  const budgetError = budgetProblem(budgetHours);
  const [open, setOpen] = useState<string>();
  const [now, setNow] = useState(Date.now());
  const [folder, setFolder] = useState('');
  const [autonomy, setAutonomy] = useState<'review' | 'auto'>('review');
  const [autoAccepted, setAutoAccepted] = useState(false);
  const [mcp, setMcp] = useState<McpStatus>();
  const [checking, setChecking] = useState<string>();
  const [loadError, setLoadError] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const seen = useRef<{ status: Map<string, string>; prompts: Map<string, string> }>();

  async function refreshMcp() {
    const result = await window.orbit.mcpStatus();
    if (result.ok) setMcp(result.value);
    else setNotice(result.error);
  }

  function apply<T>(result: Result<T>, done?: (value: T) => void) {
    if (result.ok) { setNotice(''); done?.(result.value); }
    else setNotice(result.error);
  }
  async function refresh() {
    const result = await window.orbit.fleetSnapshot();
    if (result.ok) { setSnapshot(result.value); setLoadError(''); }
    else setLoadError(result.error);
  }
  async function run<T>(work: () => Promise<Result<T>>, done?: (value: T) => void) {
    setBusy(true);
    try { apply(await work(), done); await refresh(); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    void refresh();
    void refreshMcp();
    const poll = setInterval(() => { setNow(Date.now()); void refresh(); }, 1500);
    return () => clearInterval(poll);
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    const before = seen.current;
    seen.current = {
      status: new Map(snapshot.tasks.map(task => [task.id, fleetTaskStatus(task)])),
      prompts: new Map(snapshot.tasks.map(task => [task.id, promptKey(task)])),
    };
    const message = fleetAnnouncement(before?.status, snapshot.tasks);
    if (message) setAnnouncement(message);
    if (!before || section !== 'tasks') return;
    const fresh = snapshot.tasks.find(task => promptKey(task) && before.prompts.get(task.id) !== promptKey(task));
    const target = fresh && fleetPromptTarget(fresh);
    const active = document.activeElement;
    const typing = active instanceof HTMLElement && (active.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName));
    if (target && !typing) document.getElementById(target)?.focus();
  }, [snapshot]);

  const keys = snapshot?.keys ?? [];
  const tasks = snapshot?.tasks ?? [];
  const totals = snapshot?.totals;
  const providerChoices = [...new Set(keys.map(key => key.provider))];

  return <section className="settings scroll fleet"><div className="page-inner">
    <div className="page-heading">
      <div><h1>Task fleet</h1><p>Track progress, review requests and manage connections.</p></div>
      <button className="icon-plain" aria-label="Close fleet" title="Close fleet" onClick={close}><Icon name="close"/></button>
    </div>
    <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
    {notice && <ErrorNote error={notice}/>}
    {loadError && <ErrorNote error={loadError}/>}

    <div className="fleet-summary" role="group" aria-label="Fleet totals">
      <Stat label="Running" value={totals ? `${totals.running} of ${snapshot?.concurrency ?? 0}` : '…'}/>
      <Stat label="Queued" value={String(totals?.queued ?? 0)}/>
      <Stat label="Keys ready" value={totals ? `${totals.ready} of ${totals.keys}` : '…'}/>
      <Stat label="Requests" value={compact.format(totals?.requests ?? 0)}/>
      <Stat label="Tokens" value={compact.format(totals?.tokens ?? 0)}/>
      <Stat label="Rate limits" value={compact.format(totals?.rateLimits ?? 0)}/>
    </div>

    <nav className="fleet-nav" aria-label="Fleet sections" onKeyDown={event => moveFocus(event, 'horizontal')}>
      {Object.entries({ tasks: 'Tasks', keys: 'Keys', mcp: 'MCP servers', create: 'New task' }).map(([id, name]) =>
        <button key={id} data-fleet={id} aria-pressed={section === id} onClick={() => setSection(id)}>{name}</button>)}
    </nav>
    {section === 'keys' && <section className="setting-card">
      <div className="section-label"><span className="section-icon"><Icon name="bolt"/></span><div><h2>Keys</h2>
        <p>Windows encrypts up to {fleetLimits.maxKeys} keys. Orbit switches keys when a provider asks it to wait.</p></div></div>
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
      {!snapshot && !loadError && <p className="fleet-note" role="status">Loading keys...</p>}
      {snapshot && keys.length === 0 && <p className="fleet-note">No keys yet. Paste one or more keys above, then choose Add keys.</p>}
      {keys.length > 0 && <ul className="fleet-keys" aria-label="Saved keys">
        {keys.map(key => <li key={key.id}>
          <span className="fleet-key-name"><strong>{key.label}</strong><small>{presets[key.provider].label} · {key.mask}</small></span>
          <span className={'fleet-pill ' + key.state} title={keyHints[key.state]}>{keyLabels[key.state]}{key.state === 'cooling' && key.cooldownUntil ? ` · ${formatWait(key.cooldownUntil - now)}` : ''}</span>
          <span className="fleet-key-usage">{key.requests} requests · {compact.format(key.tokens)} tokens{key.rateLimits ? ` · ${key.rateLimits} limits` : ''}</span>
          {key.disabledReason && <span className="fleet-key-note">{key.disabledReason}</span>}
          <span className="fleet-row-actions">
            <button className="secondary" aria-label={(key.enabled ? 'Turn off ' : 'Turn on ') + key.label} disabled={busy} onClick={() => void run(() => window.orbit.fleetUpdateKey(key.id, { enabled: !key.enabled }))}>{key.enabled ? 'Turn off' : 'Turn on'}</button>
            <button className="secondary" aria-label={'Remove ' + key.label} disabled={busy || key.state === 'busy'} title={key.state === 'busy' ? 'Stop the task using this key first' : 'Remove this key'} onClick={() => void run(() => window.orbit.fleetRemoveKey(key.id))}>Remove</button>
          </span>
        </li>)}
      </ul>}
      <label className="fleet-concurrency">Tasks at once
        <input type="range" min={fleetLimits.minConcurrency} max={fleetLimits.maxConcurrency} value={snapshot?.concurrency ?? fleetLimits.defaultConcurrency}
          onChange={event => void run(() => window.orbit.fleetConcurrency(Number(event.target.value)))}/>
        <strong>{snapshot?.concurrency ?? fleetLimits.defaultConcurrency}</strong>
      </label>
    </section>}

    {section === 'create' && <section className="setting-card">
      <div className="section-label"><span className="section-icon"><Icon name="plus"/></span><div><h2>New task</h2>
        <p>Choose a model and describe the result you want. Add a folder to work with files.</p></div></div>
      <div className="fleet-form">
        <label>Title (optional)
          <input value={title} maxLength={fleetLimits.maxTitleLength} onChange={event => setTitle(event.target.value)}/>
        </label>
        <label>Model
          <input value={model} aria-required="true" placeholder="Model name, as your provider lists it" onChange={event => setModel(event.target.value)}/>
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
        <label>Time budget in hours (optional)
          <input type="number" min={fleetLimits.minBudgetHours} max={fleetLimits.maxBudgetHours} step={0.1} value={budgetHours}
            placeholder="No limit" aria-invalid={budgetError ? true : undefined} aria-describedby={budgetError ? 'fleet-budget-error' : undefined}
            onChange={event => setBudgetHours(event.target.value)}/>
          {budgetError && <ErrorNote id="fleet-budget-error" error={budgetError}/>}
        </label>
        <div className="fleet-wide fleet-folder">
          <span className="fleet-folder-label">Folder <span className="hint">optional. Without one, the task only writes text.</span></span>
          <span className="fleet-folder-row">
            <span className="fleet-folder-path" title={folder}>{folder || 'No folder chosen'}</span>
            <button className="secondary" disabled={busy} onClick={() => void run(() => window.orbit.fleetPickWorkspace(), value => { if (value) { setFolder(value); setAutoAccepted(false); } })}>Choose folder</button>
            {folder && <button className="secondary" disabled={busy} onClick={() => { setFolder(''); setAutoAccepted(false); }}>Clear</button>}
          </span>
        </div>
        {folder && <fieldset className="fleet-wide fleet-autonomy">
          <legend>When Fleet wants to change files or run a command</legend>
          <label className="fleet-choice"><input type="radio" name="autonomy" checked={autonomy === 'review'} onChange={() => setAutonomy('review')}/>
            <span><strong>Ask me first</strong> <small>Recommended. Each change or command waits for your approval.</small></span></label>
          <label className="fleet-choice"><input type="radio" name="autonomy" checked={autonomy === 'auto'} onChange={() => { setAutonomy('auto'); setAutoAccepted(false); }}/>
            <span><strong>Make changes automatically</strong> <small>Fleet edits files and runs allowed commands in this folder without asking.</small></span></label>
          {autonomy === 'auto' && <div className="fleet-warning" role="alert">
            <p>Automatic mode can overwrite files in the folder and run commands there while you are away. A model can be wrong or follow instructions hidden in the files it reads. Keep backups or use version control, and stop the task if it goes wrong.</p>
            <label className="fleet-choice"><input type="checkbox" checked={autoAccepted} onChange={event => setAutoAccepted(event.target.checked)}/>
              <span>I understand Fleet will change files in this folder without asking.</span></label>
          </div>}
        </fieldset>}
        <label className="fleet-wide">Goal
          <textarea rows={5} aria-required="true" value={goal} maxLength={fleetLimits.maxGoalLength} placeholder="Review the billing service and summarize any retry issues." onChange={event => setGoal(event.target.value)}/>
        </label>
        <div className="fleet-actions">
          <button disabled={busy || Boolean(budgetError) || !goal.trim() || !model.trim() || (folder !== '' && autonomy === 'auto' && !autoAccepted)} onClick={() => void run(() => window.orbit.fleetCreateTask({
            title, goal, model, provider: taskProvider, maxTurns,
            ...(budgetHours.trim() && Number(budgetHours) > 0 ? { budgetHours: Number(budgetHours) } : {}),
            ...(folder ? { workspace: folder, autonomy, confirmedWorkspace: autoAccepted ? folder : undefined } : {}),
          }), () => {
            setGoal(''); setTitle(''); setBudgetHours(''); setAutoAccepted(false); setSection('tasks');
          })}>Start task</button>
        </div>
      </div>
    </section>}

    {section === 'mcp' && <section className="setting-card fleet-mcp">
      <div className="section-label"><span className="section-icon"><Icon name="gear"/></span><div><h2>MCP servers</h2>
        <p>Check starts a local server's program, or opens a new session with an HTTP server. Only check servers you trust. Choose which tools can run in Act.</p></div></div>
      {!mcp && !notice && <p className="fleet-note" role="status">Loading MCP servers...</p>}
      {mcp?.problems.map(problem => <ErrorNote key={problem} error={problem}/>)}
      {mcp && mcp.servers.length === 0 && mcp.problems.length === 0 && <p className="fleet-note">Add a server to mcp.json in the Orbit data folder, then reopen Fleet. A local server needs a command; an HTTP server needs "type": "http" and an https URL, with optional headers.</p>}
      {mcp && mcp.servers.length > 0 && <ul className="fleet-keys">
        {mcp.servers.map(server => <li key={server.name}>
          <span className="fleet-key-name"><strong>{server.name}</strong><small>{server.transport === 'http' ? 'HTTP · ' : 'Local · '}{server.command}</small></span>
          <span className={'fleet-pill ' + (server.error ? 'disabled' : server.tools ? 'ready' : '')}>{server.error ? 'Failed' : server.tools ? `${server.tools.length} tools` : 'Not checked'}</span>
          <span className="fleet-row-actions">
            <button className="secondary" aria-label={(checking === server.name ? 'Checking ' : 'Check ') + server.name} disabled={busy || checking !== undefined} onClick={() => {
              setChecking(server.name);
              void window.orbit.mcpCheck(server.name, server.revision)
                .then(result => { if (!result.ok) setNotice(result.error); })
                .finally(() => { setChecking(undefined); void refreshMcp(); });
            }}>{checking === server.name ? 'Checking' : 'Check'}</button>
          </span>
          {server.error && <ErrorNote error={server.error} name={server.name} className="error fleet-mcp-error"/>}
          {server.tools?.map(tool => {
            const key = externalKey(server.name, tool, server.config);
            return <label className="fleet-key-usage tool-rule" key={key}>{tool}
              <select aria-label={server.name + ' · ' + tool} value={policy?.[key] ?? 'ask'} disabled={busy}
                onChange={event => {
                  const mode = event.target.value as Permission;
                  void run(() => window.orbit.externalPolicy(key, mode), () => change(key, mode));
                }}>
                {permissions.map(p => <option value={p} key={p}>{p === 'ask' ? 'Ask first' : p === 'allow' ? 'Always allow' : 'Deny'}</option>)}
              </select></label>;
          })}
        </li>)}
      </ul>}
    </section>}

    {section === 'tasks' && <section className="fleet-tasks" aria-label="Tasks">
      <div className="section-label"><div><h2>Tasks</h2><p>{tasks.length ? 'Newest first. Open a task to see its turns.' : 'Add a key, then choose New task to start working.'}</p></div></div>
      {!snapshot && !loadError && <p className="fleet-note" role="status">Loading tasks...</p>}
      {tasks.length > 0 && <div className="fleet-task-list" role="list" aria-label="Task list" style={{ display: 'grid', gap: 10 }}>
      {tasks.map(task => { const watch = fleetWatch(task.status, task.turns.filter(turn => turn.status === 'stalled').length); return <article key={task.id} role="listitem"
        className={'fleet-task ' + taskTone(task)} aria-labelledby={`fleet-task-${task.id}-title fleet-task-${task.id}-status`}>
        <header>
          <div className="fleet-task-title"><span role="heading" aria-level={3} id={`fleet-task-${task.id}-title`} tabIndex={-1}><strong>{task.title}</strong></span>
            <span className="visually-hidden" id={`fleet-task-${task.id}-status`}>{fleetTaskStatus(task)}</span>
            <small className={'watch-status ' + watch.tone} data-watch={watch.label}><b>{watch.label}</b><span>{watch.detail}</span></small>
            <small>{task.health !== 'finished' && healthLabels[task.health] ? `${healthLabels[task.health]} · ` : ''}{task.turns.length} of {task.maxTurns} turns{task.budgetMs ? ` · ${formatBudget(task)}` : ''} · {task.model}</small>
          </div>
          <span className="fleet-row-actions">
            {(task.status === 'queued' || task.status === 'waiting-key' || task.status === 'running' && !task.healthNote) && <button className="primary" aria-label={'Pause ' + task.title} disabled={busy} onClick={() => void run(() => window.orbit.fleetControl(task.id, 'pause'))}>Pause</button>}
            {!task.question && !task.approval && (task.status === 'paused' || task.status === 'needs-attention' || task.status === 'stopped') && <button className="primary" aria-label={'Resume ' + task.title} disabled={busy} onClick={() => void run(() => window.orbit.fleetControl(task.id, 'resume'))}>Resume</button>}
            {task.status !== 'done' && task.status !== 'stopped' && <button className="secondary" aria-label={'Stop ' + task.title} disabled={busy} onClick={() => void run(() => window.orbit.fleetControl(task.id, 'stop'))}>Stop</button>}
            <button className="secondary" aria-label={'Remove ' + task.title} disabled={busy} onClick={() => void run(() => window.orbit.fleetControl(task.id, 'remove'))}>Remove</button>
          </span>
        </header>
        {task.workspace && <p className="fleet-folder-note"><code title={task.workspace}>{task.workspace}</code> {task.autonomy === 'auto' ? 'Changes apply automatically.' : 'Changes wait for your approval.'}</p>}
        {task.question && <form className="fleet-approval" onSubmit={event => {
          event.preventDefault();
          void run(() => window.orbit.fleetAnswer(task.id, answers[task.id]), () => setAnswers(old => ({ ...old, [task.id]: '' })));
        }}>
          <label>{task.question}<textarea id={`fleet-question-${task.id}`} maxLength={4000} value={answers[task.id] ?? ''}
            onChange={event => setAnswers({ ...answers, [task.id]: event.target.value })}/></label>
          <button className="primary" disabled={busy || !answers[task.id]?.trim()}>Send answer</button>
        </form>}
        {task.approval && <div className="fleet-approval" role="group" id={`fleet-approval-${task.id}`} tabIndex={-1}
          aria-label={'Approval for ' + task.title}>
          <strong>{task.approval.summary}</strong>
          <pre>{task.approval.detail}</pre>
          <span className="fleet-row-actions">
            <button className="primary" disabled={busy} onClick={() => void run(() => window.orbit.fleetDecide(task.id, task.approval!.id, true))}>Approve</button>
            <button className="secondary" disabled={busy} onClick={() => void run(() => window.orbit.fleetDecide(task.id, task.approval!.id, false))}>Decline</button>
          </span>
        </div>}
        {task.healthNote && <p className="fleet-note">{task.healthNote}</p>}
        {task.error && <ErrorNote error={task.error}/>}
        {task.checkpoint && <p className="fleet-checkpoint"><strong>Checkpoint</strong> {excerpt(task.checkpoint, 260)}</p>}
        <button className="fleet-toggle" aria-controls={open === task.id ? `fleet-task-${task.id}-turns` : undefined} aria-expanded={open === task.id} onClick={() => setOpen(open === task.id ? undefined : task.id)}>
          {open === task.id ? 'Hide turns' : `Show turns (${task.turns.length})`}
        </button>
        {open === task.id && <ol className="fleet-turns" id={`fleet-task-${task.id}-turns`} aria-label={'Turns for ' + task.title}>
          {task.turns.length === 0 && <li className="fleet-turn-empty">No turns yet.</li>}
          {task.turns.slice(-12).reverse().map(turn => <li key={turn.index}>
            <span className="fleet-turn-meta">Turn {turn.index} · {turn.keyLabel} · {turn.status === 'done' ? 'Finished' : turn.status === 'stalled' ? 'No response, retried' : 'Failed'}</span>
            {turn.text && <p>{excerpt(turn.text)}</p>}
          </li>)}
        </ol>}
        {open === task.id && task.turns.length > 0 && <button type="button" className="fleet-toggle" onClick={() => document.getElementById(nextTask(tasks, task))?.focus()}>Skip to next task</button>}
      </article>; })}
      </div>}
      <span id="fleet-tasks-end" className="visually-hidden" tabIndex={-1}>End of tasks</span>
    </section>}
  </div></section>;
}

function nextTask(tasks: readonly FleetTask[], task: FleetTask) {
  const next = tasks[tasks.indexOf(task) + 1];
  return next ? `fleet-task-${next.id}-title` : 'fleet-tasks-end';
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="fleet-stat"><span>{label}</span><strong>{value}</strong></div>;
}
