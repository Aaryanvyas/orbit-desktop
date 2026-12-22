import { leadActive, leadEstimate, leadPaid, type LeadCapped, type LeadRaise, type LeadDecision, type LeadPhase, type LeadRunView, type LeadStatus, type LeadTaskState } from '../../fleet-lead';
import { presets } from '../../shared';
import { phoneText } from './privacy';
import { ProtocolError } from './protocol';

export type LeadPhoneAction = 'approve' | 'decline' | 'stop' | 'continue' | 'assign' | 'raise';

/** What a phone may ask of the lead. There is no start, no apply and no Full autonomy switch here, by design. */
export interface LeadBridge {
  status(): LeadStatus;
  approve(revision: string): Promise<void>;
  decline(revision: string, note?: string): Promise<void>;
  /** Choose a task's model from this run's list, or null to leave a task that asks for a stronger one as failed. */
  assign(revision: string | undefined, task: number, model: number | null): Promise<void>;
  /** Let a capped task continue with exactly the amounts that were shown. */
  raiseCap(task: number, raise: LeadRaise): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
}

/** One run as a phone sees it. The project's path, keys and results stay on the PC. */
export interface LeadPhoneView {
  run: string;
  phase: LeadPhase;
  goal: string;
  /** The shared folder's label, never its path. */
  folder: string;
  commit: string;
  provider: string;
  model: string;
  /** Absent when the model runs on the PC and costs nothing. */
  capUsd?: number;
  spentUsd?: number;
  parallel: number;
  turns: number;
  minutes: number;
  full: boolean;
  /** The models this run may use for workers. Present only for a phone that can show each task's choice. */
  models?: { provider: string; model: string; effort?: string; free?: true }[];
  tasks: { number: number; name: string; scope: string; after: number[]; state: LeadTaskState; attempt: number;
    role?: string; model?: number; why?: string; race?: number; switching?: number; raise?: number; capped?: LeadCapped;
    /** A rough range for this worker. Absent when the price is unknown. */
    estimateUsd?: [low: number, high: number] }[];
  /** Present only while this exact plan can be approved from the phone. */
  revision?: string;
  /** The plan waits for review, but part of it was hidden or shortened here, so only the PC can approve it. */
  reviewOnPc?: true;
  branch?: string;
  problem?: string;
  log: { seq: number; at: number; by: LeadDecision['by']; kind: LeadDecision['kind']; task?: number; detail?: string }[];
}

const phoneLogLimit = 40;

/** Explanations can quote a Git or file error. A place on the PC's disk is not the phone's business. */
function withoutPaths(value: string) {
  return /(?:^|[\s'"(])(?:[a-z]:[\\/]|\\\\|\/(?!\s|$))/i.test(value) ? 'See the PC for details.' : value;
}

/** `picks` says the phone shows each task's model. Without it, a plan that uses other models than the lead's can only be approved on the PC. */
export function leadPhoneView(run: LeadRunView, folder: string, picks = false): LeadPhoneView {
  let whole = picks || run.tasks.every(task => {
    const use = run.models[task.model];
    return use.provider === run.provider && use.model === run.model && use.effort === run.effort;
  });
  const show = (value: string, limit: number) => {
    const text = phoneText(value).replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').slice(0, limit);
    if (text !== value) whole = false;
    return text;
  };
  const view: LeadPhoneView = {
    run: run.id, phase: run.phase, goal: show(run.goal, 1000), folder, commit: run.commit.slice(0, 12), provider: presets[run.provider].label, model: show(run.model, 256),
    ...(!leadPaid(run) ? {} : { capUsd: run.capMicros / 1_000_000, spentUsd: run.spentMicros / 1_000_000 }),
    parallel: run.parallel, turns: run.turns, minutes: run.minutes, full: run.full,
    ...(picks ? { models: run.models.map(item => ({ provider: presets[item.provider].label, model: show(item.model, 256), ...(item.effort ? { effort: item.effort } : {}),
      ...(leadEstimate(item, 1)?.[1] === 0 ? { free: true as const } : {}) })) } : {}),
    tasks: run.tasks.map(task => {
      const estimate = leadEstimate(run.models[task.model], run.turns);
      return { number: task.number, name: show(task.name, 200), scope: show(task.scope, 300), after: [...task.after], state: task.state, attempt: task.attempt,
        ...(picks ? { role: task.role, model: task.model, ...(task.race ? { race: task.race, why: 'Several models do this task. One version is kept.' } : task.why ? { why: show(task.why, 160) } : {}), ...(task.switching === undefined ? {} : { switching: task.switching }),
          ...(task.raise === undefined ? {} : { raise: task.raise }), ...(task.capped ? { capped: task.capped } : {}), ...(estimate ? { estimateUsd: [estimate[0] / 1_000_000, estimate[1] / 1_000_000] as [number, number] } : {}) } : {}) };
    }),
    log: [],
  };
  // Decided before the log and problem text: only what the approval covers has to be complete.
  const complete = whole;
  if (run.phase === 'plan-review' && run.revision) {
    if (complete) view.revision = run.revision; else view.reviewOnPc = true;
  }
  if (run.branch) view.branch = run.branch;
  if (run.problem) view.problem = show(withoutPaths(run.problem), 300);
  view.log = run.log.slice(-phoneLogLimit).map(({ detail, ...entry }) => ({ ...entry, ...(detail ? { detail: show(withoutPaths(detail), 200) } : {}) }));
  return view;
}

/** Act on exactly the run, and for a decision exactly the plan, that the phone showed. */
export async function actOnLead(lead: LeadBridge, folder: string, input: { run: string; action: LeadPhoneAction; revision?: string; note?: string; picks?: true; task?: number; model?: number | null; raise?: LeadRaise }) {
  const { run } = lead.status();
  if (!run || run.id !== input.run) throw new ProtocolError('not-found', 'This run is no longer on the PC.');
  try {
    if (input.action === 'stop') {
      if (!leadActive(run.phase)) throw new ProtocolError('denied', 'This run has already ended.');
      return await lead.stop();
    }
    if (input.action === 'continue') return await lead.resume();
    if (input.action === 'raise') return await lead.raiseCap(input.task!, input.raise!);
    const view = leadPhoneView(run, folder, input.picks || input.action === 'assign');
    if (input.action === 'assign' && run.phase !== 'plan-review') return await lead.assign(undefined, input.task!, input.model!);
    if (view.reviewOnPc) throw new ProtocolError('denied', 'Review this plan on the PC to see it in full.');
    if (!view.revision || view.revision !== input.revision) throw new ProtocolError('denied', 'The plan changed. Review the new plan first.');
    if (input.action === 'assign') return await lead.assign(view.revision, input.task!, input.model!);
    return await (input.action === 'approve' ? lead.approve(view.revision) : lead.decline(view.revision, input.note));
  } catch (error) {
    if (error instanceof ProtocolError) throw error;
    // The lead's own refusals are plain sentences. File and Git errors carry codes or paths, so they stay on the PC.
    throw new ProtocolError('denied', error instanceof Error && !('code' in error) ? phoneText(withoutPaths(error.message)).slice(0, 200) : 'Check this run on the PC.');
  }
}
