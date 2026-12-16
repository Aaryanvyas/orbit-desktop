import { setTimeout as sleep } from 'node:timers/promises';
import type { DriveApps, DriveRequest } from '../../drive-types';
import type { Connection } from '../../shared';
import { appAllowed } from './apps';
import { openScreen } from './screen';
import { review } from './gate';
import { checkGoal, driveLimits, plan, type Action, type KeyReader } from './planner';

function validate(raw: unknown): DriveRequest {
  if (raw && typeof raw === 'object') {
    const { mode, goal, vision } = raw as DriveRequest;
    if (Object.keys(raw).length === 3 && (mode === 'dry' || mode === 'ask' || mode === 'drive') && typeof vision === 'boolean')
      return { mode, goal: checkGoal(goal), vision };
  }
  throw new Error('Choose a Drive mode and a short request.');
}

class Refused extends Error {}

export class DriveSession {
  private enabled = false;
  private active?: AbortController;
  constructor(private readonly open = openScreen, private readonly next = plan,
    private readonly apps: () => DriveApps = () => ({ only: [], never: [] })) {}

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
    return this.start(validate(raw), connection, readKey, begin);
  }

  /** A start from a task, after the owner approved the drive_app step and with Drive turned on for tasks. */
  async runForTask(raw: unknown, connection: Connection, readKey: KeyReader, begin: () => void) {
    if (this.active) throw new Error('Drive is already working. Wait for it to finish or stop it.');
    return this.start(validate(raw), connection, readKey, begin);
  }

  private async start({ mode, goal, vision }: DriveRequest, connection: Connection, readKey: KeyReader, begin: () => void) {
    const controller = this.active = new AbortController();
    const signal = controller.signal;
    const deadline = setTimeout(() => controller.abort(), 120_000);
    let port: ReturnType<typeof openScreen> | undefined;
    // Each executed step, by control and action, for the reply. Never screen text beyond control names.
    const done: string[] = [];
    const steps = () => done.length ? ': ' + done.join('; ') + '.' : '.';
    try {
      begin();
      port = this.open(true, signal, () => controller.abort(), 'any', mode === 'dry');
      const completed: Action[] = [];
      let app: string | undefined;
      while (completed.length < driveLimits.steps) {
        signal.throwIfAborted();
        const reading = await port.read(vision);
        if (app === undefined) {
          // The helper names the window behind Orbit. The app lists decide before anything reaches the model.
          if (!appAllowed(reading, this.apps())) throw new Refused(reading.app);
          app = reading.app;
        } else if (reading.app !== app) throw new Error();
        signal.throwIfAborted();
        const action = await this.next(connection, readKey, goal, reading, completed, signal);
        signal.throwIfAborted();
        const step = review(reading, action, mode === 'ask');
        if (mode === 'dry') return 'Dry-run · ' + step.summary + ' · No input sent.';
        if (action.op === 'done') return 'Finished in ' + app + ' after ' + completed.length + ' steps' + steps();
        await port.execute(action, mode === 'ask');
        signal.throwIfAborted();
        completed.push(action);
        done.push(step.summary.split(' · ').slice(1).join(' · '));
        await sleep(250, undefined, { signal });
      }
      return 'Stopped at the ' + driveLimits.steps + '-step limit in ' + app + steps();
    } catch (error) {
      // Do not surface provider responses, native diagnostics, screen text or request contents.
      if (error instanceof Refused) return 'Drive is not allowed in ' + error.message + '. Change the app lists in Settings > Drive for Windows.';
      const before = done.length ? ' Done before that' + steps() : '';
      return (signal.aborted ? 'Paused or stopped. Start again to continue.'
        : 'Drive stopped. Check the window behind Orbit and the model connection.') + before;
    } finally {
      clearTimeout(deadline);
      port?.close();
      this.active = undefined;
    }
  }
}
