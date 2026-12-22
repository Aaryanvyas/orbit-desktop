import * as en from './locales/en';
import { dateLocale, message as uiText } from './locale';
import { useEffect, useId, useState } from 'react';
import { planLimits } from '../fleet-plan';
import { leadActive, leadEstimate, leadLimits, leadPaid, leadPresets, type LeadApplyReview, type LeadCheckStep, type LeadDecision, type LeadDecisionKind, type LeadModel, type LeadPhase,
  type LeadPicks, type LeadPreset, type LeadRole, type LeadRunView, type LeadStatus, type LeadTaskState } from '../fleet-lead';
import { fleetLimits, type FleetKey } from '../fleet-types';
import { efforts, type Effort } from '../preferences';
import { isLocalProvider, keyedConnections, presets, type ProviderKind, type Reply } from '../shared';
import { ChangePreview } from './diff';
import { keepDialogFocus } from './keyboard';
import { Icon } from './visuals';

const phases = {
  planning: en.fleet_lead_planning, 'plan-review': en.fleet_lead_plan_review, running: en.fleet_lead_running, interrupted: en.fleet_lead_interrupted,
  ready: en.fleet_lead_ready, failed: en.fleet_lead_failed, stopped: en.fleet_lead_stopped, applied: en.fleet_lead_applied,
} as const satisfies Record<LeadPhase, string>;

const taskStates = {
  waiting: en.fleet_lead_task_waiting, asking: en.fleet_lead_task_asking, capped: en.fleet_lead_task_capped, running: en.fleet_lead_task_running, reviewing: en.fleet_lead_task_reviewing, done: en.fleet_lead_task_done,
  unchanged: en.fleet_lead_task_unchanged, failed: en.fleet_lead_task_failed, skipped: en.fleet_lead_task_skipped,
} as const satisfies Record<LeadTaskState, string>;

const actors = {
  owner: en.fleet_lead_by_owner, phone: en.fleet_lead_by_phone, lead: en.fleet_lead_by_lead, orbit: en.fleet_lead_by_orbit,
} as const satisfies Record<LeadDecision['by'], string>;

const decisions = {
  'goal-set': en.fleet_lead_log_goal_set, 'plan-drafted': en.fleet_lead_log_plan_drafted, 'plan-changes': en.fleet_lead_log_plan_changes,
  'plan-approved': en.fleet_lead_log_plan_approved, 'plan-declined': en.fleet_lead_log_plan_declined, 'worker-started': en.fleet_lead_log_worker_started,
  'worker-failed': en.fleet_lead_log_worker_failed, 'worker-retry': en.fleet_lead_log_worker_retry, 'result-accepted': en.fleet_lead_log_result_accepted,
  'result-rejected': en.fleet_lead_log_result_rejected, 'result-unreviewed': en.fleet_lead_log_result_unreviewed, conflict: en.fleet_lead_log_conflict,
  'edit-approved': en.fleet_lead_log_edit_approved, 'question-answered': en.fleet_lead_log_question_answered, 'task-skipped': en.fleet_lead_log_task_skipped,
  interrupted: en.fleet_lead_log_interrupted, continued: en.fleet_lead_log_continued, stopped: en.fleet_lead_log_stopped,
  'budget-stop': en.fleet_lead_log_budget_stop, 'candidate-ready': en.fleet_lead_log_candidate_ready, 'run-failed': en.fleet_lead_log_run_failed,
  applied: en.fleet_lead_log_applied, 'autonomy-off': en.fleet_lead_log_autonomy_off, 'model-changed': en.fleet_lead_log_model_changed,
  'model-raised': en.fleet_lead_log_model_raised, 'model-asked': en.fleet_lead_log_model_asked, 'raise-declined': en.fleet_lead_log_raise_declined,
  'cap-asked': en.fleet_lead_log_cap_asked, 'cap-raised': en.fleet_lead_log_cap_raised, 'task-stopped': en.fleet_lead_log_task_stopped,
  'checks-started': en.fleet_lead_log_checks_started, 'checks-passed': en.fleet_lead_log_checks_passed, 'checks-failed': en.fleet_lead_log_checks_failed, 'checks-off': en.fleet_lead_log_checks_off,
} as const satisfies Record<LeadDecisionKind, string>;

const checkStates = {
  waiting: en.fleet_lead_check_waiting, running: en.fleet_lead_check_running, passed: en.fleet_lead_check_passed, failed: en.fleet_lead_check_failed,
  'timed-out': en.fleet_lead_check_timed_out, stopped: en.fleet_lead_check_stopped,
} as const satisfies Record<LeadCheckStep['state'], string>;
const checkResults = {
  running: en.fleet_lead_checks_running, passed: en.fleet_lead_checks_passed, failed: en.fleet_lead_checks_failed, stopped: en.fleet_lead_checks_stopped,
} as const;

const testResults = { needed: en.fleet_lead_tested_needed, passed: en.fleet_lead_tested_passed, off: en.fleet_lead_tested_off } as const satisfies Record<LeadApplyReview['tested'], string>;

const roles = { scout: en.fleet_lead_role_scout, build: en.fleet_lead_role_build, test: en.fleet_lead_role_test } as const satisfies Record<LeadRole, string>;
const presetNames = { cheapest: en.fleet_lead_preset_cheapest, balanced: en.fleet_lead_preset_balanced, best: en.fleet_lead_preset_best } as const satisfies Record<LeadPreset, string>;
const effortNames = { low: en.reasoning_low, medium: en.reasoning_medium, high: en.reasoning_high } as const satisfies Record<Effort, string>;

const usd = (micros: number) => (micros / 1_000_000).toFixed(2);
// Text from a model is never rendered as Markdown, a link or a control.
const plain = (text: string) => text.replace(/[\p{Bidi_Control}\p{Cc}]/gu, ' ');

/** Shown wherever Fleet is, so nobody mistakes an unattended run for a reviewed one. */
export function AutonomyBadge({ status }: { status?: LeadStatus }) {
  if (!status?.full && !status?.run?.full) return null;
  return <strong className="fleet-autonomy-badge" role="status">{uiText(en.fleet_autonomy_badge)}</strong>;
}

function DecisionLog({ log }: { log: LeadDecision[] }) {
  return <details className="fleet-options fleet-lead-log" open>
    <summary>{uiText(en.fleet_lead_log)}<span>{log.length}</span></summary>
    <ol aria-label={uiText(en.fleet_lead_log)}>
      {[...log].reverse().map(entry => <li key={entry.seq}>
        <time dateTime={new Date(entry.at).toISOString()}>{new Date(entry.at).toLocaleTimeString(dateLocale())}</time>
        <span><strong>{uiText(actors[entry.by])}</strong> {uiText(decisions[entry.kind])}{entry.task ? ' · ' + uiText(en.task_724742, entry.task) : ''}
          {entry.detail && <small><bdi>{plain(entry.detail)}</bdi></small>}</span>
      </li>)}
    </ol>
  </details>;
}

const modelName = ({ model, effort }: LeadModel) => plain(model) + (effort ? ' (' + uiText(effortNames[effort]) + ')' : '');

/** Which model does a task, and what it may cost. The choice stays open until the work is finished. */
function TaskModel({ run, task, act, busy }: { run: LeadRunView; task: LeadRunView['tasks'][number]; act: Act; busy: boolean }) {
  const use = run.models[task.model];
  const cost = leadEstimate(use, run.turns);
  const open = task.state === 'waiting' || task.state === 'running' || task.state === 'capped';
  const more = task.capped?.raise;
  const active = run.phase === 'plan-review' || run.phase === 'running' || run.phase === 'interrupted';
  const assign = (model: number | null) => void act(() => window.orbit.fleetLeadAssign(run.revision, task.number, model));
  return <>
    <span className="fleet-lead-model">{uiText(roles[task.role])} · {active && open && run.models.length > 1
      ? <select aria-label={uiText(en.fleet_lead_task_model, task.number)} disabled={busy} value={task.switching ?? task.model} onChange={event => assign(Number(event.target.value))}>
        {run.models.map((item, index) => <option key={index} value={index}>{presets[item.provider].label + ' · ' + modelName(item)}</option>)}
      </select> : <bdi>{modelName(use)}</bdi>} · {!cost ? uiText(en.fleet_lead_cost_unknown) : !cost[1] ? uiText(en.fleet_lead_cost_free) : uiText(en.fleet_lead_cost_range, usd(cost[0]), usd(cost[1]))}</span>
    {task.why && <span className="fleet-note"><bdi>{plain(task.why)}</bdi></span>}
    {task.switching !== undefined && <span className="fleet-note"><span role="status">{uiText(en.fleet_lead_switching, modelName(run.models[task.switching]))}</span></span>}
    {active && task.capped && <div className="fleet-warning">
      <p>{task.capped.capMicros ? uiText(en.fleet_lead_capped, usd(task.capped.spentMicros), usd(task.capped.capMicros), usd(run.spentMicros), usd(run.capMicros))
        : uiText(en.fleet_lead_capped_start, usd(run.spentMicros), usd(run.capMicros))}{run.models.length > 1 && ' ' + uiText(en.fleet_lead_capped_model)}</p>
      {!more && <p>{uiText(en.fleet_lead_capped_most)}</p>}
      <div className="fleet-row-actions">
        <button className="secondary" disabled={busy} onClick={() => assign(null)}>{uiText(en.fleet_lead_raise_leave)}</button>
        {more && <button className="primary" disabled={busy} onClick={() => void act(() => window.orbit.fleetLeadRaise(task.number, more))}>{more.runCapMicros
          ? uiText(en.fleet_lead_capped_add_run, usd(more.addMicros), usd(more.runCapMicros)) : uiText(en.fleet_lead_capped_add, usd(more.addMicros))}</button>}
      </div>
    </div>}
    {active && task.raise !== undefined && <div className="fleet-warning">
      <p>{uiText(en.fleet_lead_raise, modelName(run.models[task.raise]))}</p>
      <div className="fleet-row-actions">
        <button className="secondary" disabled={busy} onClick={() => assign(null)}>{uiText(en.fleet_lead_raise_leave)}</button>
        <button className="primary" disabled={busy} onClick={() => assign(task.raise!)}>{uiText(en.fleet_lead_raise_use, modelName(run.models[task.raise]))}</button>
      </div>
    </div>}
  </>;
}

function PlanCost({ run }: { run: LeadRunView }) {
  if (!leadPaid(run)) return null;
  const costs = run.tasks.map(task => leadEstimate(run.models[task.model], run.turns));
  const total = (index: 0 | 1) => usd(costs.reduce((sum, cost) => sum + (cost?.[index] ?? 0), 0));
  return <p className="fleet-note">{costs.every(Boolean) ? uiText(en.fleet_lead_cost_total, total(0), total(1), usd(run.capMicros)) : uiText(en.fleet_lead_cost_partial, usd(run.capMicros))}</p>;
}

function Tasks({ run, act, busy }: { run: LeadRunView; act: Act; busy: boolean }) {
  const planned = run.phase === 'plan-review';
  return <ol className="fleet-lead-tasks" aria-label={uiText(en.tasks)}>
    {run.tasks.map(task => <li className="fleet-task" key={task.number}>
      <div className="fleet-task-title">
        <strong>{task.number}. <bdi>{plain(task.name)}</bdi></strong>
        <span><code>{task.scope}</code>{task.after.length > 0 && ' · ' + uiText(en.fleet_lead_after, task.after.join(', '))}</span>
        <TaskModel run={run} task={task} act={act} busy={busy}/>
        {!planned && <span>{uiText(taskStates[task.state])}{task.attempt > 1 ? ' · ' + uiText(en.fleet_lead_attempt, task.attempt) : ''}</span>}
        {task.note && <span className="fleet-note"><bdi>{plain(task.note)}</bdi></span>}
      </div>
    </li>)}
  </ol>;
}

type Act = (work: () => Promise<Reply<unknown>>) => Promise<boolean>;

function PlanDecision({ run, act, busy }: { run: LeadRunView; act: Act; busy: boolean }) {
  const [note, setNote] = useState('');
  const revision = run.revision;
  if (!revision) return null;
  // Any listed model can still be given a task or a check later, so every provider on the list counts.
  const readers = [...new Set([run.provider, ...run.models.map(item => item.provider)])];
  return <>
    <PlanCost run={run}/>
    {readers.map(kind => <p className="fleet-note" key={kind}>{uiText(isLocalProvider(kind) ? en.fleet_lead_shared_local : en.fleet_lead_shared, presets[kind].label)}</p>)}
    <p className="fleet-note">{uiText(en.fleet_lead_edits)}</p>
    <div className="fleet-form"><label className="fleet-wide">{uiText(en.fleet_lead_changes_label)}
      <textarea rows={2} maxLength={500} value={note} placeholder={run.models.length > 1 ? uiText(en.fleet_lead_changes_hint) : undefined} onChange={event => setNote(event.target.value)}/></label></div>
    <div className="fleet-row-actions">
      <button className="secondary" disabled={busy} onClick={() => void act(() => window.orbit.fleetLeadAct('decline', revision))}>{uiText(en.fleet_lead_decline)}</button>
      <button className="secondary" disabled={busy || !note.trim()} onClick={() => void act(() => window.orbit.fleetLeadAct('decline', revision, note))}>{uiText(en.fleet_lead_change_plan)}</button>
      <button className="primary" disabled={busy} onClick={() => void act(() => window.orbit.fleetLeadAct('approve', revision))}>{uiText(en.fleet_lead_approve)}</button>
    </div>
  </>;
}

/** The owner's build and test commands, run on what applying would produce. Nothing runs until the owner presses the button. */
function Checks({ run, act, busy, started }: { run: LeadRunView; act: Act; busy: boolean; started: () => void }) {
  const { check, checks = { commands: [], saved: false } } = run;
  const [text, setText] = useState(checks.commands.join('\n'));
  const id = useId();
  const running = check?.state === 'running';
  const commands = text.split('\n').map(line => line.trim()).filter(Boolean);
  const start = (list: string[]) => { started(); void act(() => window.orbit.fleetLeadCheck(list)); };
  return <section className="fleet-lead-checks" aria-labelledby={id}>
    <h3 id={id}>{uiText(en.fleet_lead_checks)}</h3>
    <p className="fleet-note">{uiText(en.fleet_lead_checks_help)}</p>
    {!running && <div className="fleet-form"><label className="fleet-wide">{uiText(en.fleet_lead_checks_label)}
      <textarea rows={Math.min(6, Math.max(2, text.split('\n').length))} value={text} spellCheck={false} onChange={event => setText(event.target.value)}/></label></div>}
    {check && <>
      <p role="status" className={check.state === 'failed' ? 'error' : undefined}>{uiText(checkResults[check.state])}</p>
      {check.problem && <p className="error"><bdi>{plain(check.problem)}</bdi></p>}
      <p className="fleet-note">{uiText(en.fleet_lead_checks_from, check.branch)} <code>{check.commit.slice(0, 12)}</code></p>
      <ol>{check.steps.map((step, index) => <li key={index} data-state={step.state}>
        <code>{plain(step.command)}</code>
        <span>{uiText(checkStates[step.state])}{step.ms !== undefined && ' · ' + uiText(en.fleet_lead_check_seconds, (step.ms / 1000).toFixed(1))}
          {step.exitCode ? ' · ' + uiText(en.fleet_lead_check_exit, step.exitCode) : ''}</span>
        {step.output && <details open={step.state === 'failed' || step.state === 'timed-out' || undefined}><summary>{uiText(en.fleet_lead_checks_output)}</summary><pre dir="ltr" tabIndex={0} aria-label={uiText(en.fleet_lead_checks_output) + ': ' + plain(step.command)}>{step.output}</pre></details>}
      </li>)}</ol>
    </>}
    <div className="fleet-row-actions">
      {running ? <button className="secondary" onClick={() => void act(() => window.orbit.fleetLeadCheckStop())}>{uiText(en.fleet_lead_checks_stop)}</button> : <>
        {checks.saved && <button className="secondary" disabled={busy} onClick={() => start([])}>{uiText(en.fleet_lead_checks_off)}</button>}
        <button className="secondary" disabled={busy || !commands.length || commands.length > leadLimits.checks} onClick={() => start(commands)}>{uiText(check ? en.fleet_lead_checks_again : en.fleet_lead_checks_run)}</button>
      </>}
    </div>
  </section>;
}

/** The last review before the owner's branch changes. Opening it changes nothing. */
function Apply({ run, act, busy }: { run: LeadRunView; act: Act; busy: boolean }) {
  const [review, setReview] = useState<LeadApplyReview>();
  const [cancelled, setCancelled] = useState(false);
  useEffect(() => {
    if (!review) return;
    const timer = setTimeout(() => setReview(undefined), Math.max(0, review.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [review]);
  async function open() {
    setCancelled(false);
    setReview(undefined);
    await act(async () => {
      const reply = await window.orbit.fleetLeadReview();
      if (reply.ok && reply.value !== 'applied') setReview(reply.value);
      return reply;
    });
  }
  async function apply(id: string) {
    await act(async () => {
      const reply = await window.orbit.fleetLeadApply(id);
      // A review works once, whatever the answer was.
      setReview(undefined);
      setCancelled(reply.ok && !reply.value);
      return reply;
    });
  }
  const hidden = review?.files.filter(file => !file.change) ?? [];
  return <section className="fleet-lead-apply" aria-label={uiText(en.fleet_lead_review_title)}>
    <p>{uiText(en.fleet_lead_branch)} <code>{run.branch}</code></p>
    <p className="fleet-note">{uiText(en.fleet_lead_untouched)}</p>
    <Checks run={run} act={act} busy={busy} started={() => setReview(undefined)}/>
    {cancelled && <p className="fleet-note" role="status">{uiText(en.fleet_lead_not_applied)}</p>}
    {!review ? <div className="fleet-row-actions">
      <button className="primary" disabled={busy || run.check?.state === 'running'} onClick={() => void open()}>{uiText(en.fleet_lead_review)}</button>
    </div> : <>
      <p>{uiText(en.fleet_lead_review_into, review.files.length, review.branch)} <code>{review.from.slice(0, 12)}</code> → <code>{review.to.slice(0, 12)}</code></p>
      {review.moved && <p className="fleet-note">{uiText(en.fleet_lead_moved)}</p>}
      <ChangePreview changes={review.files.flatMap(file => file.change ?? [])}/>
      {hidden.length > 0 && <div className="fleet-warning"><p>{uiText(en.fleet_lead_no_preview)}</p><ul>{hidden.map(file => <li key={file.path}><code>{file.path}</code></li>)}</ul></div>}
      <p className={review.tested === 'needed' ? 'fleet-warning' : 'fleet-note'}>{uiText(testResults[review.tested])}</p>
      <div className="fleet-row-actions">
        <button className="secondary" disabled={busy} onClick={() => setReview(undefined)}>{uiText(en.cancel)}</button>
        <button className="primary" disabled={busy || review.tested === 'needed'} onClick={() => void apply(review.id)}>{uiText(en.fleet_lead_apply)}</button>
      </div>
    </>}
  </section>;
}

function EffortSelect({ label, value, onChange }: { label: string; value?: Effort; onChange: (value?: Effort) => void }) {
  return <select aria-label={label} value={value ?? ''} onChange={event => onChange((event.target.value || undefined) as Effort | undefined)}>
    <option value="">{uiText(en.fleet_lead_effort_default)}</option>
    {efforts.map(item => <option key={item} value={item}>{uiText(effortNames[item])}</option>)}
  </select>;
}

function StartForm({ keys, act, busy, full, picks }: { keys: FleetKey[]; act: Act; busy: boolean; full: boolean; picks?: Record<string, LeadPicks> }) {
  const [goal, setGoal] = useState('');
  const [folder, setFolder] = useState('');
  const [chosen, setChosen] = useState<ProviderKind>();
  const [model, setModel] = useState('');
  const [cap, setCap] = useState('');
  const [workerCap, setWorkerCap] = useState('');
  const [effort, setEffort] = useState<Effort>();
  const [models, setModels] = useState<LeadModel[]>([]);
  const [preset, setPreset] = useState<LeadPreset>('balanced');
  const [ceiling, setCeiling] = useState('');
  const hosted = keyedConnections.filter(kind => kind !== 'custom' && keys.some(key => key.provider === kind && key.state !== 'disabled'));
  const provider = chosen ?? hosted[0] ?? 'lmstudio';
  const kinds: ProviderKind[] = [...hosted, 'lmstudio', 'ollama'];
  // Every model on this PC: nothing in the run can cost money.
  const local = isLocalProvider(provider) && models.every(item => isLocalProvider(item.provider));
  const change = (index: number, patch: Partial<LeadModel>) => setModels(models.map((item, place) => place === index ? { ...item, ...patch } : item));
  /** Offer what this project used last time. A provider that no longer has a key is left out. */
  function recall(path: string) {
    const saved = picks?.[path];
    setFolder(path);
    if (!saved || !kinds.includes(saved.provider)) return;
    setChosen(saved.provider);
    setModel(saved.model);
    setEffort(saved.effort);
    setModels(saved.models.filter(item => kinds.includes(item.provider)));
    setPreset(saved.preset);
    setCeiling(saved.maxOutputUsd ? String(saved.maxOutputUsd) : '');
  }
  // A model on this PC costs nothing, so its cap only has to be valid.
  const capUsd = local ? 1 : Number(cap);
  const capWrong = !local && Boolean(cap.trim()) && !(capUsd >= fleetLimits.minSpendCapUsd && capUsd <= fleetLimits.maxSpendCapUsd);
  const workerCapWrong = !local && Boolean(workerCap.trim()) && !(Number(workerCap) >= fleetLimits.minSpendCapUsd && Number(workerCap) <= capUsd);
  const ceilingWrong = Boolean(ceiling.trim()) && !(Number(ceiling) > 0);
  const ready = goal.trim() && folder && model.trim() && models.every(item => item.model.trim()) && !ceilingWrong && (local || cap.trim()) && !capWrong && !workerCapWrong;
  return <>
    <div className="fleet-form">
      <label className="fleet-wide">{uiText(en.goal)}<input maxLength={planLimits.goal} value={goal} placeholder={uiText(en.export_selected_receipts_as_a_csv)} onChange={event => setGoal(event.target.value)}/></label>
      <div className="fleet-folder-row fleet-wide">
        <button className="secondary" disabled={busy} onClick={() => void act(async () => {
          const reply = await window.orbit.fleetPickWorkspace('lead');
          if (reply.ok && reply.value) recall(reply.value);
          return reply;
        })}>{uiText(folder ? en.change_folder : en.choose_folder)}</button>
        <span className="fleet-folder-path">{folder || uiText(en.local_git_project)}</span>
      </div>
      <label>{uiText(en.provider)}<select value={provider} onChange={event => setChosen(event.target.value as ProviderKind)}>
        {kinds.map(kind => <option key={kind} value={kind}>{presets[kind].label}</option>)}
      </select></label>
      <label>{uiText(en.model)}<input maxLength={256} value={model} spellCheck={false} placeholder={uiText(en.model_name_as_your_provider_lists_it)} onChange={event => setModel(event.target.value)}/></label>
      <label>{uiText(en.reasoning_effort)}<EffortSelect label={uiText(en.reasoning_effort)} value={effort} onChange={setEffort}/></label>
      {!local && <label>{uiText(en.fleet_lead_cap)}<input type="number" min={fleetLimits.minSpendCapUsd} max={fleetLimits.maxSpendCapUsd} step="0.01" value={cap}
        aria-invalid={capWrong} onChange={event => setCap(event.target.value)}/></label>}
      {!local && <label>{uiText(en.fleet_lead_worker_cap)}<input type="number" min={fleetLimits.minSpendCapUsd} step="0.01" value={workerCap}
        aria-invalid={workerCapWrong} onChange={event => setWorkerCap(event.target.value)}/></label>}
    </div>
    {capWrong && <p className="error" role="alert">{uiText(en.fleet_spend_cap_problem, fleetLimits.minSpendCapUsd, fleetLimits.maxSpendCapUsd)}</p>}
    {workerCapWrong && <p className="error" role="alert">{uiText(en.fleet_lead_worker_cap_problem, fleetLimits.minSpendCapUsd)}</p>}
    <details className="fleet-options fleet-lead-workers" open={models.length > 0 || undefined}>
      <summary>{uiText(en.fleet_lead_workers)}<span>{models.length || ''}</span></summary>
      <p className="fleet-note">{uiText(en.fleet_lead_workers_help)}</p>
      <ul>{models.map((item, index) => <li key={index}>
        <select aria-label={uiText(en.fleet_lead_worker_provider, index + 1)} value={item.provider} onChange={event => change(index, { provider: event.target.value as ProviderKind })}>
          {kinds.map(kind => <option key={kind} value={kind}>{presets[kind].label}</option>)}
        </select>
        <input aria-label={uiText(en.fleet_lead_worker_name, index + 1)} maxLength={256} value={item.model} spellCheck={false} placeholder={uiText(en.model_name_as_your_provider_lists_it)} onChange={event => change(index, { model: event.target.value })}/>
        <EffortSelect label={uiText(en.fleet_lead_worker_effort, index + 1)} value={item.effort} onChange={value => change(index, { effort: value })}/>
        <button type="button" className="secondary" aria-label={uiText(en.fleet_lead_worker_remove, index + 1)} onClick={() => setModels(models.filter((_, place) => place !== index))}>{uiText(en.remove)}</button>
      </li>)}</ul>
      <div className="fleet-row-actions"><button type="button" className="secondary" disabled={models.length >= leadLimits.models}
        onClick={() => setModels([...models, { provider, model: models.length ? '' : model }])}>{uiText(en.fleet_lead_worker_add)}</button></div>
      {models.length > 0 && <div className="fleet-form">
        <label>{uiText(en.fleet_lead_preset)}<select value={preset} onChange={event => setPreset(event.target.value as LeadPreset)}>
          {leadPresets.map(item => <option key={item} value={item}>{uiText(presetNames[item])}</option>)}
        </select></label>
        <label>{uiText(en.fleet_lead_ceiling)}<input type="number" min="0" step="0.01" value={ceiling} aria-invalid={ceilingWrong} onChange={event => setCeiling(event.target.value)}/></label>
      </div>}
    </details>
    {[...new Set([provider, ...models.map(item => item.provider)])].map(kind =>
      <p className="fleet-note" key={kind}>{uiText(isLocalProvider(kind) ? en.fleet_lead_start_local : en.fleet_lead_start_help, presets[kind].label)}</p>)}
    {full && <p className="fleet-warning">{uiText(en.fleet_lead_start_full)}</p>}
    <div className="fleet-row-actions">
      <button className="primary" disabled={busy || !ready} onClick={() => void act(() => window.orbit.fleetLeadStart({ goal, folder, provider, model, capUsd, ...(!local && workerCap.trim() ? { workerCapUsd: Number(workerCap) } : {}), ...(effort ? { effort } : {}),
        ...(models.length ? { models, preset, ...(ceiling.trim() ? { maxOutputUsd: Number(ceiling) } : {}) } : {}) }))}>{uiText(en.fleet_lead_start)}</button>
    </div>
  </>;
}

/** One goal from plan to candidate branch, with every decision on view. */
export function LeadPanel({ status, keys, stale, refresh }: { status?: LeadStatus; keys: FleetKey[]; stale: boolean; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const title = useId();
  const run = status?.run;
  const act: Act = async work => {
    setBusy(true);
    setProblem('');
    try {
      const reply = await work();
      if (!reply.ok) setProblem(reply.error);
      await refresh();
      return reply.ok;
    } catch {
      setProblem(uiText(en.l10n_orbit_could_not_confirm_the_change_check_fleet_b));
      return false;
    } finally { setBusy(false); }
  };
  const blocked = busy || stale;
  return <section className="setting-card fleet-plan fleet-lead" aria-labelledby={title}>
    <div className="section-label"><span className="section-icon"><Icon name="fleet"/></span><div>
      <h2 id={title}>{uiText(en.fleet_lead_title)}</h2><p>{uiText(en.fleet_lead_help)}</p>
    </div></div>
    {problem && <p className="error" role="alert">{problem}</p>}
    {!run ? <StartForm keys={keys} act={act} busy={blocked} full={Boolean(status?.full)} picks={status?.picks}/> : <>
      <div className="fleet-plan-summary">
        <strong><bdi>{run.goal}</bdi></strong>
        <span className="fleet-folder-path">{run.folder}</span>
        <p role="status">{uiText(phases[run.phase])}</p>
        {run.problem && <p className="error">{run.problem}</p>}
        <p className="fleet-note">{presets[run.provider].label} · {modelName(run)}{!leadPaid(run) ? ' · ' + uiText(en.fleet_lead_free)
          : uiText(en.fleet_spent_of_cap, usd(run.spentMicros), usd(run.capMicros))} · {uiText(en.fleet_lead_limits, run.parallel, run.turns, run.minutes)}</p>
        <p className="fleet-note">{uiText(en.fleet_lead_from)} <code>{run.commit.slice(0, 12)}</code></p>
      </div>
      {run.tasks.length > 0 && <Tasks run={run} act={act} busy={blocked}/>}
      {run.phase === 'plan-review' && <PlanDecision key={run.revision} run={run} act={act} busy={blocked}/>}
      {run.phase === 'ready' && <Apply key={run.id} run={run} act={act} busy={blocked}/>}
      {run.phase === 'stopped' && run.branch && <p>{uiText(en.fleet_lead_partial)} <code>{run.branch}</code></p>}
      <div className="fleet-row-actions">
        {run.phase === 'interrupted' && <button className="primary" disabled={blocked} onClick={() => void act(() => window.orbit.fleetLeadAct('continue'))}>{uiText(en.fleet_lead_continue)}</button>}
        {/* Stop stays available while another request is pending or the last refresh failed. */}
        {leadActive(run.phase) && run.phase !== 'plan-review' && <button className="secondary" onClick={() => void act(() => window.orbit.fleetLeadAct('stop'))}>{uiText(en.stop_plan)}</button>}
        {!leadActive(run.phase) && <button className="secondary" disabled={blocked} onClick={() => void act(() => window.orbit.fleetLeadAct('dismiss'))}>{uiText(en.fleet_lead_new)}</button>}
      </div>
      <DecisionLog log={run.log}/>
    </>}
  </section>;
}

/** Off unless the owner turns it on here, on the PC, after reading the warning. */
export function FullAutonomySetting() {
  const [on, setOn] = useState<boolean>();
  const [warning, setWarning] = useState(false);
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const heading = useId(), text = useId();
  useEffect(() => {
    let current = true;
    window.orbit.fleetSnapshot().then(reply => { if (current && reply.ok) setOn(Boolean(reply.value.lead?.full)); }).catch(() => undefined);
    return () => { current = false; };
  }, []);
  async function set(value: boolean) {
    setBusy(true);
    setProblem('');
    try {
      const reply = value ? await window.orbit.fleetLeadFull(true, true) : await window.orbit.fleetLeadFull(false);
      if (reply.ok) setOn(value); else setProblem(reply.error);
    } catch { setProblem(uiText(en.fleet_autonomy_unavailable)); }
    finally { setBusy(false); setWarning(false); }
  }
  return <section className="setting-card" role="group" aria-labelledby="settings-autonomy">
    <div className="section-label"><span className="section-icon"><Icon name="fleet"/></span><div><h2 id="settings-autonomy">{uiText(en.fleet_autonomy_title)}</h2>
      <p>{uiText(en.fleet_autonomy_help)}</p></div></div>
    <label className="checkbox"><input type="checkbox" checked={Boolean(on)} disabled={busy || on === undefined} onChange={event => {
      if (event.target.checked) { setRead(false); setWarning(true); } else void set(false);
    }}/>{uiText(en.fleet_autonomy_toggle)}</label>
    {on && <strong className="fleet-autonomy-badge">{uiText(en.fleet_autonomy_badge)}</strong>}
    {problem && <p className="error" role="alert">{problem}</p>}
    {warning && <div className="overlay" onKeyDown={event => { keepDialogFocus(event); if (event.key === 'Escape') { event.stopPropagation(); setWarning(false); } }}>
      <section className="modal fleet-autonomy-warning" role="alertdialog" aria-modal="true" aria-labelledby={heading} aria-describedby={text}>
        <h2 id={heading}>{uiText(en.fleet_autonomy_warning_title)}</h2>
        <div id={text}>
          <p>{uiText(en.fleet_autonomy_warning_text)}</p>
          <ul>
            <li>{uiText(en.fleet_autonomy_warning_plans)}</li>
            <li>{uiText(en.fleet_autonomy_warning_edits)}</li>
            <li>{uiText(en.fleet_autonomy_warning_money)}</li>
            <li>{uiText(en.fleet_autonomy_warning_mistakes)}</li>
          </ul>
          <p>{uiText(en.fleet_autonomy_warning_limits)}</p>
        </div>
        <label className="checkbox"><input type="checkbox" checked={read} onChange={event => setRead(event.target.checked)}/>{uiText(en.fleet_autonomy_understand)}</label>
        <div className="form-actions">
          <button type="button" className="secondary" autoFocus onClick={() => setWarning(false)}>{uiText(en.fleet_autonomy_keep_off)}</button>
          <button type="button" className="danger" disabled={!read || busy} onClick={() => void set(true)}>{uiText(en.fleet_autonomy_turn_on)}</button>
        </div>
      </section>
    </div>}
  </section>;
}
