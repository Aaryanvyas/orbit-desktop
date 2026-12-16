import { TimeBudget } from './time-budget';
import { useEffect, useState } from 'react';
import { webSearchProblem, type Connection, type Thread } from '../shared';
import { efforts, modelKey, permissions, permissionFor, type Options, type ProjectControls, type Effort } from '../preferences';
import { ErrorNote } from './error-note';
import { keepDialogFocus } from './keyboard';

const tools = { list_files: 'List files', read_file: 'Read files', search_files: 'Search files',
  edit_file: 'Edit files', write_file: 'Write files', run_command: 'Run read-only inspections', delegate: 'Ask a sub-agent', use_skill: 'Read a skill', browse_page: 'Open web pages', browser_action: 'Click and type on web pages' };

// The same arc runs from dawn to full light at each effort level. No idle loop.
function EffortOrbit({ level }: { level?: Effort }) {
  return <svg aria-hidden="true" className="effort-orbit" data-level={level ?? 'auto'} width="88" height="34" viewBox="0 0 88 34">
    <path d="M2 27 Q44 -9 86 27" fill="none" stroke="currentColor" opacity=".38"/>
    <path className="sky-band" d="M8 30 Q44 1 80 30" fill="none" stroke="currentColor"/>
    <path className="sky-light" d="M16 32 Q44 11 72 32" fill="none" stroke="currentColor" opacity=".25"/>
    <g className="sky-sun">
      <circle r="10" fill="currentColor" opacity=".12"/>
      <circle r="5.5" fill="currentColor" stroke="var(--surface)" strokeWidth="2"/>
    </g>
    <g fill="currentColor" className="sky-light">
      <path d="M20 2 Q21 6 24 6 Q21 7 20 10 Q19 7 16 6 Q19 6 20 2"/>
      <circle cx="35" cy="3" r="1"/><circle cx="68" cy="8" r="1.25"/><circle cx="9" cy="14" r=".8"/>
    </g>
  </svg>;
}

export function TaskControls({ thread, connection, close, save, reads }: {
  thread: Thread; connection?: Connection; close: () => void; save: (thread: Thread) => void; reads: boolean;
}) {
  const [value, set] = useState<Options>(thread.options ?? {});
  const [info, setInfo] = useState<ProjectControls>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [accessError, setAccessError] = useState('');
  const task = thread.mode !== 'chat';
  const model = thread.mode === 'plan' && value.plan?.trim() || thread.model || connection?.model || '';
  const key = modelKey(connection?.id ?? '', model);
  const searchProblem = connection ? webSearchProblem(connection.kind, model) : 'Connect a model first.';
  useEffect(() => {
    if (!task) return;
    let current = true;
    setLoading(true); setAccessError('');
    void window.orbit.controls(thread.id).then(result => {
      if (!current) return;
      setLoading(false);
      if (!result.ok) { setAccessError(result.error); return; }
      setInfo(result.value);
      set(options => options.trusted && options.trusted !== result.value.digest ? { ...options, trusted: undefined } : options);
    }).catch(() => {
      if (current) { setLoading(false); setAccessError('Orbit could not read these project settings. Try again.'); }
    });
    return () => { current = false; };
  }, [thread.id, task, attempt]);
  const disabled = value.disabled ?? [];
  return <div className="overlay" onKeyDown={keepDialogFocus}><form className="modal task-controls scroll" aria-modal="true" role="dialog"
    aria-busy={saving}
    aria-label={task ? "Task controls" : "Chat controls"} onSubmit={event => {
      event.preventDefault();
      if (saving) return;
      setSaving(true); setError('');
      void window.orbit.preferences(thread.id, value).then(result => {
        if (result.ok) { save(result.value); close(); } else setError(result.error);
      }).catch(() => setError('Orbit could not save these settings. Try again.')).finally(() => setSaving(false));
    }}>
    <header><h2>{task ? 'Task controls' : 'Chat controls'}</h2><button type="button" autoFocus className="secondary" onClick={close}>Cancel</button></header>
    {model && connection && connection.kind !== 'anthropic' && <label>Reasoning effort<EffortOrbit level={value.effort?.[key]}/><select value={value.effort?.[key] ?? ''}
      onChange={event => {
        const effort = { ...value.effort };
        if (!event.target.value) delete effort[key]; else effort[key] = event.target.value as Effort;
        set({ ...value, effort });
      }}><option value="">Model default</option>{efforts.map(level => <option value={level} key={level}>{level[0].toUpperCase() + level.slice(1)}</option>)}</select></label>}
    {model && <small>Current model · {model}</small>}
    <TimeBudget minutes={value.budgetMinutes} change={budgetMinutes => set({ ...value, budgetMinutes })}/>
    <small>Each run includes retries.{task ? ' The clock pauses for approvals.' : ''} Resume starts a fresh budget.</small>
    <label>Search the web<input type="checkbox" checked={Boolean(value.webSearch)} disabled={Boolean(searchProblem) && !value.webSearch}
      aria-describedby="web-search-note" onChange={event => set({ ...value, webSearch: event.target.checked || undefined })}/></label>
    <small id="web-search-note">{searchProblem ? searchProblem : 'The provider runs the search and may charge for it. Only your question is shared. No chat history, files or actions.'}</small>
    <label>Reply style<select value={value.output ?? ''} onChange={event => set({ ...value, output: event.target.value as Options['output'] })}>
      <option value="">Default</option><option value="concise">Concise</option><option value="detailed">Detailed</option></select></label>
    <details className="task-model-options">
      <summary>Model overrides{(task && value.plan?.trim() || value.fallback?.trim()) && <span className="muted">Set</span>}</summary>
      <div className="task-options-fields">
        {task && <label>Planning model<input value={value.plan ?? ''} maxLength={200} placeholder="Use the current model"
          onChange={event => set({ ...value, plan: event.target.value })}/></label>}
        <label>Rate limit fallback<input value={value.fallback ?? ''} maxLength={200} placeholder="Optional model ID"
          onChange={event => set({ ...value, fallback: event.target.value })}/></label>
        <small>Models use the current provider. Orbit tries the fallback once if the provider is busy.</small>
      </div>
    </details>
    {task && <>
      <h3>Tool permissions</h3>
      <small>Allow skips routine reviews. Commands, page input and sensitive file changes always need approval.</small>
      {Object.entries(tools).map(([name, label]) => <label key={name}>{label}
        <select value={permissionFor(value, name, reads)} onChange={event => set({ ...value,
          policy: { ...value.policy, [name]: event.target.value as typeof permissions[number] } })}>
          {permissions.filter(mode => (name !== 'use_skill' || mode !== 'ask')
            && (mode !== 'allow' || (name !== 'browser_action' && name !== 'run_command'))).map(mode => <option value={mode} key={mode}>{mode[0].toUpperCase() + mode.slice(1)}</option>)}
        </select></label>)}
      <h3>Instructions</h3>
      {!info && (accessError ? <div className="task-options-retry"><ErrorNote error={accessError}/>
        <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button>
      </div> : <small role="status">{loading ? 'Loading project settings…' : 'Checking project settings…'}</small>)}
      {info && !info.rules.length && <small>Add ORBIT.md to the project to share instructions.</small>}
      {info?.rules.map(rule => <label key={rule.id}>{rule.name} {rule.paths.join(', ')}
        <input type="checkbox" checked={!disabled.includes(rule.id)} onChange={event => set({ ...value,
          disabled: event.target.checked ? disabled.filter(id => id !== rule.id) : [...disabled, rule.id] })}/></label>)}
      <h3>Sub-agents</h3>
      {info && <small>{info.agents.join(' · ') || 'Add a Markdown file to .orbit/agents to delegate a read-only question.'}</small>}
      <h3>Project hooks</h3>
      {info && !info.hooks.length && <small>Add commands to .orbit/hooks.json to check tools or continue a task.</small>}
      {info?.hooks.map((hook, index) => <div key={index}>{hook.event} · {hook.timeout / 1000} s<pre>{hook.command}</pre></div>)}
      {!!info?.hooks.length && <small id="hook-trust-note">Trusted commands run locally with your account and can change files. Review the scripts they call.</small>}
      {info && (!!info.hooks.length || value.trusted) && <label>Trust these hooks for this task
        <input type="checkbox" checked={!!value.trusted && value.trusted === info.digest}
          aria-describedby={info.hooks.length ? 'hook-trust-note' : undefined}
          onChange={event => set({ ...value, trusted: event.target.checked ? info.digest : undefined })}/></label>}
    </>}
    <footer>
      {error && <ErrorNote error={error}/>}
      <button type="submit" className="primary" disabled={saving}>{saving ? 'Saving changes…' : 'Save changes'}</button>
    </footer>
  </form></div>;
}
