// A tiny MCP server for tests over the Streamable HTTP transport. It can answer with JSON bodies or
// with event streams, hands out a session id, and records every request so tests can inspect them.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
  method: string;
  headers: IncomingMessage['headers'];
  body?: { id?: unknown; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown };
}

export interface FixtureOptions {
  /** How the server answers requests that carry an id. */
  style: 'json' | 'sse';
  /** Hand out a session id at initialize and require it afterwards. */
  sessions?: boolean;
  /** Answer every POST with this status instead. */
  status?: number;
  /** Header that must match exactly, or the server answers 401. */
  requireHeader?: [string, string];
}

export interface Fixture {
  url: string;
  requests: RecordedRequest[];
  sessions: string[];
  close(): Promise<void>;
}

const tools = [
  { name: 'echo', description: 'Echo text back', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } },
  { name: 'shout', description: 'Upper-case text', inputSchema: { type: 'object' } },
];

function result(message: { id?: unknown; method?: string; params?: Record<string, unknown> }) {
  switch (message.method) {
    case 'initialize':
      return { result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'echo-http', version: '1' } } };
    case 'tools/list':
      return { result: { tools } };
    case 'tools/call': {
      const args = (message.params?.arguments ?? {}) as { text?: unknown };
      const name = message.params?.name;
      if (name === 'echo') return { result: { content: [{ type: 'text', text: String(args.text ?? '') }] } };
      if (name === 'shout') return { result: { content: [{ type: 'text', text: String(args.text ?? '').toUpperCase() }] } };
      if (name === 'fail') return { result: { content: [{ type: 'text', text: 'Disk full' }], isError: true } };
      if (name === 'hang') return undefined;
      return { error: { code: -32602, message: 'Unknown tool' } };
    }
    default:
      return { error: { code: -32601, message: 'Unknown method' } };
  }
}

export async function startFixture(options: FixtureOptions): Promise<Fixture> {
  const requests: RecordedRequest[] = [];
  const sessions: string[] = [];
  let next = 1;
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk as Buffer));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const body = text ? JSON.parse(text) as RecordedRequest['body'] : undefined;
      requests.push({ method: req.method ?? '', headers: req.headers, body });
      const session = req.headers['mcp-session-id'];
      if (req.method === 'DELETE') {
        res.writeHead(sessions.includes(String(session)) ? 200 : 404).end();
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405).end(); return; }
      if (options.status) { res.writeHead(options.status, { 'content-type': 'text/plain' }).end('Nope'); return; }
      if (options.requireHeader && req.headers[options.requireHeader[0].toLowerCase()] !== options.requireHeader[1]) {
        res.writeHead(401).end();
        return;
      }
      const headers: Record<string, string> = {};
      if (options.sessions) {
        if (body?.method === 'initialize') {
          const id = 'session-' + next++;
          sessions.push(id);
          headers['mcp-session-id'] = id;
        } else if (!session) {
          res.writeHead(400).end();
          return;
        } else if (!sessions.includes(String(session))) {
          res.writeHead(404).end();
          return;
        }
      }
      if (!body || body.id === undefined) { res.writeHead(202, headers).end(); return; }
      const answer = result(body);
      if (options.style === 'json') {
        if (!answer) return; // Leave the request open so the client times out.
        res.writeHead(200, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: body.id, ...answer }));
        return;
      }
      res.writeHead(200, { ...headers, 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      // A notification and a server request arrive before the answer, split across writes, with CRLF line ends.
      res.write(': keep-alive\r\n\r\n');
      res.write('event: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\r\n\r\n');
      res.write('data: {"jsonrpc":"2.0","id":"ask-1",\r\n');
      res.write('data: "method":"sampling/createMessage","params":{}}\r\n\r\n');
      if (!answer) return;
      const payload = JSON.stringify({ jsonrpc: '2.0', id: body.id, ...answer });
      const middle = Math.floor(payload.length / 2);
      res.write('data: ' + payload.slice(0, middle));
      setTimeout(() => res.end(payload.slice(middle) + '\n\n'), 5);
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    requests,
    sessions,
    close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
