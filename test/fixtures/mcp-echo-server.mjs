// A tiny MCP server for tests: newline-delimited JSON-RPC over stdio.
import { createInterface } from 'node:readline';

const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
const fail = (id, message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message } }) + '\n');

createInterface({ input: process.stdin }).on('line', line => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) return;
  switch (message.method) {
    case 'initialize':
      reply(message.id, { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'echo', version: '1' } });
      break;
    case 'tools/list':
      if (message.params?.cursor === 'page-2') {
        reply(message.id, { tools: [{ name: 'shout', description: 'Upper-case text', inputSchema: { type: 'object' } }] });
      } else {
        reply(message.id, {
          tools: [{ name: 'echo', description: 'Echo text back', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }, { name: 'bad name!' }],
          nextCursor: 'page-2',
        });
      }
      break;
    case 'tools/call': {
      const { name, arguments: args = {} } = message.params ?? {};
      if (name === 'echo') reply(message.id, { content: [{ type: 'text', text: String(args.text ?? '') }] });
      else if (name === 'shout') reply(message.id, { content: [{ type: 'text', text: String(args.text ?? '').toUpperCase() }] });
      else if (name === 'hang') { /* never answer */ }
      else if (name === 'fail') reply(message.id, { content: [{ type: 'text', text: 'Disk full' }], isError: true });
      else fail(message.id, 'Unknown tool');
      break;
    }
    default:
      fail(message.id, 'Method not found');
  }
});
