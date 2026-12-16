import { describe, expect, it } from 'vitest';
import { actPlan, stillCurrentPlan, taskHookTrust, taskToolInMode } from '../src/main/task-policy';
import type { Thread, ToolStep } from '../src/shared';

function plan(): Thread {
  return { id: 'task', title: 'Test plan', mode: 'plan', updated: 0, workspace: 'project', workspaceId: '1:2',
    options: { trusted: 'approved' }, messages: [{ id: 'reply', role: 'assistant', text: '1. Read the notes.', status: 'done' }] };
}

describe('task dispatch policy', () => {
  it('keeps project hooks off in Plan and Chat without removing the approval for Act', () => {
    const thread = plan();
    expect(taskHookTrust(thread)).toBeUndefined();
    expect(taskHookTrust({ ...thread, mode: 'chat' })).toBeUndefined();
    expect(taskHookTrust({ ...thread, mode: 'act' })).toBe('approved');
    expect(taskHookTrust({ mode: 'act' })).toBeUndefined();
  });

  it('rechecks the mode for queued work, even when a step was previously reviewed', () => {
    const effects: ToolStep['name'][] = ['write_file', 'edit_file', 'run_command', 'restore', 'browse_page',
      'browser_action', 'drive_app'];
    for (const tool of effects) {
      expect(taskToolInMode('plan', tool)).toBe(false);
      expect(taskToolInMode('chat', tool)).toBe(false);
      expect(taskToolInMode('act', tool)).toBe(true);
    }
    for (const tool of ['list_files', 'read_file', 'search_files', 'update_todos', 'delegate', 'use_skill'] as const) {
      expect(taskToolInMode('plan', tool)).toBe(true);
      expect(taskToolInMode('chat', tool)).toBe(false);
    }
  });

  it('rejects a replaced reply even if its words are identical', () => {
    const thread = plan();
    const reviewed = actPlan(thread)!;
    expect(stillCurrentPlan(thread, reviewed)).toBe(true);
    thread.messages = [{ ...thread.messages[0], id: 'new-reply' }];
    expect(stillCurrentPlan(thread, reviewed)).toBe(false);
  });

  it('requires a verified folder and invalidates approval if the folder or controls change', () => {
    const thread = plan();
    const reviewed = actPlan(thread)!;
    expect(stillCurrentPlan({ ...thread, workspaceId: '1:3' }, reviewed)).toBe(false);
    expect(stillCurrentPlan({ ...thread, options: { ...thread.options, plan: 'different' } }, reviewed)).toBe(false);
    expect(actPlan({ ...thread, workspaceId: undefined })).toBeUndefined();
  });
});
