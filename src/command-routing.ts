import { builtInCommands, expandCommand, type SlashCommand } from './composer';
import type { Reply, Thread } from './shared';

export interface CommandList { scope: string; commands: SlashCommand[] }

export function commandScope(thread?: Pick<Thread, 'id' | 'mode' | 'workspace' | 'workspaceId'>, project?: string) {
  return JSON.stringify([thread?.id, thread?.mode, thread?.workspaceId, thread?.workspace, project]);
}

export function commandsInScope(list: CommandList | undefined, scope: string) {
  return list?.scope === scope ? list.commands : undefined;
}

type Route = { commands?: SlashCommand[] } & (
  | { kind: 'built-in' }
  | { kind: 'message'; expanded?: string }
  | { kind: 'stop'; reason: string }
);

/** The menu is a preview, not authority to send a previously loaded file. */
export async function routeSlash(
  slash: { name: string; args: string }, preview: readonly SlashCommand[] | undefined,
  load: () => Promise<Reply<SlashCommand[]>>,
): Promise<Route> {
  const builtIn = builtInCommands.find(item => item.name === slash.name);
  if (builtIn && !builtIn.yields) return { kind: 'built-in' };
  const reply = await load().catch(() => undefined);
  if (!reply?.ok) return { kind: 'stop', reason: 'Could not check this command. Your message is still here.' };
  const commands = reply.value;
  const previous = preview?.find(item => item.name === slash.name);
  const current = commands.find(item => item.name === slash.name);
  if (preview && (previous?.source !== current?.source || previous?.body !== current?.body || previous?.skill !== current?.skill)) {
    return { kind: 'stop', commands, reason: 'This command changed. Check the command list before sending again.' };
  }
  if (current?.body) return { kind: 'message', commands, expanded: expandCommand(current.body, slash.args).trim() };
  // Preserve slash-prefixed ordinary text. Never reinterpret an expanded prompt as another command.
  return { kind: builtIn ? 'built-in' : 'message', commands };
}
