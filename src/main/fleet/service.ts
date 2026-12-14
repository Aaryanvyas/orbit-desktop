import { toolDefinitions } from '../tools';
import { randomUUID } from 'node:crypto';
import { presets, type Connection, type Message, type ProviderKind } from '../../shared';
import { fleetLimits, type FleetSnapshot, type FleetTask } from '../../fleet-types';
import { streamChat, providerBinding, providerUrl } from '../provider';
import { maskKey } from '../storage';
import { Fleet, type CreateTaskInput, type TurnRequest, type TurnResult } from './fleet';
import { KeyPool, fingerprintOf, parseKeyLines, type PoolRecord } from './keys';
import { FleetStore } from './store';
import { autonomyOf, executeApproval, fleetTools, fleetToolRules, runStep } from './steps';
import { Workspace } from '../workspace';

/** Providers that take a pasted API key. Local servers need no key, so they are not pooled. */
export const pooledProviders = ['openai', 'anthropic', 'google', 'openrouter', 'custom'] as const;
export type PooledProvider = (typeof pooledProviders)[number];

export interface SecretStore {
  store(id: string, secret: string, binding: string): Promise<void>;
  read(id: string, binding: string): Promise<string>;
  forget(id: string): Promise<void>;
}

export interface FleetServiceOptions {
  directory: string;
  /** The app's data folder, where checkpoints for applied changes are kept. */
  userData: string;
  secrets: SecretStore;
  onChange?: () => void;
  onFinished?: () => void;
  onError?: (error: unknown) => void;
}

const secretName = (keyId: string) => 'fleet-' + keyId;

function isPooled(value: unknown): value is PooledProvider {
  return typeof value === 'string' && (pooledProviders as readonly string[]).includes(value);
}

/**
 * Connects the key pool, the fleet and saved storage to the app. The renderer talks to it
 * through IPC; the secrets go through encrypted storage, and the fleet's files hold metadata only.
 */
export class FleetService {
  readonly #store: FleetStore;
  readonly #userData: string;
  readonly #secrets: SecretStore;
  readonly #pool = new KeyPool();
  readonly #fleet: Fleet;
  readonly #onChange: () => void;
  readonly #onError: (error: unknown) => void;
  #writes: Promise<unknown> = Promise.resolve();

  constructor(options: FleetServiceOptions) {
    this.#store = new FleetStore(options.directory);
    this.#userData = options.userData;
    this.#secrets = options.secrets;
    this.#onChange = options.onChange ?? (() => undefined);
    this.#onError = options.onError ?? (() => undefined);
    this.#fleet = new Fleet({
      pool: this.#pool,
      runTurn: request => this.#runTurn(request),
      persist: task => this.#enqueue(() => this.#store.saveTask(task).then(() => this.#savePool())).then(() => undefined),
      forget: id => this.#enqueue(() => this.#store.deleteTask(id)).then(() => undefined),
      onError: this.#onError,
      onFinished: options.onFinished,
    });
    this.#fleet.subscribe(this.#onChange);
  }

  async start() {
    const saved = await this.#store.loadPool();
    if (saved) {
      this.#pool.hydrate(saved.keys);
      this.#fleet.setConcurrency(saved.concurrency);
    }
    this.#fleet.load(await this.#store.loadTasks());
    this.#fleet.start(1000);
  }

  /** Stop scheduling, pause anything running, and wait until the files are written. */
  async dispose() {
    this.#fleet.dispose();
    await this.#fleet.drain().catch(() => undefined);
    await this.#writes.catch(() => undefined);
    await this.#savePool().catch(this.#onError);
  }

  snapshot(): FleetSnapshot {
    return this.#fleet.snapshot();
  }

  /** Screenshot harness only: show synthetic keys and tasks. The scheduler is not started. */
  useFixture(data: { keys: PoolRecord[]; tasks: FleetTask[] }) {
    this.#pool.hydrate(data.keys);
    this.#fleet.load(data.tasks);
  }

  async addKeys(input: { provider: unknown; text: unknown; baseUrl?: unknown; label?: unknown }) {
    if (!isPooled(input.provider)) throw new Error('Choose a provider for these keys.');
    if (typeof input.text !== 'string' || input.text.length > fleetLimits.maxKeys * (fleetLimits.maxKeyLength + 2)) {
      throw new Error('Paste the keys as text, one per line.');
    }
    const baseUrl = this.#baseUrl(input.provider, input.baseUrl);
    const { keys, rejected } = parseKeyLines(input.text);
    if (!keys.length) throw new Error(rejected ? 'None of those lines look like API keys.' : 'Paste one or more keys, one per line.');
    const fresh = keys.filter(secret => !this.#pool.hasFingerprint(fingerprintOf(secret)));
    if (this.#pool.size + fresh.length > fleetLimits.maxKeys) {
      throw new Error(`The pool holds up to ${fleetLimits.maxKeys} keys. ${Math.max(0, fleetLimits.maxKeys - this.#pool.size)} more fit.`);
    }
    const label = typeof input.label === 'string' ? input.label.trim().slice(0, 40) : '';
    let added = 0;
    for (const secret of fresh) {
      const id = randomUUID();
      await this.#secrets.store(secretName(id), secret, providerBinding({
        kind: input.provider, url: baseUrl ?? presets[input.provider].url,
      }));
      try {
        this.#pool.add({
          id,
          provider: input.provider,
          secretFingerprint: fingerprintOf(secret),
          mask: maskKey(secret),
          label: label ? `${label} ${this.#pool.size + 1}` : `${presets[input.provider].label} ${this.#pool.size + 1}`,
          ...(baseUrl ? { baseUrl } : {}),
        });
        added += 1;
      } catch (error) {
        await this.#secrets.forget(secretName(id)).catch(() => undefined);
        throw error;
      }
    }
    await this.#savePool();
    this.#onChange();
    return { added, duplicates: keys.length - fresh.length, rejected };
  }

  async updateKey(id: unknown, patch: { enabled?: unknown; label?: unknown }) {
    const keyId = this.#keyId(id);
    if (typeof patch.enabled === 'boolean') this.#pool.setEnabled(keyId, patch.enabled);
    if (typeof patch.label === 'string') this.#pool.rename(keyId, patch.label);
    await this.#savePool();
    this.#onChange();
  }

  async removeKey(id: unknown) {
    const keyId = this.#keyId(id);
    this.#pool.remove(keyId);
    await this.#secrets.forget(secretName(keyId)).catch(this.#onError);
    await this.#savePool();
    this.#onChange();
  }

  async createTask(input: { title?: unknown; goal?: unknown; provider?: unknown; model?: unknown; maxTurns?: unknown;
    workspace?: unknown; autonomy?: unknown; confirmedWorkspace?: unknown; budgetHours?: unknown }): Promise<FleetTask> {
    if (typeof input.goal !== 'string') throw new Error('Describe the goal before starting the task.');
    const provider = input.provider === 'any' ? 'any' : input.provider;
    if (provider !== 'any' && !isPooled(provider)) throw new Error('Choose a provider for this task.');
    if (typeof input.model !== 'string' || !input.model.trim() || input.model.length > 256) throw new Error('Enter the model name for this task.');
    let workspace: Workspace | undefined;
    if (typeof input.workspace === 'string' && input.workspace.trim()) {
      workspace = await Workspace.open(input.workspace.trim());
      if (input.autonomy === 'auto' && input.confirmedWorkspace !== workspace.directory) {
        throw new Error('Confirm automatic changes for this folder first.');
      }
    }
    const create: CreateTaskInput = {
      goal: input.goal,
      provider: provider as ProviderKind | 'any',
      model: input.model,
      autonomy: workspace ? autonomyOf(input.autonomy) : 'review',
      ...(workspace ? { workspace: workspace.directory, workspaceId: workspace.id } : {}),
      ...(typeof input.title === 'string' ? { title: input.title } : {}),
      ...(typeof input.maxTurns === 'number' ? { maxTurns: input.maxTurns } : {}),
      ...(typeof input.budgetHours === 'number' ? { budgetHours: input.budgetHours } : {}),
    };
    return this.#fleet.create(create);
  }

  answer(id: string, value: string) { this.#fleet.answer(id, value); }

  control(id: unknown, action: unknown) {
    if (typeof id !== 'string') throw new Error('That task is no longer in the fleet.');
    switch (action) {
      case 'pause': return this.#fleet.pause(id);
      case 'resume': return this.#fleet.resume(id);
      case 'stop': return this.#fleet.stop(id);
      case 'remove': return this.#fleet.remove(id);
      default: throw new Error('Unknown task action.');
    }
  }

  setConcurrency(value: unknown) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Choose how many tasks run at once.');
    this.#fleet.setConcurrency(value);
    this.#enqueue(() => this.#savePool());
  }

  #keyId(value: unknown): string {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(value)) throw new Error('That key is no longer in the pool.');
    return value;
  }

  #baseUrl(provider: PooledProvider, value: unknown): string | undefined {
    if (provider !== 'custom') return undefined;
    if (typeof value !== 'string' || !value.trim()) throw new Error('Enter the API address for this provider.');
    return providerUrl('custom', value.trim());
  }

  async #runTurn(request: TurnRequest): Promise<TurnResult> {
    const { key, task } = request;
    const kind = key.provider as ProviderKind;
    const connection: Connection = {
      id: 'fleet-' + key.id,
      kind,
      name: presets[kind].label,
      url: key.baseUrl ?? presets[kind].url,
      model: task.model,
      toolProtocol: kind === 'custom' ? 'text' : 'native',
    };
    const secret = await this.#secrets.read(secretName(key.id), providerBinding(connection));
    const messages: Message[] = request.history.map((item, index) => ({ id: `turn-${index}`, role: item.role, text: item.text }));
    const native = task.workspace && connection.toolProtocol === 'native';
    const tools = native ? toolDefinitions('act', 5).filter(tool => fleetTools.some(name => name === tool.function.name)) : undefined;
    const system = native ? request.system + '\nCall one tool per turn. Wait for the result before continuing.' : task.workspace ? request.system + '\n\n' + fleetToolRules : request.system;
    const result = await streamChat(connection, secret, messages, request.signal,
      () => request.onProgress(), system, tools, () => request.onProgress());
    const text = result.content || (result.calls.length ? 'Requested ' + result.calls[0].name : '');
    request.signal.throwIfAborted();
    const step = await runStep({ task, text, calls: result.calls, userData: this.#userData, signal: request.signal });
    return { ...step, text: step.text ?? text, tokens: result.tokens ?? 0 };
  }

  /** Answers the change or command waiting on a task. Approved steps run in the background. */
  approve(id: unknown, approvalId: unknown, approved: unknown) {
    if (typeof id !== 'string') throw new Error('That task is no longer in the fleet.');
    const approval = this.#fleet.approvalOf(id);
    if (!approval || approval.id !== approvalId) throw new Error('Nothing is waiting for approval on that task.');
    if (approved !== true) {
      this.#fleet.continueWith(id, 'The owner declined this step. Choose another approach, or finish.');
      return;
    }
    const task = this.#fleet.task(id);
    if (!task) throw new Error('That task is no longer in the fleet.');
    const snapshot = { ...task, approval };
    this.#fleet.runApprovedStep(id, signal => executeApproval(snapshot, approval, this.#userData, signal));
  }

  #savePool() {
    return this.#store.savePool({ concurrency: this.#fleet.concurrency, keys: this.#pool.records() });
  }

  #enqueue(work: () => Promise<unknown>): Promise<unknown> {
    const next = this.#writes.then(work);
    this.#writes = next.catch(this.#onError);
    return next;
  }
}
