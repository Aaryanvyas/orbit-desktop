import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Connection, ToolStep } from '../shared';
import type { Workspace } from './workspace';

/**
 * Sub-agents are Markdown files with a small frontmatter block:
 *
 *   ---
 *   name: reviewer
 *   description: Reviews a change for bugs
 *   ---
 *   Instructions for the sub-agent.
 *
 * A sub-agent answers one task as a plain model call. It has no tools, so it cannot change files,
 * run commands or read the workspace by itself. The main agent passes it the context it needs.
 */

export interface SubAgent {
  name: string;
  description: string;
  body: string;
  source: 'personal' | 'workspace';
}

// Nothing persisted in history can start a delegated request. Approval consumes
// the original agent, prompt and model exactly once. Keys stay in protected storage.
const pending = new WeakMap<ToolStep, { agent: SubAgent; connection: Connection; task: string }>();

export function stageDelegation(step: ToolStep, agent: SubAgent, connection: Connection) {
  if (step.name !== 'delegate' || step.params.agent !== agent.name || typeof step.params.task !== 'string') {
    throw new Error('Choose a configured sub-agent to ask.');
  }
  step.params.model = connection.model;
  step.params.provider = connection.name;
  pending.set(step, { agent: { ...agent }, connection: { ...connection }, task: step.params.task });
}

export function consumeDelegation(step: ToolStep) {
  const request = pending.get(step);
  pending.delete(step);
  if (!request || request.task !== step.params.task || request.agent.name !== step.params.agent ||
      request.connection.model !== step.params.model || request.connection.name !== step.params.provider) {
    throw new Error('This request changed. Ask the sub-agent again.');
  }
  return request;
}

export const subAgentFolder = '.orbit/agents';
export const subAgentLimit = 16;
export const subAgentBytes = 24_000;
export const subAgentTaskLimit = 20_000;
export const subAgentAnswerLimit = 20_000;

const namePattern = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Reads one sub-agent file. Returns undefined when the file is not a valid sub-agent. */
export function parseSubAgent(fileName: string, text: string, source: SubAgent['source']): SubAgent | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^﻿/, ''));
  if (!match) return undefined;
  const fields: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator > 0) fields[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim().replace(/^["']|["']$/g, '');
  }
  const name = (fields.name ?? path.basename(fileName, path.extname(fileName))).toLowerCase();
  const description = (fields.description ?? '').slice(0, 300);
  const body = match[2].trim();
  if (!namePattern.test(name) || !description || !body) return undefined;
  return { name, description, body: body.slice(0, subAgentBytes), source };
}

/** Sub-agents from the owner's folder and the project folder. A project agent wins over a personal one with the same name. */
export async function loadSubAgents(dataFolder: string, scope?: Workspace): Promise<SubAgent[]> {
  const found = new Map<string, SubAgent>();
  for (const agent of await personalAgents(path.join(dataFolder, 'agents'))) found.set(agent.name, agent);
  if (scope) {
    let entries: { path: string; kind: string }[] = [];
    try { entries = await scope.list(subAgentFolder, subAgentLimit); } catch { entries = []; }
    for (const entry of entries) {
      if (entry.kind !== 'file' || !entry.path.toLowerCase().endsWith('.md')) continue;
      try {
        const agent = parseSubAgent(path.basename(entry.path), await scope.text(entry.path, subAgentBytes), 'workspace');
        if (agent) found.set(agent.name, agent);
      } catch { /* A blocked or oversized file is left out. */ }
    }
  }
  return [...found.values()].slice(0, subAgentLimit);
}

async function personalAgents(folder: string): Promise<SubAgent[]> {
  let names: string[];
  try { names = (await readdir(folder)).filter(name => name.toLowerCase().endsWith('.md')).slice(0, subAgentLimit); }
  catch { return []; }
  const found: SubAgent[] = [];
  for (const name of names) {
    try {
      const location = path.join(folder, name);
      const stat = await lstat(location);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > subAgentBytes) continue;
      const agent = parseSubAgent(name, await readFile(location, 'utf8'), 'personal');
      if (agent) found.push(agent);
    } catch { /* An unreadable file is left out. */ }
  }
  return found;
}

/** The part of the system prompt that tells the main agent which sub-agents exist. */
export function subAgentNote(agents: readonly SubAgent[]) {
  if (!agents.length) return undefined;
  const list = agents.map(agent => `- ${agent.name}: ${agent.description}`).join('\n');
  return `Sub-agents you can hand a task to with the delegate tool. Each one answers as a plain model call with no tools, so give it all the context it needs:\n${list}`;
}
