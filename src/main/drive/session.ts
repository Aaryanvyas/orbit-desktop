import { setTimeout as sleep } from 'node:timers/promises';
import type { DriveRequest } from '../../drive-types';
import type { Connection } from '../../shared';
import { openScreen } from './screen';
import { review } from './gate';
import { checkGoal, plan, type Action, type KeyReader } from './planner';

function validate(raw: unknown): DriveRequest {
  if (raw && typeof raw === 'object') {
    const { mode, app, goal, vision } = raw as DriveRequest;
    if (Object.keys(raw).length === 4 && (mode === 'dry' || mode === 'ask' || mode === 'drive')
        && (app === 'Calculator' || app === 'Notepad' || app === 'Paint') && typeof vision === 'boolean')
      return { mode, app, goal: checkGoal(goal), vision };
  }
  throw new Error('Choose a Drive mode and a supported Windows app.');
}

export class DriveSession {
  private enabled = false;
  private active?: AbortController;
  constructor(private readonly open = openScreen, private readonly next = plan) {}

  get available() { return this.enabled && !this.active; }

  enable(value: unknown) {
    this.enabled = value === true;
    if (!this.enabled) this.stop();
  }

  stop() { this.active?.abort(); }

  async run(raw: unknown, connection: Connection, readKey: KeyReader, begin: () => void) {
    if (!this.available) throw new Error('Enable Drive in Settings and finish any active session.');
    const { mode, app, goal, vision } = validate(raw);
    const controller = this.active = new AbortController();
    const signal = controller.signal;
    const deadline = setTimeout(() => controller.abort(), 120_000);
    let port: ReturnType<typeof openScreen> | undefined;
    try {
      begin();
      port = this.open(true, signal, () => controller.abort(), app, mode === 'dry');
      const completed: Action[] = [];
      while (completed.length < 12) {
        signal.throwIfAborted();
        const reading = await port.read(vision);
        if (reading.app !== app) throw new Error();
        signal.throwIfAborted();
        const action = await this.next(connection, readKey, goal, reading, completed, signal);
        signal.throwIfAborted();
        const step = review(reading, action, mode === 'ask');
        if (mode === 'dry') return 'Dry-run · ' + step.summary + ' · No input sent.';
        if (action.op === 'done') return 'Finished after ' + completed.length + ' steps.';
        await port.execute(action, mode === 'ask');
        signal.throwIfAborted();
        completed.push(action);
        await sleep(250, undefined, { signal });
      }
      return 'Stopped at the 12-step limit.';
    } catch {
      // Do not surface provider responses, native diagnostics, screen text or request contents.
      return signal.aborted ? 'Paused or stopped. Start again to continue.'
        : 'Drive stopped. Check the foreground app, supported controls and model connection.';
    } finally {
      clearTimeout(deadline);
      port?.close();
      this.active = undefined;
    }
  }
}
