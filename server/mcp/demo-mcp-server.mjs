/**
 * 데모 MCP 서버 (방향 A — 우리가 만든 MCP 서버).
 *
 * stdio 전송으로 무상태·결정적 tool 2개를 노출한다. 브릿지가 `node mcp/demo-mcp-server.mjs`로
 * 스폰해 연결하고, tools/list를 읽어 각 tool을 워크플로우 노드로 등록한다.
 *
 * 무상태로 두는 이유: api·worker가 각자 이 서버 프로세스를 띄우므로, 상태형이면 인스턴스 간
 * 불일치가 생긴다. 데모는 순수 함수형 tool로 유지한다.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({ name: 'demo-mcp', version: '1.0.0' });

server.registerTool(
  'uppercase',
  {
    title: 'Uppercase',
    description: '문자열을 모두 대문자로 변환한다.',
    inputSchema: { text: z.string().describe('변환할 문자열') },
  },
  async ({ text }) => ({
    content: [{ type: 'text', text: String(text ?? '').toUpperCase() }],
  }),
);

server.registerTool(
  'word_count',
  {
    title: 'Word Count',
    description: '공백 기준 단어 수를 센다.',
    inputSchema: { text: z.string().describe('단어 수를 셀 문자열') },
  },
  async ({ text }) => {
    const count = String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
    return { content: [{ type: 'text', text: String(count) }] };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
