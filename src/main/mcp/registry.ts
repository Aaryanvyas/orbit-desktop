import { McpClient, loadMcpConfig, type McpServerConfig } from './client';

export interface McpServerStatus {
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

/**
 * Reads the MCP settings and checks servers on request. A check starts the server, lists its
 * tools and stops it again. Nothing here runs a server in the background or calls a tool.
 */
export class McpRegistry {
  readonly #directory: string;
  readonly #checks = new Map<string, { tools?: string[]; error?: string }>();
  readonly #start: (config: McpServerConfig) => McpClient;

  constructor(directory: string, start: (config: McpServerConfig) => McpClient = config => new McpClient(config, { timeoutMs: 15_000 })) {
    this.#directory = directory;
    this.#start = start;
  }

  async status(): Promise<McpStatus> {
    const { servers, problems } = await loadMcpConfig(this.#directory);
    return {
      problems,
      servers: servers.map(server => {
        const checked = this.#checks.get(server.name);
        return { name: server.name, command: server.command, ...checked };
      }),
    };
  }

  /** Start one configured server, list its tools, and stop it. The result is kept for the status view. */
  async check(name: string): Promise<McpServerStatus> {
    const { servers } = await loadMcpConfig(this.#directory);
    const config = servers.find(server => server.name === name);
    if (!config) throw new Error('That MCP server is not in the settings file.');
    const client = this.#start(config);
    try {
      await client.start();
      const tools = (await client.listTools()).map(tool => tool.name);
      this.#checks.set(name, { tools });
    } catch (error) {
      this.#checks.set(name, { error: error instanceof Error ? error.message.slice(0, 300) : 'The check failed.' });
    } finally {
      client.close();
    }
    return { name, command: config.command, ...this.#checks.get(name) };
  }
}
