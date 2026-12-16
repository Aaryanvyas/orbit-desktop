import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Workspace } from './workspace';

/**
 * Task commands run under a write-restricted Windows token. Reads and network work as usual, but a write
 * succeeds only where Orbit's sandbox SID is also allowed: the task folder, Orbit's sandbox temp folder,
 * and the few places Windows opens to everyone. The user's other files, the registry and other programs'
 * folders stay read-only to the command and anything it starts. No administrator rights or drivers are needed.
 */
/** Derive the scope from the volume and directory identity, not a reusable folder name. */
export function workspaceSid(id: string) {
  if (!/^\d+:\d+$/.test(id)) throw new Error('Choose a verified workspace.');
  const scope = createHash('sha256').update('orbit-workspace-v1:' + id).digest();
  return 'S-1-5-21-' + [0, 4, 8].map(n => scope.readUInt32LE(n)).join('-') + '-3389';
}

export interface CommandSandbox { temp: string; sid: string }

/** The launcher, compiled by PowerShell each time. It starts one process with the restricted token and returns its exit code. */
export const launcherSource = String.raw`
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class OrbitSandbox {
  [StructLayout(LayoutKind.Sequential)] struct SidAndAttributes { public IntPtr Sid; public uint Attributes; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct StartupInfo {
    public int cb; public string reserved, desktop, title;
    public int x, y, width, height, columns, rows, fill, flags; public short show, reserved2size;
    public IntPtr reserved2, stdin, stdout, stderr; }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr process, thread; public int processId, threadId; }
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool CreateRestrictedToken(IntPtr token, uint flags, uint disableCount, IntPtr disable, uint deleteCount, IntPtr delete, uint restrictCount, SidAndAttributes[] restrict, out IntPtr result);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool ConvertStringSidToSid(string sid, out IntPtr result);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool ConvertSidToStringSid(IntPtr sid, out string text);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetTokenInformation(IntPtr token, int kind, IntPtr info, int length, out int needed);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool SetTokenInformation(IntPtr token, int kind, ref IntPtr info, int length);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string sddl, int revision, out IntPtr descriptor, IntPtr size);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetSecurityDescriptorDacl(IntPtr descriptor, out bool present, out IntPtr dacl, out bool defaulted);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessAsUser(IntPtr token, string application, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInfo info);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr handle, out uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

  static Exception Failed(string step) { return new Exception(step + ": " + new Win32Exception().Message); }

  // The logon SID guards the window station and desktop. A write-restricted process needs it to start.
  static IntPtr LogonSid(IntPtr token) {
    int needed; GetTokenInformation(token, 2, IntPtr.Zero, 0, out needed);
    IntPtr buffer = Marshal.AllocHGlobal(needed);
    if (!GetTokenInformation(token, 2, buffer, needed, out needed)) throw Failed("Token groups");
    int count = Marshal.ReadInt32(buffer), size = Marshal.SizeOf(typeof(SidAndAttributes));
    for (int i = 0; i < count; i++) {
      var group = (SidAndAttributes)Marshal.PtrToStructure(new IntPtr(buffer.ToInt64() + IntPtr.Size + i * size), typeof(SidAndAttributes));
      if ((group.Attributes & 0xC0000000) == 0xC0000000) return group.Sid;
    }
    throw new Exception("This Windows session has no logon SID.");
  }

  public static int Run(string application, string commandLine, string directory, string[] sids) {
    IntPtr token, restricted, descriptor, dacl; bool present, defaulted;
    // TOKEN_ASSIGN_PRIMARY | TOKEN_DUPLICATE | TOKEN_QUERY | TOKEN_ADJUST_DEFAULT
    if (!OpenProcessToken(GetCurrentProcess(), 0x0001 | 0x0002 | 0x0008 | 0x0080, out token)) throw Failed("Open token");
    var restrict = new SidAndAttributes[sids.Length + 1];
    for (int i = 0; i < sids.Length; i++) if (!ConvertStringSidToSid(sids[i], out restrict[i].Sid)) throw Failed("SID");
    restrict[sids.Length].Sid = LogonSid(token);
    string logon; ConvertSidToStringSid(restrict[sids.Length].Sid, out logon);
    // DISABLE_MAX_PRIVILEGE | WRITE_RESTRICTED
    if (!CreateRestrictedToken(token, 0x1 | 0x8, 0, IntPtr.Zero, 0, IntPtr.Zero, (uint)restrict.Length, restrict, out restricted)) throw Failed("Restrict token");
    // Objects the process creates, including its own process, must also be writable through the restricting SIDs.
    string sddl = "D:(A;;GA;;;SY)(A;;GA;;;" + System.Security.Principal.WindowsIdentity.GetCurrent().User.Value + ")(A;;GA;;;" + logon + ")";
    foreach (var sid in sids) sddl += "(A;;GA;;;" + sid + ")";
    if (!ConvertStringSecurityDescriptorToSecurityDescriptor(sddl, 1, out descriptor, IntPtr.Zero)) throw Failed("Default access");
    GetSecurityDescriptorDacl(descriptor, out present, out dacl, out defaulted);
    if (!SetTokenInformation(restricted, 6, ref dacl, IntPtr.Size)) throw Failed("Default access");
    var startup = new StartupInfo();
    startup.cb = Marshal.SizeOf(startup);
    startup.flags = 0x100 | 0x1; // STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW
    startup.stdin = GetStdHandle(-10); startup.stdout = GetStdHandle(-11); startup.stderr = GetStdHandle(-12);
    ProcessInfo info;
    // CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT
    if (!CreateProcessAsUser(restricted, application, new StringBuilder(commandLine), IntPtr.Zero, IntPtr.Zero, true, 0x08000000 | 0x400, IntPtr.Zero, directory, ref startup, out info)) throw Failed("Start");
    WaitForSingleObject(info.process, 0xFFFFFFFF);
    uint code; GetExitCodeProcess(info.process, out code);
    CloseHandle(info.thread); CloseHandle(info.process); CloseHandle(restricted); CloseHandle(token);
    return (int)code;
  }
}`;

/** Runs in a normal PowerShell. It starts the real command, passed in ORBIT_SANDBOX_COMMAND, under the restricted token. */
export function launcherScript(scope: string) {
  if (!/^S-1-5-21-(?:\d{1,10}-){3}3389$/.test(scope)) throw new Error('Choose a verified workspace.');
  const restrictingSids = [scope, 'S-1-5-12', 'S-1-1-0'];
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    'try {',
    '  Add-Type -TypeDefinition $env:ORBIT_SANDBOX_SOURCE',
    '  $inner = $env:ORBIT_SANDBOX_COMMAND',
    '  Remove-Item Env:ORBIT_SANDBOX_SOURCE, Env:ORBIT_SANDBOX_COMMAND',
    "  $ps = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
    "  $code = [OrbitSandbox]::Run($ps, '\"' + $ps + '\" -NoLogo -NoProfile -NonInteractive -EncodedCommand ' + $inner, (Get-Location).ProviderPath, @(" +
      restrictingSids.map(sid => "'" + sid + "'").join(', ') + '))',
    '} catch {',
    "  [Console]::Error.WriteLine('Orbit could not start the command sandbox: ' + $_.Exception.Message)",
    '  exit 1',
    '}',
    'exit $code',
  ].join('\n');
}

/** Environment for a sandboxed command: temp files and the npm and pip caches go to Orbit's sandbox folder. */
export function sandboxEnvironment(base: Record<string, string>, sandbox: CommandSandbox, encodedCommand: string) {
  return { ...base, TEMP: sandbox.temp, TMP: sandbox.temp, npm_config_cache: path.join(sandbox.temp, 'npm-cache'),
    PIP_CACHE_DIR: path.join(sandbox.temp, 'pip-cache'), ORBIT_SANDBOX_SOURCE: launcherSource, ORBIT_SANDBOX_COMMAND: encodedCommand };
}

const grantScript = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  'try {',
  "$sid = New-Object Security.Principal.SecurityIdentifier $env:ORBIT_SANDBOX_SCOPE",
  "foreach ($folder in ($env:ORBIT_GRANT -split \"`n\")) {",
  '  $acl = Get-Acl -LiteralPath $folder',
  '  $granted = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | Where-Object {',
  "    $_.IdentityReference -eq $sid -and $_.AccessControlType -eq 'Allow' -and ($_.FileSystemRights -band [Security.AccessControl.FileSystemRights]::Modify) -eq [Security.AccessControl.FileSystemRights]::Modify -and" +
    " $_.InheritanceFlags -eq 'ContainerInherit, ObjectInherit' }",
  '  if (-not $granted) {',
  "    $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid, 'Modify, Synchronize', 'ContainerInherit, ObjectInherit', 'None', 'Allow')))",
  '    Set-Acl -LiteralPath $folder -AclObject $acl',
  '  }',
  '}',
  '} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }',
].join('\n');

const granted = new Set<string>();

/** Lets sandboxed commands write in these folders by adding one access rule for Orbit's sandbox SID. */
async function grantSandbox(folders: readonly string[], sid: string) {
  if (folders.some(folder => !path.isAbsolute(folder) || /[\r\n\0]/.test(folder))) throw new Error('Choose a local task folder.');
  const key = (folder: string) => sid + ':' + folder.toLowerCase();
  const missing = folders.map(folder => path.resolve(folder)).filter(folder => !granted.has(key(folder)));
  if (!missing.length) return;
  const root = process.env.SystemRoot ?? 'C:\\Windows';
  const executable = path.win32.resolve(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const encoded = Buffer.from(grantScript, 'utf16le').toString('base64');
  await new Promise<void>((done, fail) => {
    const child = spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
      env: { SystemRoot: root, WINDIR: root, PATH: path.win32.resolve(root, 'System32'), ORBIT_GRANT: missing.join('\n'), ORBIT_SANDBOX_SCOPE: sid },
    });
    child.stderr.on('error', () => fail(new Error('Could not read the sandbox status.')));
    child.stderr.resume();
    child.once('error', () => fail(new Error('Windows PowerShell could not start.')));
    child.once('close', code => code === 0 ? done() : fail(new Error('Orbit could not let the sandbox write in the task folder.')));
  });
  for (const folder of missing) granted.add(key(folder));
}

/** Makes Orbit's sandbox temp folder and lets sandboxed commands write there and in the task folder. */
export async function prepareSandbox(dataFolder: string, directory: string, expectedId?: string): Promise<CommandSandbox> {
  const workspace = await Workspace.open(directory, expectedId);
  const sid = workspaceSid(workspace.id);
  // Windows may expose the app data root by its short name. Resolve that
  // trusted root once, then require a direct path for every scratch component.
  await mkdir(dataFolder, { recursive: true });
  const data = await Workspace.open(dataFolder);
  const temp = path.join(data.directory, 'sandbox', 'temp', sid);
  await mkdir(temp, { recursive: true });
  const scratch = await Workspace.open(temp);
  if (path.relative(temp, scratch.directory)) throw new Error('Choose a local temporary folder.');
  await grantSandbox([temp, workspace.directory], sid);
  await Workspace.open(directory, workspace.id);
  await Workspace.open(dataFolder, data.id);
  await Workspace.open(temp, scratch.id);
  return { temp, sid };
}
