import { createHash } from 'node:crypto';
import { McpClient, loadMcpConfig, type McpServerConfig, type McpTool, type McpToolResult } from './client';
import type { McpToolDescriptor } from './names';

const fingerprint = (config: McpServerConfig) => createHash('sha256').update(JSON.stringify(config)).digest('hex');

export interface McpServerStatus {
  config?: string;
  name: string;
  command: string;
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

/**
 * Reads the MCP settings, checks servers on request and calls their tools. Each check or call
 * starts the server, does its work and stops it again, so nothing runs in the background.
 */
export class McpRegistry {
  readonly #directory: string;
  readonly #checks = new Map<string, { config: string; tools?: string[]; error?: string }>();
  readonly #descriptors = new Map<string, McpTool[]>();
  readonly #start: (config: McpServerConfig, timeoutMs: number) => McpClient;

  constructor(directory: string, start: (config: McpServerConfig, timeoutMs: number) => McpClient =
    (config, timeoutMs) => new McpClient(config, { timeoutMs })) {
    this.#directory = directory;
    this.#start = start;
  }

  async status(): Promise<McpStatus> {
    const { servers, problems } = await loadMcpConfig(this.#directory);
    return {
      problems,
      servers: servers.map(server => {
        const checked = this.#checks.get(server.name);
        return { name: server.name, command: server.command, ...(checked?.config === fingerprint(server) ? checked : {}) };
      }),
    };
  }

  /** Start one configured server, list its tools, and stop it. The result is kept for the status view and for chat. */
  async check(name: string): Promise<McpServerStatus> {
    const { servers } = await loadMcpConfig(this.#directory);
    const config = servers.find(server => server.name === name);
    if (!config) throw new Error('That MCP server is not in the settings file.');
    const client = this.#start(config, checkTimeoutMs);
    try {
      await client.start();
      const tools = await client.listTools();
      this.#descriptors.set(name, tools);
      this.#checks.set(name, { config: fingerprint(config), tools: tools.map(tool => tool.name) });
    } catch (error) {
      this.#descriptors.delete(name);
      this.#checks.set(name, { config: fingerprint(config), error: error instanceof Error ? error.message.slice(0, 300) : 'The check failed.' });
    } finally {
      client.close();
    }
    return { name, command: config.command, ...this.#checks.get(name) };
  }

  /** Tools of every configured server. A server that has not been checked yet is checked first. */
  async discover(): Promise<McpToolDescriptor[]> {
    const { servers } = await loadMcpConfig(this.#directory);
    for (const server of servers) {
      if (this.#checks.get(server.name)?.config !== fingerprint(server)) await this.check(server.name).catch(() => undefined);
    }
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
  async call(server: string, tool: string, args: Record<string, unknown>, expectedConfig?: string): Promise<McpToolResult> {
    const { servers } = await loadMcpConfig(this.#directory);
    const config = servers.find(item => item.name === server);
    if (!config) throw new Error('That MCP server is not in the settings file.');
    if (expectedConfig && expectedConfig !== fingerprint(config)) {
      throw new Error('The MCP server changed. Check it again before calling this tool.');
    }
    const client = this.#start(config, callTimeoutMs);
    try {
      await client.start();
      return await client.callTool(tool, args);
    } finally {
      client.close();
    }
  }
}
