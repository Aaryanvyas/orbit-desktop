import { useEffect, useRef, useState } from 'react';
import { planLimits, planProblem, previewPlan, proposePlan, type FleetPlan, type PlanPart } from '../fleet-plan';
import { Icon } from './visuals';

function Preview({ plan, slots, edit }: { plan: FleetPlan; slots: number; edit: () => void }) {
  const { budget, limits, waves, text } = previewPlan(plan, slots);
  const [receipt, setReceipt] = useState('');
  async function copy() {
    try {
      if ((await window.orbit.copy(text)).ok) { setReceipt('Copied without the project folder.'); return; }
    } catch { /* Use the same recovery message for a disconnected window. */ }
    setReceipt('Could not copy. Select the plan text to copy it manually.');
  }
  return <>
    <div className="fleet-plan-summary">
      <strong>{plan.goal}</strong>
      <span className="fleet-folder-path">{plan.folder}</span>
      <p>{budget}</p><p className="fleet-note">{limits}</p>
    </div>
    {waves.map((wave, step) => <section className="fleet-task" key={step}>
      <h3>Step {step + 1}{wave.length > 1 ? ' · in parallel' : ''}</h3>
      {wave.map(n => {
        const task = plan.tasks[n - 1];
        return <div className="fleet-task-title" key={n}>
          <strong>{n}. {task.name}</strong>
          <span><code>{task.scope}</code>{task.after.length > 0 && ' · after ' + task.after.join(', ')}</span>
        </div>;
      })}
    </section>)}
    <p className="fleet-note">Each task would use its own copy of the last commit, without uncommitted files.
      Review changes on this PC before merging. Nothing has started.</p>
    <div className="fleet-row-actions">
      <button className="secondary" onClick={edit}>Edit plan</button>
      <button className="primary" onClick={() => void copy()}>Copy plan</button>
    </div>
    {receipt && <p role="status" className="fleet-note">{receipt}</p>}
  </>;
}

/** Keep this draft across Fleet tabs, never in saved task history or a phone snapshot. */
export function FleetPlanEditor({ active, slots }: { active: boolean; slots: number }) {
  const [plan, setPlan] = useState<FleetPlan>({ goal: '', folder: '', tasks: [], parallel: 1, turns: 8, minutes: 15 });
  const [review, setReview] = useState<FleetPlan>();
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const first = !plan.tasks.length;
  const issue = first ? undefined : planProblem(plan, slots);
  const preview = review === plan && !issue;
  useEffect(() => { if (review && issue) setReview(undefined); }, [issue, review]);
  useEffect(() => { if (active) heading.current?.focus(); }, [first, preview]);
  if (!active) return null;

  function change(update: Partial<FleetPlan>) {
    setReview(undefined);
    setNotice('');
    setPlan(previous => ({ ...previous, ...update }));
  }
  function edit(index: number, update: Partial<PlanPart>) {
    change({ tasks: plan.tasks.map((task, i) => index === i ? { ...task, ...update } : task) });
  }
  async function pick() {
    setPicking(true);
    setNotice('');
    try {
      const result = await window.orbit.fleetPickWorkspace();
      if (!result.ok) throw Error();
      if (result.value) change({ folder: result.value });
    } catch { setNotice('Could not choose a folder. Try again.'); }
    finally { setPicking(false); }
  }

  return <section className="setting-card fleet-plan" aria-labelledby="plan-heading">
    <div className="section-label"><span className="section-icon"><Icon name="fleet"/></span><div>
      <h2 id="plan-heading" ref={heading} tabIndex={-1}>{preview ? 'Plan preview' : first ? 'Plan a goal' : 'Divide the work'}</h2>
      <p>{first ? 'Split a project change into tasks. Orbit won’t read the folder or contact a model.' :
        preview ? 'Check the order and limits, then copy the outline.' : 'Adjust the suggested paths to match your project. Give each task its own area.'}</p>
    </div></div>
    {preview ? <Preview plan={plan} slots={slots} edit={() => setReview(undefined)}/> : <>
      <div className="fleet-form">
        <label className="fleet-wide">Goal
          <input id="plan-goal" maxLength={planLimits.goal} placeholder="Export selected receipts as a CSV"
            value={plan.goal} onChange={event => change({ goal: event.target.value })}/>
        </label>
        <div className="fleet-folder-row fleet-wide">
          <button className="secondary" disabled={picking} onClick={() => void pick()}>{plan.folder ? 'Change folder' : 'Choose folder'}</button>
          <span className="fleet-folder-path">{plan.folder || 'Local Git project'}</span>
        </div>
      </div>
      {notice && <p className="error" role="alert">{notice}</p>}
      {first && !slots && <p className="fleet-note" role="status">Waiting for Fleet capacity…</p>}
      {first ? <div className="fleet-row-actions">
        <button className="primary" disabled={picking || !slots || !plan.folder || !plan.goal.trim()}
          onClick={() => setPlan(proposePlan(plan.goal, plan.folder, slots))}>Draft plan</button>
      </div> : <>
        {plan.tasks.map((task, index) => <fieldset className="fleet-task" key={index}>
          <legend>Task {index + 1}</legend>
          <div className="fleet-form">
            <label>Task name<input maxLength={planLimits.name} value={task.name}
              onChange={event => edit(index, { name: event.target.value })}/></label>
            <label>Path in project<input maxLength={planLimits.scope} placeholder="src/view" spellCheck={false}
              value={task.scope} onChange={event => edit(index, { scope: event.target.value })}/></label>
          </div>
          {index > 0 && <div className="fleet-folder-row" role="group" aria-label={'Dependencies of task ' + (index + 1)}>
            <span className="fleet-note">Wait for</span>
            {plan.tasks.slice(0, index).map((_, i) => <label className="fleet-choice" key={i}>
              <input type="checkbox" checked={task.after.includes(i + 1)}
                onChange={event => edit(index, { after: event.target.checked ? [...task.after, i + 1] : task.after.filter(n => n !== i + 1) })}/>
              Task {i + 1}
            </label>)}
          </div>}
          {plan.tasks.length > 2 && <button className="fleet-toggle" aria-label={'Remove task ' + (index + 1)} onClick={() => {
            if (plan.tasks.some(row => row.after.includes(index + 1))) {
              setNotice(`Other tasks wait for task ${index + 1}. Uncheck those dependencies first.`); return;
            }
            change({ tasks: plan.tasks.filter((_, i) => index !== i).map(row => ({
              ...row, after: row.after.map(n => n > index + 1 ? n - 1 : n),
            })) });
          }}>Remove</button>}
        </fieldset>)}
        {plan.tasks.length < planLimits.tasks && <button className="secondary" onClick={() =>
          change({ tasks: [...plan.tasks, { name: '', scope: '', after: [] }] })}>Add task</button>}
        <div className="fleet-form fleet-plan-limits">
          <label>Tasks at once<input type="number" min={1} max={Math.min(slots, planLimits.parallel, plan.tasks.length)}
            value={plan.parallel || ''} onChange={event => change({ parallel: Number(event.target.value) })}/></label>
          <label>Turns per task<input type="number" min={1} max={planLimits.turns} value={plan.turns || ''}
            onChange={event => change({ turns: Number(event.target.value) })}/></label>
          <label>Minutes per task<input type="number" min={6} max={planLimits.minutes} value={plan.minutes || ''}
            onChange={event => change({ minutes: Number(event.target.value) })}/></label>
        </div>
        {issue && <p className="error" role="status">{issue}</p>}
        <div className="fleet-row-actions">
          <button className="secondary" disabled={picking} onClick={() => change({ tasks: [] })}>Discard tasks</button>
          <button className="primary" disabled={picking || !!issue} onClick={() => setReview(plan)}>Preview plan</button>
        </div>
      </>}
    </>}
  </section>;
}
