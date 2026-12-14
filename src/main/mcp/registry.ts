import { createHash } from 'node:crypto';
import { describeMcpServer, loadMcpConfig, type McpServerConfig, type McpSession, type McpTool, type McpToolResult } from './client';
import { createMcpClient } from './http';
import type { McpToolDescriptor } from './names';

const fingerprint = (config: McpServerConfig) => createHash('sha256').update(JSON.stringify(config)).digest('hex');

export interface McpServerStatus {
  revision: string;
  config?: string;
  name: string;
  /** The command of a local server, or the address of an HTTP server without its query. */
  command: string;
  /** How Orbit reaches the server. Missing means a local stdio server. */
  transport?: 'stdio' | 'http';
  /** Tool names from the last check, or undefined if the server has not been checked. */
  tools?: string[];
  error?: string;
}

export interface McpStatus {
  servers: McpServerStatus[];
  problems: string[];
}

export const checkTimeoutMs = 15_000;
export const callTimeoutMs = 120_000;

const summary = (config: McpServerConfig) => ({
  name: config.name,
  revision: fingerprint(config),
  command: describeMcpServer(config),
  transport: config.type === 'http' ? 'http' as const : 'stdio' as const,
});

/**
 * Reads the MCP settings, checks servers on request and calls their tools. Each check or call
 * starts the server (or opens a new HTTP session), does its work and stops it again, so nothing
 * runs in the background.
 */
export class McpRegistry {
  readonly #directory: string;
  readonly #active = new Set<McpSession>();
  #disposed = false;
  readonly #checks = new Map<string, { config: string; tools?: string[]; error?: string }>();
  readonly #descriptors = new Map<string, McpTool[]>();
  readonly #start: (config: McpServerConfig, timeoutMs: number) => McpSession;

  constructor(directory: string, start: (config: McpServerConfig, timeoutMs: number) => McpSession = createMcpClient) {
    this.#directory = directory;
    this.#start = start;
  }

  dispose() {
    this.#disposed = true;
    for (const client of this.#active) client.close();
    this.#active.clear();
  }

  async status(): Promise<McpStatus> {
    const { servers, problems } = await loadMcpConfig(this.#directory);
    return {
      problems,
      servers: servers.map(server => {
        const checked = this.#checks.get(server.name);
        return { ...summary(server), ...(checked?.config === fingerprint(server) ? checked : {}) };
      }),
    };
  }

  /** Start one configured server, list its tools, and stop it. The result is kept for the status view and for chat. */
  async check(name: string, revision?: string): Promise<McpServerStatus> {
    const { servers } = await loadMcpConfig(this.#directory);
    const config = servers.find(server => server.name === name);
    if (!config) throw new Error('That MCP server is not in the settings file.');
    if (this.#disposed || (revision !== undefined && revision !== fingerprint(config))) {
      throw new Error('The MCP settings changed. Reopen Fleet to review the command.');
    }
    const client = this.#start(config, checkTimeoutMs);
    this.#active.add(client);
    const timeout = setTimeout(() => client.close(), checkTimeoutMs);
    try {
      await client.start();
      const tools = await client.listTools();
      this.#descriptors.set(name, tools);
      this.#checks.set(name, { config: fingerprint(config), tools: tools.map(tool => tool.name) });
    } catch (error) {
      this.#descriptors.delete(name);
      this.#checks.set(name, { config: fingerprint(config), error: error instanceof Error ? error.message.slice(0, 300) : 'The check failed.' });
    } finally {
      this.#active.delete(client);
      clearTimeout(timeout);
      client.close();
    }
    return { ...summary(config), ...this.#checks.get(name) };
  }

  /** Listing tools must never start an executable. Only explicitly checked servers participate. */
  async discover(): Promise<McpToolDescriptor[]> {
    const { servers } = await loadMcpConfig(this.#directory);
    return servers.flatMap(server => (this.#checks.get(server.name)?.config === fingerprint(server)
      ? this.#descriptors.get(server.name) ?? [] : []).map(tool => ({
      config: fingerprint(server),
      server: server.name,
      tool: tool.name,
      description: tool.description ?? '',
      inputSchema: tool.inputSchema,
    })));
  }

  /** Call one tool on one server. The server is started for this call only. */
  async call(server: string, tool: string, args: Record<string, unknown>, expectedConfig?: string, signal?: AbortSignal): Promise<McpToolResult> {
    const { servers } = await loadMcpConfig(this.#directory);
    const config = servers.find(item => item.name === server);
    if (!config) throw new Error('That MCP server is not in the settings file.');
    if (!expectedConfig || expectedConfig !== fingerprint(config)) {
      throw new Error('The MCP server changed. Check it again before calling this tool.');
    }
    const checked = this.#checks.get(server);
    if (this.#disposed || checked?.config !== expectedConfig || !checked.tools?.includes(tool)) {
      throw new Error('Check this server in Fleet before using its tools.');
    }
    signal?.throwIfAborted();
    const client = this.#start(config, callTimeoutMs);
    this.#active.add(client);
    const abort = () => client.close();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, callTimeoutMs);
    try {
      await client.start();
      return await client.callTool(tool, args);
    } finally {
      signal?.removeEventListener('abort', abort);
      this.#active.delete(client);
      clearTimeout(timeout);
      client.close();
    }
  }
}
