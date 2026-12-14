import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { permissionFor } from '../src/preferences';
import { skillNote, skillText, skillTool, taskSkills } from '../src/main/skills';
import { parseTool, toolDefinitions } from '../src/main/tools';
import { Workspace } from '../src/main/workspace';

const folders: string[] = [];
afterEach(async () => { await Promise.all(folders.splice(0).map(folder => rm(folder, { recursive: true, force: true }))); });
async function folder() {
  const made = await mkdtemp(path.join(tmpdir(), 'orbit-auto-skills-'));
  folders.push(made);
  return made;
}
async function skill(root: string, name: string, text: string) {
  await mkdir(path.join(root, name), { recursive: true });
  await writeFile(path.join(root, name, 'SKILL.md'), text);
}

it('offers personal and project skills, with the project copy winning', async () => {
  const data = await folder(), project = await folder();
  await skill(path.join(data, 'skills'), 'notes', '---\ndescription: Personal notes style\n---\nWrite short notes.');
  await skill(path.join(data, 'skills'), 'tidy', '---\ndescription: Tidy a folder\n---\nSort the files.');
  await skill(path.join(project, '.orbit', 'skills'), 'notes', '---\ndescription: Project notes style\n---\nUse the project template.');
  // A built-in command keeps its name, so a skill called compact is never offered.
  await skill(path.join(data, 'skills'), 'compact', 'Shadow the built-in.');
  const skills = await taskSkills(data, await Workspace.open(project));
  expect(skills.map(item => [item.name, item.description])).toEqual([['notes', 'Project notes style'], ['tidy', 'Tidy a folder']]);
  expect(skillText(skills, 'notes')).toMatch(/Use the project template\.$/);
  expect(() => skillText(skills, 'missing')).toThrow('That skill is not set up.');
  expect(skillNote(skills)).toContain('- tidy: Tidy a folder');
  expect(skillNote([])).toBeUndefined();
  expect(await taskSkills(await folder())).toEqual([]);
});

it('accepts only a skill name as the use_skill argument', () => {
  const tool = skillTool([{ name: 'tidy', description: 'Tidy', source: 'personal', skill: true, body: 'Sort.' }]);
  expect(tool.parameters).toMatchObject({ required: ['name'], properties: { name: { enum: ['tidy'] } } });
  expect(toolDefinitions('act', 4, [tool]).some(item => item.function.name === 'use_skill')).toBe(true);
  const call = (args: unknown) => parseTool('', [{ id: 'a', name: 'use_skill', arguments: JSON.stringify(args) }], ['read_file', 'use_skill']);
  expect(call({ name: 'tidy' })).toMatchObject({ name: 'use_skill', params: { name: 'tidy' }, callId: 'a' });
  expect(() => call({ name: 'tidy', path: 'x' })).toThrow('needs a skill name');
  expect(() => call({})).toThrow('needs a skill name');
  // Not offered means not accepted.
  expect(() => parseTool('', [{ id: 'a', name: 'use_skill', arguments: '{"name":"tidy"}' }], ['read_file'])).toThrow('Unknown or unavailable tool');
});

it('lets the model read skills unless the task denies it', () => {
  expect(permissionFor(undefined, 'use_skill')).toBe('allow');
  expect(permissionFor({ policy: { use_skill: 'deny' } }, 'use_skill')).toBe('deny');
});
