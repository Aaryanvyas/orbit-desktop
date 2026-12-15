import { createHash, randomUUID } from 'node:crypto';
import type { ToolName, WorkspaceChange } from '../../shared';
import type { FleetApproval, FleetAutonomy, FleetTask } from '../../fleet-types';
import { reviewCommand, runApprovedCommand } from '../command';
import { applyChanges, previewWrite } from '../journal';
import { reviewShellCommand, runShellCommand, outputForModel } from '../shell';
import { prepareSandbox } from '../sandbox';
import { parseTool } from '../tools';
import { requiresReview, Workspace } from '../workspace';
import type { TurnOutcome } from './fleet';

/** Tools a fleet task may use. General shell commands always require separate review. */
export const fleetTools: ToolName[] = ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'ask_user', 'finish'];

export const fleetToolRules = [
  'You can read and change files in the owner\'s workspace folder. To use a tool, reply with exactly one orbit-tool block and nothing after it:',
  '```orbit-tool',
  '{"name": "read_file", "arguments": {"path": "src/index.ts"}}',
  '```',
  'Tools: list_files (path optional), read_file (path, start and end optional line numbers), search_files (pattern, path optional),',
  'edit_file (path, find, replace; find must match exactly once), write_file (path, text: the complete new file),',
  'run_command (command: one short command such as a build, test or git status), ask_user (question), finish (summary).',
  'Wait for each tool result before you continue. Changes may wait for the owner\'s approval first.',
  'When the goal is complete, use finish. Never ask for credentials.',
].join('\n');

export interface StepContext {
  task: FleetTask;
  /** The model's reply for this turn. */
  text: string;
  calls?: import('../../shared').ToolCall[];
  /** Folder where checkpoints for applied changes are kept. */
  userData: string;
  signal: AbortSignal;
}

export interface StepOutcome extends TurnOutcome {
  /** Replaces the stored reply text, for example to add the finish marker. */
  text?: string;
}

const describeError = (error: unknown) => error instanceof Error ? error.message.slice(0, 500) : 'The step failed.';
function changeDetail(change: WorkspaceChange) {
  return ['Before', change.before ?? '(new file)', '', 'After', change.after ?? '(removed)'].join('\n');
}

/** Runs the single tool call in a turn's reply. Reads run now; changes and commands wait unless the task is automatic. */
export async function runStep(context: StepContext): Promise<StepOutcome> {
  const { task } = context;
  if (!task.workspace) return {};
  let call: ReturnType<typeof parseTool>;
  try {
    call = parseTool(context.text, context.calls ?? [], fleetTools);
  } catch (error) {
    return { toolResult: 'Your tool call could not be used: ' + describeError(error) };
  }
  if (!call) return {};
  const params = call.params;
  try {
    const workspace = await Workspace.open(task.workspace, task.workspaceId);
    switch (call.name) {
      case 'list_files': {
        const items = await workspace.list(String(params.path ?? '.'), 200, true);
        return { toolResult: items.map(item => (item.kind === 'folder' ? 'folder ' : 'file   ') + item.path).join('\n') || 'No discoverable files.' };
      }
      case 'read_file': {
        const text = await workspace.lines(String(params.path), params.start as number | undefined, params.end as number | undefined);
        return { toolResult: text || 'No lines in this range.' };
      }
      case 'search_files':
        return { toolResult: await workspace.search(String(params.pattern), String(params.path ?? '.')) };
      case 'ask_user':
        return { question: String(params.question) };
      case 'finish':
        return { text: String(params.summary) + '\nSTATUS: DONE' };
      case 'write_file':
      case 'edit_file': {
        const change = await preview(workspace, call.name, params);
        const summary = (call.name === 'write_file' ? 'Write ' : 'Edit ') + String(params.path);
        if (task.autonomy === 'auto' && !requiresReview(change.path)) {
          context.signal.throwIfAborted();
          await apply(workspace, context.userData, task.id, [change]);
          return { toolResult: 'Updated ' + String(params.path) + '.' };
        }
        return { approval: approvalFor(call.name, summary, change, params), toolResult: undefined };
      }
      case 'run_command': {
        const command = String(params.command);
        const review = reviewCommand(command);
        if (!review.command) {
          const shell = reviewShellCommand(command, workspace.directory);
          if (shell.blocked || shell.risks?.length) return { toolResult: 'Fleet cannot run that command. ' + (shell.blocked || shell.risks?.join('. ')) };
          return { approval: { id: randomUUID(), kind: 'run_command', summary: 'Review a PowerShell command',
            detail: command, params: { command }, requestedAt: Date.now() } };
        }
        if (task.autonomy !== 'auto') {
          return { approval: { id: randomUUID(), kind: 'run_command', summary: 'Run a command', detail: command.slice(0, 800), params, requestedAt: Date.now() } };
        }
        const result = await runApprovedCommand(workspace, review.command, context.signal, () => undefined);
        return { toolResult: 'Command ' + result.state + '.\n' + (result.output || '(No output)') + (result.truncated ? '\n[Output capped]' : '') };
      }
      default:
        return { toolResult: 'That tool is not available to Fleet.' };
    }
  } catch (error) {
    return { toolResult: 'The tool could not run: ' + describeError(error) };
  }
}

/** Carries out a step the owner approved. The result goes back to the model. */
export async function executeApproval(task: FleetTask, approval: FleetApproval, userData: string, signal: AbortSignal, sandboxed = false): Promise<string> {
  if (!task.workspace) throw new Error('This task has no workspace.');
  const workspace = await Workspace.open(task.workspace, task.workspaceId);
  signal.throwIfAborted();
  if (approval.kind === 'run_command') {
    if (approval.detail !== approval.params.command) throw new Error('This command needs a new review.');
    const review = reviewCommand(String(approval.params.command));
    if (!review.command) {
      const command = String(approval.params.command);
      const shell = reviewShellCommand(command, workspace.directory);
      if (command !== approval.detail || shell.blocked || shell.risks?.length) throw new Error('This command needs a new review.');
      const sandbox = sandboxed ? await prepareSandbox(userData, workspace.directory) : undefined;
      const result = await runShellCommand(workspace.directory, command, signal, () => {}, undefined, undefined, sandbox);
      return 'Command ' + result.state + '.\n' + outputForModel(result.output);
    }
    const result = await runApprovedCommand(workspace, review.command, signal, () => undefined);
    return 'Command ' + result.state + '.\n' + (result.output || '(No output)') + (result.truncated ? '\n[Output capped]' : '');
  }
  const change = await preview(workspace, approval.kind, approval.params);
  if (approval.digest !== changeDigest(change) || approval.detail !== changeDetail(change)) throw new Error('The file changed after review. Request a new preview.');
  signal.throwIfAborted();
  await apply(workspace, userData, task.id, [change]);
  return 'Updated ' + String(approval.params.path) + '.';
}

async function preview(workspace: Workspace, kind: 'write_file' | 'edit_file', params: Record<string, string | number>) {
  if (kind === 'edit_file') return previewWrite(workspace, String(params.path), String(params.replace), String(params.find));
  return previewWrite(workspace, String(params.path), String(params.text));
}

async function apply(workspace: Workspace, userData: string, taskId: string, changes: WorkspaceChange[]) {
  await applyChanges(workspace, userData, taskId, randomUUID(), changes);
}

function changeDigest(change: WorkspaceChange) {
  return createHash('sha256').update(JSON.stringify([change.path, change.before, change.after])).digest('hex');
}

function approvalFor(kind: 'write_file' | 'edit_file', summary: string, change: WorkspaceChange, params: Record<string, string | number>): FleetApproval {
  return { id: randomUUID(), kind, summary, detail: changeDetail(change), digest: changeDigest(change), params, requestedAt: Date.now() };
}

/** Autonomy values are checked here so a malformed stored value never enables automatic changes. */
export function autonomyOf(value: unknown): FleetAutonomy {
  return value === 'auto' ? 'auto' : 'review';
}
