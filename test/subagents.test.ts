import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadSubAgents, parseSubAgent, subAgentNote } from '../src/main/subagents';
import { Workspace } from '../src/main/workspace';
import { delegateTool, validateTool } from '../src/main/tools';

const folders: string[] = [];
async function folder() {
  const created = await mkdtemp(path.join(tmpdir(), 'orbit-agents-'));
  folders.push(created);
  return created;
}
afterEach(async () => {
  while (folders.length) await rm(folders.pop()!, { recursive: true, force: true });
});

const reviewer = ['---', 'name: reviewer', 'description: Reviews a change for bugs', '---', 'Look for bugs and name the file and line.'].join('\n');

describe('sub-agent files', () => {
  it('reads the name, description and instructions', () => {
    expect(parseSubAgent('reviewer.md', reviewer, 'personal')).toEqual({
      name: 'reviewer', description: 'Reviews a change for bugs', body: 'Look for bugs and name the file and line.', source: 'personal',
    });
  });

  it('uses the file name when the name is missing, and refuses files without a description or body', () => {
    expect(parseSubAgent('Notes-Helper.md', '---\ndescription: Summarizes notes\n---\nSummarize.', 'workspace')?.name).toBe('notes-helper');
    expect(parseSubAgent('a.md', '---\nname: a\n---\nNo description here.', 'workspace')).toBeUndefined();
    expect(parseSubAgent('b.md', '---\nname: b\ndescription: Empty\n---\n', 'workspace')).toBeUndefined();
    expect(parseSubAgent('c.md', 'No frontmatter at all.', 'workspace')).toBeUndefined();
    expect(parseSubAgent('d.md', '---\nname: Bad Name!\ndescription: x\n---\nBody', 'workspace')).toBeUndefined();
  });

  it('describes the available agents for the main agent', () => {
    expect(subAgentNote([])).toBeUndefined();
    expect(subAgentNote([{ name: 'reviewer', description: 'Reviews', body: 'x', source: 'personal' }])).toContain('- reviewer: Reviews');
  });

  it('loads personal agents and project agents, and the project agent wins on a name clash', async () => {
    const data = await folder();
    const project = await folder();
    await mkdir(path.join(data, 'agents'));
    await mkdir(path.join(project, '.orbit', 'agents'), { recursive: true });
    await writeFile(path.join(data, 'agents', 'reviewer.md'), reviewer);
    await writeFile(path.join(data, 'agents', 'writer.md'), '---\ndescription: Drafts text\n---\nDraft it.');
    await writeFile(path.join(project, '.orbit', 'agents', 'reviewer.md'), '---\ndescription: Project reviewer\n---\nUse the project rules.');
    const agents = await loadSubAgents(data, await Workspace.open(project));
    const byName = Object.fromEntries(agents.map(agent => [agent.name, agent]));
    expect(byName.reviewer.description).toBe('Project reviewer');
    expect(byName.reviewer.source).toBe('workspace');
    expect(byName.writer.source).toBe('personal');
  });
});

describe('the delegate tool', () => {
  const agents = [{ name: 'reviewer', description: 'Reviews', body: 'x', source: 'personal' as const }];

  it('accepts a known agent name and a task, and refuses anything else', () => {
    const name = 'delegate';
    expect(validateTool(name, { agent: 'reviewer', task: 'Check the diff' }, [name])).toEqual({ name, params: { agent: 'reviewer', task: 'Check the diff' } });
    expect(() => validateTool(name, { agent: 'reviewer' }, [name])).toThrow('needs an agent name and a task');
    expect(() => validateTool(name, { agent: 'reviewer', task: '   ' }, [name])).toThrow('needs an agent name and a task');
  });

  it('lists the agents in the tool definition', () => {
    const tool = delegateTool(agents);
    expect(tool.description).toContain('reviewer (Reviews)');
    expect(tool.parameters).toMatchObject({ properties: { agent: { enum: ['reviewer'] } } });
  });
});
