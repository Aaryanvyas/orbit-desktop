import type { ChatNode, ChatTree, Message, ToolStep } from './shared';
import { activePath } from './tree';

/** What a rewind puts back: the conversation, the workspace files, or both. */
export type RewindScope = 'chat' | 'files' | 'both';
export const rewindScopes: readonly RewindScope[] = ['chat', 'files', 'both'];

export function isRewindScope(value: unknown): value is RewindScope {
  return typeof value === 'string' && (rewindScopes as readonly string[]).includes(value);
}

function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The latest user message on a conversation path. Steps remember it so a rewind can place them. */
export function currentTurn(messages: readonly Message[]): string | undefined {
  return [...messages].reverse().find(message => message.role === 'user' && !message.displayOnly)?.id;
}

/** True when `id` is `ancestor` or sits somewhere below it in the tree. */
function within(tree: ChatTree, id: string, ancestor: string) {
  const seen = new Set<string>();
  let current: ChatNode | undefined = own(tree.nodes, id);
  while (current && !seen.has(current.id)) {
    if (current.id === ancestor) return true;
    seen.add(current.id);
    current = current.parentId === null ? undefined : own(tree.nodes, current.parentId);
  }
  return false;
}

/** The message a step belongs to: its recorded turn, or for older steps the tool result that answered it. */
function stepAnchor(tree: ChatTree, step: ToolStep): string | undefined {
  if (step.turn && own(tree.nodes, step.turn)) return step.turn;
  if (!step.callId) return undefined;
  return Object.values(tree.nodes).find(node => node.role === 'tool' && node.toolId === step.callId)?.id;
}

/**
 * The file checkpoints to undo when rewinding to just before `messageId`, newest first.
 * Steps are kept in the order they ran, so everything from the first step made for this
 * message (or a reply below it, on any version) onwards happened after it was sent.
 */
export function rewindCheckpoints(tree: ChatTree, steps: readonly ToolStep[], messageId: string): string[] {
  if (!own(tree.nodes, messageId)) return [];
  const start = steps.findIndex(step => {
    const anchor = stepAnchor(tree, step);
    return anchor !== undefined && within(tree, anchor, messageId);
  });
  if (start < 0) return [];
  return steps.slice(start).filter(step => step.checkpoint).map(step => step.id).reverse();
}

/** Messages a chat rewind to `messageId` removes from view: the message and everything after it. */
export function rewoundMessages(tree: ChatTree, messageId: string): ChatNode[] {
  const path = activePath(tree);
  const index = path.findIndex(message => message.id === messageId);
  return index < 0 ? [] : path.slice(index);
}

/**
 * Ends the conversation just before a user message. The dropped turns stay in the tree as an
 * earlier version, so the next message you send sits beside them rather than replacing them.
 */
export function rewindChat(tree: ChatTree, messageId: string): { tree: ChatTree; text: string } {
  const message = activePath(tree).find(item => item.id === messageId);
  if (!message || message.role !== 'user') throw new Error('Choose one of your messages in this chat.');
  const active = { ...tree.active };
  delete active[message.parentId ?? ''];
  return { tree: { ...tree, active }, text: message.text };
}

/** Why a rewind can't run right now, or undefined when it can. */
export function rewindBlocked(input: { streaming: boolean; steps?: readonly ToolStep[] }): string | undefined {
  if (input.streaming) return 'Wait for the reply to finish, or stop it, before rewinding.';
  if (input.steps?.some(step => step.status === 'pending' || step.status === 'running')) return 'Finish the pending review before rewinding.';
  return undefined;
}

/** The sentence shown before a rewind is applied. `messages` counts this message and those after it. */
export function rewindSummary(scope: RewindScope, messages: number, checkpoints: number) {
  const after = Math.max(0, messages - 1);
  const chat = (after ? 'Remove this message and the ' + after + (after === 1 ? ' message' : ' messages') + ' after it.' : 'Remove this message.')
    + ' Its text goes back in the composer.';
  const files = 'Review a restore of ' + checkpoints + ' file checkpoint' + (checkpoints === 1 ? '' : 's') + ' made after this message, newest first.';
  return scope === 'chat' ? chat : scope === 'files' ? files : chat + ' ' + files;
}
