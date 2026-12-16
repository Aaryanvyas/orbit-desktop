import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launcherScript, prepareSandbox, sandboxEnvironment, workspaceSid } from '../src/main/sandbox';
import { runShellCommand } from '../src/main/shell';

describe('sandbox launcher', () => {
  it('assigns stable and distinct write scopes to verified folders', () => {
    const first = workspaceSid('1:20');
    expect(workspaceSid('1:20')).toBe(first);
    expect(workspaceSid('1:21')).not.toBe(first);
    expect(workspaceSid('2:20')).not.toBe(first);
    expect(() => workspaceSid('')).toThrow('verified workspace');
    expect(() => launcherScript('')).toThrow('verified workspace');
  });

  it('restricts writes to the sandbox SID and keeps the command out of the visible script', () => {
    const sandboxSid = workspaceSid('1:20');
    const script = launcherScript(sandboxSid);
    expect(script).toContain("'" + sandboxSid + "', 'S-1-5-12', 'S-1-1-0'");
    expect(script).toContain('Remove-Item Env:ORBIT_SANDBOX_SOURCE, Env:ORBIT_SANDBOX_COMMAND');
    const env = sandboxEnvironment({ PATH: 'x' }, { temp: 'T', sid: sandboxSid }, 'ENCODED');
    expect(env).toMatchObject({ PATH: 'x', TEMP: 'T', TMP: 'T', ORBIT_SANDBOX_COMMAND: 'ENCODED' });
    expect(env.npm_config_cache).toBe(path.join('T', 'npm-cache'));
  });
});

// Runs real commands under the restricted token, so it needs Windows.
describe.runIf(process.platform === 'win32')('sandboxed commands', () => {
  let base: string;
  let outside: string;
  beforeAll(async () => {
    base = await mkdtemp(path.join(tmpdir(), 'orbit-sandbox-'));
    outside = path.join(base, 'outside');
    await mkdir(path.join(base, 'work'));
    await mkdir(outside);
    await writeFile(path.join(outside, 'keep.txt'), 'original');
  });
  afterAll(async () => { await rm(base, { recursive: true, force: true }); });

  it('writes inside the task folder and temp, reads anywhere, and cannot write outside', async () => {
    const work = path.join(base, 'work');
    const sandbox = await prepareSandbox(path.join(base, 'data'), work);
    expect(sandbox.temp).toBe(path.join(await realpath(path.join(base, 'data')), 'sandbox', 'temp', sandbox.sid));
    const target = path.join(outside, 'keep.txt');
    const command = [
      "Set-Content -Path .\\made.txt -Value 'inside'",
      "$t = [IO.Path]::GetTempFileName(); 'temp ' + $t.Contains('\\sandbox\\temp\\')",
      "'read ' + (Get-Content -LiteralPath '" + target + "')",
      "try { Set-Content -LiteralPath '" + target + "' -Value 'changed' -ErrorAction Stop; 'outside written' } catch { 'outside blocked' }",
      "try { New-Item -Path HKCU:\\Software\\OrbitSandboxProbe -ErrorAction Stop | Out-Null; 'registry written' } catch { 'registry blocked' }",
    ].join('; ');
    const result = await runShellCommand(work, command, new AbortController().signal, () => undefined, 60_000, 65_536, sandbox);
    expect(result.output).toContain('temp True');
    expect(result.output).not.toContain('CLIXML');
    expect(result.output).toContain('read original');
    expect(result.output).toContain('outside blocked');
    expect(result.output).toContain('registry blocked');
    expect(result.state).toBe('completed');
    expect(await readFile(path.join(work, 'made.txt'), 'utf8')).toContain('inside');
    expect(await readFile(target, 'utf8')).toBe('original');
  }, 90_000);

  it('passes the exit code through and can be stopped', async () => {
    const work = path.join(base, 'work');
    const sandbox = await prepareSandbox(path.join(base, 'data'), work);
    const failed = await runShellCommand(work, 'cmd /c exit 7', new AbortController().signal, () => undefined, 60_000, 65_536, sandbox);
    expect(failed).toMatchObject({ state: 'failed', exitCode: 7 });
    const controller = new AbortController();
    const run = runShellCommand(work, 'Start-Sleep -Seconds 30', controller.signal, () => undefined, 60_000, 65_536, sandbox);
    setTimeout(() => controller.abort(), 1500);
    expect((await run).state).toBe('stopped');
  }, 90_000);
});
