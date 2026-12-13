import { stopCommandTree } from '../shell';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * A small client for the Model Context Protocol over stdio: newline-delimited JSON-RPC 2.0
 * with a server process started by Orbit. Only the parts Orbit needs are implemented:
 * the initialize handshake, listing tools, and calling a tool.
 */

export const mcpProtocolVersion = '2024-11-05';

export interface McpServerConfig {
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolResult {
  text: string;
  isError: boolean;
}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

const nameLimit = /^[a-zA-Z0-9_-]{1,40}$/;
const maxServers = 16;
const maxArgs = 40;
const maxLine = 1_000_000;
const maxTools = 200;

/** Read the user's MCP server list. Anything that does not fit the shape is dropped with a reason. */
export function parseMcpConfig(text: string): { servers: McpServerConfig[]; problems: string[] } {
  if (text.length > 256000) return { servers: [], problems: ['MCP settings exceed the size limit.'] };
  const problems: string[] = [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { servers: [], problems: ['The MCP settings file is not valid JSON.'] };
  }
  const entries = value && typeof value === 'object' && !Array.isArray(value) && (value as { servers?: unknown }).servers;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return { servers: [], problems: ['Add a "servers" object to the MCP settings file.'] };
  const servers: McpServerConfig[] = [];
  for (const [name, raw] of Object.entries(entries as Record<string, unknown>)) {
    if (servers.length >= maxServers) { problems.push(`Only ${maxServers} MCP servers are supported.`); break; }
    const server = raw as Partial<Record<'command' | 'args' | 'env', unknown>> | null;
    if (!nameLimit.test(name)) { problems.push(`The server name "${name.slice(0, 40)}" can use letters, numbers, dashes and underscores only.`); continue; }
    if (!server || typeof server !== 'object' || typeof server.command !== 'string' || !server.command.trim() || server.command.length > 260 || /[\0\r\n]/.test(server.command)) {
      problems.push(`${name} needs a command to start it.`);
      continue;
    }
    const args = server.args ?? [];
    if (!Array.isArray(args) || args.length > maxArgs || args.some(arg => typeof arg !== 'string' || arg.length > 1000 || arg.includes('\0'))) {
      problems.push(`${name} has invalid arguments.`);
      continue;
    }
    const env: Record<string, string> = {};
    if (server.env !== undefined) {
      if (!server.env || typeof server.env !== 'object' || Array.isArray(server.env)
        || Object.entries(server.env as Record<string, unknown>).some(([key, item]) => !/^[A-Z_][A-Z0-9_]*$/i.test(key) || typeof item !== 'string' || item.includes('\0') || item.length > 8192)) {
        problems.push(`${name} has invalid environment values.`);
        continue;
      }
      Object.assign(env, server.env);
    }
    servers.push({ name, command: server.command.trim(), args: args as string[], env });
  }
  return { servers, problems };
}

export async function loadMcpConfig(directory: string) {
  try {
    return parseMcpConfig(await readFile(join(directory, 'mcp.json'), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { servers: [], problems: [] };
    throw error;
  }
}

/** Only these variables reach a server. Orbit's own secrets are never passed along. */
const inheritedEnv = ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'COMSPEC', 'HOMEDRIVE', 'HOMEPATH'];

export function serverEnvironment(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of inheritedEnv) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return { ...env, ...extra };
}

export interface McpClientOptions {
  timeoutMs?: number;
  spawn?: typeof spawn;
}

export class McpClient {
  readonly #config: McpServerConfig;
  readonly #timeoutMs: number;
  readonly #spawn: typeof spawn;
  readonly #pending = new Map<number, Pending>();
  #child?: ChildProcessWithoutNullStreams;
  #nextId = 1;
  #buffer = '';
  #closed = false;

  constructor(config: McpServerConfig, options: McpClientOptions = {}) {
    this.#config = config;
    this.#timeoutMs = options.timeoutMs ?? 30_000;
    this.#spawn = options.spawn ?? spawn;
  }

  get name() {
    return this.#config.name;
  }

  async start(): Promise<void> {
    if (this.#closed) throw new Error('The MCP session is closed.');
    if (this.#child) return;
    const child = this.#spawn(this.#config.command, this.#config.args, {
      env: serverEnvironment(this.#config.env),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
    }) as ChildProcessWithoutNullStreams;
    this.#child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.#receive(chunk));
    child.stderr.resume();
    child.stdin.on('error', () => this.#failAll(new Error(`${this.#config.name} stopped accepting requests.`)));
    child.on('error', () => this.#failAll(new Error(`${this.#config.name} could not start. Check its command.`)));
    child.on('exit', () => this.#failAll(new Error(`${this.#config.name} stopped.`)));
    await this.#request('initialize', {
      protocolVersion: mcpProtocolVersion,
      capabilities: {},
      clientInfo: { name: 'Orbit', version: '0' },
    });
    this.#notify('notifications/initialized');
  }

  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const result = await this.#request('tools/list', cursor ? { cursor } : {}) as { tools?: unknown; nextCursor?: unknown };
      if (!Array.isArray(result?.tools)) throw new Error(`${this.#config.name} sent a tool list Orbit could not read.`);
      for (const item of result.tools) {
        const tool = item as Partial<McpTool>;
        if (typeof tool?.name !== 'string' || !nameLimit.test(tool.name)) continue;
        tools.push({
          name: tool.name,
          description: typeof tool.description === 'string' ? tool.description.slice(0, 1000) : '',
          inputSchema: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema as Record<string, unknown> : { type: 'object' },
        });
        if (tools.length >= maxTools) return tools;
      }
      cursor = typeof result.nextCursor === 'string' ? result.nextCursor : undefined;
      if (!cursor) break;
    }
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    if (!nameLimit.test(name)) throw new Error('That tool name is not valid.');
    const result = await this.#request('tools/call', { name, arguments: args }) as { content?: unknown; isError?: unknown };
    const parts = Array.isArray(result?.content) ? result.content : [];
    const text = parts
      .filter((part): part is { type: 'text'; text: string } => Boolean(part) && (part as { type?: unknown }).type === 'text' && typeof (part as { text?: unknown }).text === 'string')
      .map(part => part.text)
      .join('\n')
      .slice(0, 200_000);
    return { text, isError: result?.isError === true };
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#failAll(new Error(`${this.#config.name} was closed.`));
    const child = this.#child;
    if (child) {
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      stopCommandTree(child);
    }
  }

  #request(method: string, params: unknown): Promise<unknown> {
    const child = this.#child;
    if (!child || this.#closed) return Promise.reject(new Error(`${this.#config.name} is not running.`));
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`${this.#config.name} did not answer in time.`));
      }, this.#timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  #notify(method: string) {
    this.#child?.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n');
  }

  #receive(chunk: string) {
    this.#buffer += chunk;
    if (this.#buffer.length > maxLine) {
      this.#failAll(new Error(`${this.#config.name} sent too much data.`));
      this.close();
      return;
    }
    let index = this.#buffer.indexOf('\n');
    while (index >= 0) {
      const line = this.#buffer.slice(0, index).trim();
      this.#buffer = this.#buffer.slice(index + 1);
      if (line) this.#handle(line);
      index = this.#buffer.indexOf('\n');
    }
  }

  #handle(line: string) {
    let message: { id?: unknown; method?: unknown; result?: unknown; error?: { message?: unknown } };
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) return;
    if (typeof message.method === 'string' && (Number.isSafeInteger(message.id) || typeof message.id === 'string')) {
      // The server asked us something. Orbit offers no client features, so decline politely.
      this.#child?.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Not supported by Orbit.' } }) + '\n');
      return;
    }
    if (typeof message.id !== 'number') return;
    const pending = this.#pending.get(message.id);
    if (!pending) return;
    this.#pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) {
      pending.reject(new Error('The MCP server could not complete this request.'));
    } else {
      pending.resolve(message.result);
    }
  }

  #failAll(error: Error) {
    for (const [id, pending] of this.#pending) {
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      pending.reject(error);
    }
  }
}
