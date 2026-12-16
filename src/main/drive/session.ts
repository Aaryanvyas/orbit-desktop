import { setTimeout as sleep } from 'node:timers/promises';
import type { DriveApps, DriveRequest, DriveView } from '../../drive-types';
import type { Connection } from '../../shared';
import { appAllowed } from './apps';
import { openScreen } from './screen';
import { review } from './gate';
import { fastAction } from './fast';
import { checkGoal, driveLimits, plan, type Action, type KeyReader } from './planner';

function validate(raw: unknown): DriveRequest {
  if (raw && typeof raw === 'object') {
    const { mode, goal, vision } = raw as DriveRequest;
    if (Object.keys(raw).length === 3 && (mode === 'dry' || mode === 'guide' || mode === 'ask' || mode === 'drive') && typeof vision === 'boolean')
      return { mode, goal: checkGoal(goal), vision };
  }
  throw new Error('Choose a Drive mode and a short request.');
}

class Refused extends Error {}

export type DriveWatcher = (view: DriveView) => void;

export class DriveSession {
  private enabled = false;
  private active?: AbortController;
  constructor(private readonly open = openScreen, private readonly next = plan,
    private readonly apps: () => DriveApps = () => ({ only: [], never: [] }),
    private readonly watch: DriveWatcher = () => {}) {}

  get available() { return this.enabled && !this.active; }
  get busy() { return Boolean(this.active); }

  enable(value: unknown) {
    this.enabled = value === true;
    if (!this.enabled) this.stop();
  }

  stop() { this.active?.abort(); }

  /** A start from Settings > Drive for Windows, which turns Drive on only while that page is open. */
  async run(raw: unknown, connection: Connection, readKey: KeyReader, begin: () => void) {
    if (!this.available) throw new Error('Enable Drive in Settings and finish any active session.');
    return this.start(validate(raw), connection, readKey, begin, 'settings');
  }

  /** A start from a task, after the owner approved the drive_app step and with Drive turned on for tasks. */
  async runForTask(raw: unknown, connection: Connection, readKey: KeyReader, begin: () => void) {
    if (this.active) throw new Error('Drive is already working. Wait for it to finish or stop it.');
    const request = validate(raw);
    if (request.mode === 'guide') throw new Error('Choose Guide directly in Settings.');
    return this.start(request, connection, readKey, begin, 'task');
  }

  private async start({ mode, goal, vision }: DriveRequest, connection: Connection, readKey: KeyReader, begin: () => void,
    source: 'settings' | 'task') {
    const controller = this.active = new AbortController();
    const signal = controller.signal;
    const deadline = setTimeout(() => controller.abort(), 120_000);
    let port: ReturnType<typeof openScreen> | undefined;
    // Each executed step, by control and action, for the reply. Never screen text beyond control names.
    const done: string[] = [];
    const steps = () => done.length ? ': ' + done.join('; ') + '.' : '.';
    let app = '', exe = '';
    let pointing = false;
    const show = (state: DriveView['state'], next = '', message = '') => {
      try { this.watch({ state, app, preview: mode === 'dry' || mode === 'guide', guide: mode === 'guide', next, steps: done.slice(-4), message }); } catch { /* display only */ }
    };
    const end = (state: DriveView['state'], message: string) => { show(state, '', message); return message; };
    try {
      begin();
      signal.throwIfAborted();
      port = this.open(true, signal, () => controller.abort(), 'any', mode === 'guide' ? 'guide' : mode === 'dry');
      const completed: Action[] = [];
      while (completed.length < driveLimits.steps) {
        signal.throwIfAborted();
        show('reading');
        signal.throwIfAborted();
        const reading = await port.read(vision);
        // The display name alone does not identify the window's program. Recheck
        // owner policy on each reading, and after any time spent planning.
        const check = () => {
          signal.throwIfAborted();
          if (!appAllowed(reading, this.apps())) throw new Refused(reading.app);
          if (app && (reading.app !== app || reading.exe !== exe)) throw new Error();
        };
        check();
        app = reading.app;
        exe = reading.exe;
        show('planning');
        check();
        const action = await this.next(connection, readKey, goal, reading, completed, signal,
          text => show('planning', streamedStep(text)));
        check();
        // Only the owner's direct one-step Settings request can name a click.
        // Screen text, task goals and planned input never count as that consent.
        const direct = source === 'settings' && mode === 'drive' ? fastAction(goal, reading, completed) : undefined;
        const namedClick = action.op === 'click' && direct?.op === 'click' && direct.id === action.id;
        const input = action.op === 'type' || action.op === 'press' || (action.op === 'click' && !namedClick);
        const step = review(reading, action, mode === 'ask' || input);
        const label = step.summary.split(' · ').slice(1).join(' · ');
        if (mode === 'dry') return end('finished', 'Dry-run · ' + step.summary + ' · No input sent.');
        if (mode === 'guide') {
          if (action.op !== 'click') return end('finished', 'Guide found no single control to point out. No input sent.');
          await port.point(action);
          check();
          pointing = true;
          show('guiding', label);
          await sleep(8000, undefined, { signal });
          return end('finished', 'Guide ended. No input sent.');
        }
        if (action.op === 'done') return end('finished', 'Finished in ' + app + ' after ' + completed.length + ' steps' + steps());
        show(step.ask ? 'confirm' : 'running', label);
        check();
        await port.execute(action, step.ask);
        signal.throwIfAborted();
        completed.push(action);
        done.push(label);
        await sleep(250, undefined, { signal });
      }
      return end('stopped', 'Stopped at the ' + driveLimits.steps + '-step limit in ' + app + steps());
    } catch (error) {
      // Do not surface provider responses, native diagnostics, screen text or request contents.
      if (pointing) return end('stopped', 'Guide dismissed. No input sent.');
      if (error instanceof Refused) return end('stopped', 'Drive is not allowed in ' + error.message + '. Change the app lists in Settings > Drive for Windows.');
      const before = done.length ? ' Done before that' + steps() : '';
      return end('stopped', (signal.aborted ? 'Paused or stopped. Start again to continue.'
        : 'Drive stopped. Check the window behind Orbit and the model connection.') + before);
    } finally {
      clearTimeout(deadline);
      try { port?.close(); } finally { this.active = undefined; }
    }
  }
}

/**
 * The planner's partial reply, as one short line for the companion. Only the action words the planner
 * allows are shown, so a model that writes anything else shows as "Choosing the next step".
 */
export function streamedStep(text: string) {
  const line = text.trim().split('\n')[0].replace(/^`+|`+$/g, '').trim();
  return /^(click|type|press|scroll|wait|done)\b[\w "'.,:-]{0,60}$/i.test(line) ? line : 'Choosing the next step';
}
