import { randomUUID } from 'node:crypto';
import { searchConfirmation, searchInputIssue, webSearchProblem, type Connection, type Message, type ReplyUsage, type SearchReport, type SendOptions } from '../shared';
import { streamChat } from './provider';

export function checkSearch(connection: Connection, text: string, direct: boolean, options?: SendOptions) {
  const reason = webSearchProblem(connection.kind, connection.model);
  if (reason) throw new Error(reason);
  const issue = searchInputIssue(text, direct && !options?.fromQueue);
  if (issue) throw new Error(issue);
  if (!connection.webSearch || options?.searchConfirmation !== searchConfirmation(connection, text)) {
    throw new Error('Send your search question directly from this chat.');
  }
  for (const files of [options.uploads, options.workspaceFiles]) {
    if (files !== undefined && (!Array.isArray(files) || files.length)) throw new Error('Remove files before searching the web.');
  }
}

/** A single user-entered question. No chat, project, saved prompts, file reader, action parser or retries. */
export async function searchQuestion(connection: Connection, text: string, key: string | undefined,
  signal: AbortSignal, delta: (part: string) => void) {
  signal.throwIfAborted();
  const question: Message = { id: randomUUID(), role: 'user', text };
  let usage: ReplyUsage | undefined;
  let report: SearchReport = { cited: false, sources: [] };
  const result = await streamChat(connection, key, [question], signal, part => {
    if (!signal.aborted) delta(part);
  }, undefined, undefined, undefined, undefined, { change: () => {}, sources: value => { report = value; }, usage: value => { usage = value; } });
  signal.throwIfAborted();
  if (!result.content.trim()) throw new Error('The provider returned no answer. Try a different search.');
  return { text: result.content, search: report, usage, usedTokens: result.tokens };
}
