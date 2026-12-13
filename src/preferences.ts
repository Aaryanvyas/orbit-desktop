import type { Connection, Thread } from './shared';

export const permissions = ['ask', 'allow', 'deny'] as const;
export type Permission = typeof permissions[number];
export const efforts = ['low', 'medium', 'high'] as const;
export type Effort = typeof efforts[number];
export interface Options {
  plan?: string;
  fallback?: string;
  effort?: Record<string, Effort>;
  policy?: Record<string, Permission>;
  disabled?: string[];
  trusted?: string;
  output?: 'concise' | 'detailed';
}
export interface ProjectControls {
  rules: { id: string; name: string; paths: string[] }[];
  hooks: { event: string; command: string; timeout: number }[];
  digest: string;
  agents: string[];
}
export const modelKey = (id: string, model: string) => JSON.stringify([id, model]);
export const externalKey = (server: string, name: string, config?: string) => JSON.stringify([server, name, config]);
export function selectedModel(thread: Thread, current: Connection) {
  const model = thread.mode === 'plan' && thread.options?.plan || current.model;
  return { ...current, model, effort: thread.options?.effort?.[modelKey(current.id, model)] };
}

export function optionsFor(input: unknown): Options {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const raw = input as Options;
  const model = (name?: string) => typeof name === 'string' && name.length <= 200 ? name.trim() || undefined : undefined;
  const map = <T extends string>(dict: Record<string,T> | undefined, values: readonly T[]) =>
    Object.fromEntries(Object.entries(dict ?? {}).filter(([key, value]) => key.length <= 512 && values.includes(value)).slice(0, 256));
  return { plan: model(raw.plan), fallback: model(raw.fallback),
    output: raw.output === 'concise' || raw.output === 'detailed' ? raw.output : undefined,
    disabled: Array.isArray(raw.disabled) ? raw.disabled.filter(id => typeof id === 'string' && id.length <= 128).slice(0, 100) : [],
    trusted: typeof raw.trusted === 'string' && /^[a-f0-9]{64}$/.test(raw.trusted) ? raw.trusted : undefined,
    effort: map(raw.effort, efforts), policy: map(raw.policy, permissions) };
}

export function permissionFor(options: Options | undefined, tool: string, reads = false): Permission {
  const policy = options?.policy;
  if (policy && Object.hasOwn(policy, tool)) return policy[tool];
  return tool === 'delegate' || (reads && ['list_files','read_file','search_files'].includes(tool)) ? 'allow' : 'ask';
}

export function forkChat(thread: Thread, id: string, now: number): Thread {
  if (thread.temporary || thread.mode !== 'chat') throw new Error('Choose a saved chat to fork.');
  const copy = structuredClone(thread);
  return { ...copy, id, title: ('Fork of ' + thread.title).slice(0, 100), updated: now, archived: false, pinned: false };
}
