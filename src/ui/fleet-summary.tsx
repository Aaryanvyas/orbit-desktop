import { useId, useState } from 'react';
import type { FleetGoalEdit, FleetGoalStatus, FleetTask } from '../fleet-types';
import type { WorkspaceChange } from '../shared';

// Text from a model or a copy is never rendered as Markdown, a link or a control.
const plain = (text: string) => text.replace(/[\p{Bidi_Control}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/gu, '�');

function Edit({ edit, number }: { edit: FleetGoalEdit; number: number }) {
  const target = useId();
  const [value, setValue] = useState<'loading' | 'failed' | WorkspaceChange>();
  async function show() {
    if (value === 'loading') return;
    if (value && value !== 'failed') return setValue(undefined);
    setValue('loading');
    try {
      const reply = await window.orbit.fleetGoalEdit(edit.id);
      setValue(reply.ok && reply.value.path === edit.path ? reply.value : 'failed');
    } catch { setValue('failed'); }
  }

  const label = number + '. ' + (edit.created ? 'Created ' : 'Edited ') + plain(edit.path);
  const opened = typeof value === 'object';
  const action = opened ? 'Hide edit' : value === 'failed' ? 'Try again' : 'Review edit';
  return <div className="fleet-result-edit">
    <bdi>{label}</bdi>
    {edit.preview ? <button className="secondary" aria-expanded={opened} aria-controls={target}
      aria-disabled={value === 'loading'} aria-label={action + ': ' + label}
      onClick={() => void show()}>{action}</button> :
      <span className="fleet-note">Check the file in its copy.</span>}
    <div id={target}>
      {value === 'loading' && <span role="status">Opening preview…</span>}
      {value === 'failed' && <span role="status">Couldn’t show this edit. Check the copy instead.</span>}
      {opened && <>
        <strong>Before</strong>
        {value.before ? <pre tabIndex={0} aria-label="Before edit">{value.before}</pre>
          : <p className="fleet-note">{value.before === null ? 'New file' : 'Empty file'}</p>}
        <strong>After</strong>
        {value.after ? <pre tabIndex={0} aria-label="After edit">{value.after}</pre> : <p className="fleet-note">Empty file</p>}
      </>}
    </div>
  </div>;
}

function TaskReport({ task, edits }: { task: FleetTask; edits: FleetGoalEdit[] }) {
  const [open, setOpen] = useState(false);
  const finished = task.status === 'done';
  const report = finished && task.turns.at(-1)?.text.replace(/(?:^|\n)STATUS:\s*DONE\s*$/i, '').trim();
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{task.group!.number}. <bdi>{task.title}</bdi> · {finished ? 'Reported back' : 'Stopped'}</summary>
    {open && <div className="fleet-result-body">
      <p className="fleet-note">Folder · <bdi>{task.group!.scope}</bdi></p>
      {finished && <><strong>Task report</strong><p dir="auto">{report ? plain(report) : 'No summary was returned.'}</p></>}
      <strong>Confirmed copy edits</strong>
      {edits.length ? edits.map((edit, index) => <Edit key={edit.id} edit={edit} number={index + 1}/>) :
        <p className="fleet-note">No completed edits recorded.</p>}
    </div>}
  </details>;
}

export function FleetSummary({ status, tasks }: { status: FleetGoalStatus; tasks: FleetTask[] }) {
  if (!status.id || status.state === 'running' || status.state === 'interrupted') return null;
  const rows = tasks.filter(task => task.group?.id === status.id).sort((a, b) => a.group!.number - b.group!.number);
  const finished = rows.filter(task => task.status === 'done').length;
  return <section className="fleet-results" aria-label="Plan results">
    {rows.length ? <>
      <strong>Plan results · {finished} {finished === 1 ? 'report' : 'reports'} available</strong>
      <p className="fleet-note">Edits show what you approved, not the current files. Nothing was merged into your project.</p>
      {rows.map(task => <TaskReport key={task.id} task={task}
        edits={status.edits?.filter(edit => edit.taskId === task.id) ?? []}/>)}
    </> : <p className="fleet-note">No task reports are available.</p>}
  </section>;
}
