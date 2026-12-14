import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { frontMatter, mergeSkills, parseSkillFile, skillLimits, type SlashCommand } from '../src/composer';
import { personalSkills, workspaceSkills } from '../src/main/skills';
import { Workspace } from '../src/main/workspace';

const folders: string[] = [];
afterEach(async () => { await Promise.all(folders.splice(0).map(folder => rm(folder, { recursive: true, force: true }))); });
async function folder() {
  const made = await mkdtemp(path.join(tmpdir(), 'orbit-skills-edge-'));
  folders.push(made);
  return made;
}
async function skill(root: string, name: string, text: string | Buffer) {
  await mkdir(path.join(root, name), { recursive: true });
  await writeFile(path.join(root, name, 'SKILL.md'), text);
}
const prefix = (name: string) => 'Use the "' + name + '" skill for this request. Follow its instructions:\n\n';

describe('skill front matter that is malformed', () => {
  it('treats an unclosed front matter block as part of the body and keeps the folder name', () => {
    const parsed = parseSkillFile('notes', 'personal', '---\nname: other\ndescription: Never closed\nWrite the notes.');
    expect(parsed?.name).toBe('notes');
    expect(parsed?.body).toContain('name: other');
    expect(parsed?.body).toContain('Write the notes.');
  });

  it('ignores lines without a key, keys that start with a digit and stray indentation', () => {
    expect(frontMatter('just text\n1name: x\n  indented: y\n: empty key\nname: ok')).toEqual({ name: 'ok' });
  });

  it('lowercases keys and lets a later duplicate key win', () => {
    expect(frontMatter('Name: first\nNAME: second')).toEqual({ name: 'second' });
  });

  it('keeps colons inside values and strips only matching outer quotes', () => {
    expect(frontMatter('description: Step 1: read; step 2: write')).toEqual({ description: 'Step 1: read; step 2: write' });
    expect(frontMatter('a: "unbalanced\nb: \'single\'\nc: "mixed\'')).toEqual({ a: '"unbalanced', b: 'single', c: '"mixed\'' });
  });

  it('keeps line breaks for a literal block and joins a folded block, stopping at the next key', () => {
    expect(frontMatter('description: |\n  one\n  two\n\n  three\nname: x')).toEqual({ description: 'one\ntwo\nthree', name: 'x' });
    expect(frontMatter('description: >-\n  one\n  two\nlicense: MIT')).toEqual({ description: 'one two', license: 'MIT' });
    expect(frontMatter('description: >')).toEqual({ description: '' });
  });

  it('falls back to the first body line when the description is empty or blank', () => {
    expect(parseSkillFile('fmt', 'workspace', '---\ndescription: "   "\n---\nFormat the code.\nThen test.')?.description).toBe('Format the code.');
    expect(parseSkillFile('fmt', 'workspace', '---\ndescription:\n---\nFormat it.')?.description).toBe('Format it.');
  });

  it('collapses whitespace in the description and cuts it to the limit', () => {
    const long = 'word '.repeat(200);
    const parsed = parseSkillFile('long', 'personal', '---\ndescription: ' + long + '\n---\nBody');
    expect(parsed?.description.length).toBe(skillLimits.description);
    expect(parsed?.description).not.toMatch(/\s{2}/);
    expect(parseSkillFile('tabs', 'personal', '---\ndescription: a\t\tb   c\n---\nBody')?.description).toBe('a b c');
  });

  it('rejects a file that is only front matter or only whitespace', () => {
    expect(parseSkillFile('blank', 'personal', '   \n\n\t')).toBeUndefined();
    expect(parseSkillFile('front', 'personal', '---\nname: front\ndescription: x\n---')).toBeUndefined();
    expect(parseSkillFile('front', 'personal', '---\nname: front\n---\n   \n')).toBeUndefined();
  });

  it('accepts front matter written with CRLF and a byte order mark', () => {
    const parsed = parseSkillFile('crlf', 'personal', '﻿---\r\nname: win-skill\r\n---\r\nLine one\r\nLine two\r\n');
    expect(parsed?.name).toBe('win-skill');
    expect(parsed?.body).toBe(prefix('win-skill') + 'Line one\nLine two');
  });

  it('rejects declared names that break the command rules and falls back to the folder', () => {
    for (const bad of ['-lead', 'has space', 'a'.repeat(41), 'dot.name', 'slash/name', '']) {
      expect(parseSkillFile('fallback', 'personal', '---\nname: ' + bad + '\n---\nBody')?.name, bad).toBe('fallback');
    }
    expect(parseSkillFile('fallback', 'personal', '---\nname: UPPER-Case\n---\nBody')?.name).toBe('upper-case');
    expect(parseSkillFile('fallback', 'personal', '---\nname: ' + 'a'.repeat(40) + '\n---\nBody')?.name).toBe('a'.repeat(40));
  });

  it('refuses a skill when both the declared name and the folder name are invalid', () => {
    expect(parseSkillFile('Bad Folder', 'personal', '---\nname: also bad\n---\nBody')).toBeUndefined();
  });
});

describe('skill text that is unusual', () => {
  it('keeps unicode in the body and description', () => {
    const parsed = parseSkillFile('greet', 'workspace', '---\ndescription: 用中文回答 ✓\n---\nRéponds en français. Emoji: 🚀');
    expect(parsed?.description).toBe('用中文回答 ✓');
    expect(parsed?.body).toBe(prefix('greet') + 'Réponds en français. Emoji: 🚀');
  });

  it('refuses unicode folder names, since command names are ASCII only', () => {
    expect(parseSkillFile('résumé', 'personal', 'Body')).toBeUndefined();
    expect(parseSkillFile('résumé', 'personal', '---\nname: resume\n---\nBody')?.name).toBe('resume');
  });

  it('accepts a file at the length limit and refuses one character more', () => {
    const body = 'x'.repeat(skillLimits.bytes);
    expect(parseSkillFile('edge', 'personal', body)?.body).toBe(prefix('edge') + body);
    expect(parseSkillFile('edge', 'personal', body + 'x')).toBeUndefined();
  });

  it('keeps $ARGUMENTS-like markers and front matter fences later in the body untouched', () => {
    const parsed = parseSkillFile('fence', 'personal', '---\nname: fence\n---\nStart\n---\nname: inner\n---\nUse $ARGUMENTS');
    expect(parsed?.name).toBe('fence');
    expect(parsed?.body).toBe(prefix('fence') + 'Start\n---\nname: inner\n---\nUse $ARGUMENTS');
  });
});

describe('merging skills with duplicate names', () => {
  const make = (name: string, source: SlashCommand['source'], description: string = source): SlashCommand => ({ name, source, skill: true, description, body: name });

  it('keeps the last personal skill when two share a name, and a project skill over both', () => {
    const merged = mergeSkills([], [make('dup', 'personal', 'first'), make('dup', 'personal', 'second')], []);
    expect(merged).toHaveLength(1);
    expect(merged[0].description).toBe('second');
    const withProject = mergeSkills([], [make('dup', 'personal', 'first')], [make('dup', 'workspace', 'project'), make('dup', 'workspace', 'project-2')]);
    expect(withProject.map(item => item.description)).toEqual(['project-2']);
  });

  it('never lets a skill shadow a built-in command', () => {
    const merged = mergeSkills([], [make('compact', 'personal'), make('help', 'personal')], [make('clear', 'workspace')]);
    expect(merged).toEqual([]);
  });

  it('sorts commands and skills together by name', () => {
    const merged = mergeSkills([{ name: 'm-cmd', source: 'workspace', description: 'c', body: 'b' }], [make('z-skill', 'personal')], [make('a-skill', 'workspace')]);
    expect(merged.map(item => item.name)).toEqual(['a-skill', 'm-cmd', 'z-skill']);
  });
});

describe('loading skills from disk', () => {
  it('returns nothing when the skills folder is missing or is a file', async () => {
    const data = await folder();
    expect(await personalSkills(data)).toEqual([]);
    await writeFile(path.join(data, 'skills'), 'not a folder');
    expect(await personalSkills(data)).toEqual([]);
  });

  it('loads two folders that declare the same name, leaving the choice to the merge', async () => {
    const data = await folder();
    await skill(path.join(data, 'skills'), 'one', '---\nname: same\n---\nFirst.');
    await skill(path.join(data, 'skills'), 'two', '---\nname: same\n---\nSecond.');
    const found = await personalSkills(data);
    expect(found.map(item => item.name)).toEqual(['same', 'same']);
    expect(mergeSkills([], found, [])).toHaveLength(1);
  });

  it('reads unicode skill text from disk and skips a SKILL.md larger than the byte limit', async () => {
    const data = await folder();
    await skill(path.join(data, 'skills'), 'unicode', '---\ndescription: 日本語のスキル\n---\n手順に従ってください。');
    // Fewer characters than the limit, but more bytes, so the size check on disk refuses it.
    await skill(path.join(data, 'skills'), 'wide', '界'.repeat(Math.ceil(skillLimits.bytes / 3) + 10));
    const found = await personalSkills(data);
    expect(found.map(item => item.name)).toEqual(['unicode']);
    expect(found[0].description).toBe('日本語のスキル');
  });

  it('skips folders past the folder limit', async () => {
    const data = await folder();
    const root = path.join(data, 'skills');
    for (let index = 0; index < skillLimits.folders + 5; index++) await skill(root, 's' + String(index).padStart(3, '0'), 'Body ' + index);
    expect((await personalSkills(data)).length).toBeLessThanOrEqual(skillLimits.folders);
  });

  it('leaves out a project skill that is binary or not UTF-8', async () => {
    const project = await folder();
    const root = path.join(project, '.orbit', 'skills');
    await skill(root, 'binary', Buffer.from([0x41, 0x00, 0x42]));
    await skill(root, 'latin', Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    await skill(root, 'good', 'Do the thing.');
    const scope = await Workspace.open(project);
    expect((await workspaceSkills(scope)).map(item => item.name)).toEqual(['good']);
  });

  it('returns nothing when the project has no skills folder', async () => {
    const scope = await Workspace.open(await folder());
    expect(await workspaceSkills(scope)).toEqual([]);
  });
});
