import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { NodeRegistry } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';
import { loadMcpServers, McpServerConfig } from './mcp.config';
import { JsonSchema, schemaToConfigFields } from './schema-to-fields';

/**
 * MCP 클라이언트 브릿지 (방향 B).
 *
 * 부팅 시 설정된 MCP 서버에 stdio로 연결 → tools/list → 각 tool을 동적 WorkflowNode로 등록한다.
 *   - 노드 type:  mcp:<server>:<tool>
 *   - execute:    config의 {{token}}을 input으로 치환 → client.callTool → 결과 text를 output으로
 *
 * 핵심: MCP의 tools/list ≈ NodeRegistry.describe(). 그래서 변환은 거의 1:1이다.
 *       MCP 서버 하나 꽂으면 그 tool 전부가 팔레트에 노드로 나타난다.
 *
 * (토이 한계: api·worker가 각자 이 브릿지를 띄워 서버 프로세스를 1개씩 스폰한다.
 *  프로덕션이라면 worker만 라이브 연결, api는 메타데이터 캐시로 분리하는 게 맞다.)
 */
@Injectable()
export class McpBridgeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(McpBridgeService.name);
  private readonly clients: Client[] = [];

  constructor(private readonly registry: NodeRegistry) {}

  async onModuleInit(): Promise<void> {
    const servers = loadMcpServers();
    for (const server of servers) {
      try {
        await this.connectAndRegister(server);
      } catch (e) {
        // 한 서버 실패가 부팅을 막지 않도록 격리
        this.logger.error(`MCP 서버 '${server.name}' 연결 실패: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(this.clients.map((c) => c.close()));
  }

  private async connectAndRegister(server: McpServerConfig): Promise<void> {
    const transport = new StdioClientTransport({
      command: server.command,
      args: server.args ?? [],
      cwd: process.cwd(),
    });
    const client = new Client({ name: 'mini-workflow', version: '1.0.0' });
    await client.connect(transport);
    this.clients.push(client);

    const { tools } = await client.listTools();
    for (const tool of tools) {
      const node = this.toNode(server, client, tool);
      this.registry.registerDynamic(node);
    }
    this.logger.log(
      `MCP '${server.name}' 연결 → ${tools.length}개 tool 등록: ${tools.map((t) => t.name).join(', ')}`,
    );
  }

  /** MCP tool 1개를 WorkflowNode로 변환한다. */
  private toNode(
    server: McpServerConfig,
    client: Client,
    tool: { name: string; title?: string; description?: string; inputSchema?: unknown },
  ): WorkflowNode {
    const type = `mcp:${server.name}:${tool.name}`;
    const configFields = schemaToConfigFields(tool.inputSchema as JsonSchema);

    return {
      type,
      kind: server.kind ?? 'action',
      title: tool.title ?? `${tool.name} (mcp)`,
      configFields,
      execute: async (ctx: NodeContext): Promise<NodeResult> => {
        const args = resolveArgs(ctx.config, ctx.input);
        const res: any = await client.callTool({ name: tool.name, arguments: args });
        const text = extractText(res);
        return { output: { ...ctx.input, mcpResult: text } };
      },
    };
  }
}

/** config 값의 {{token}}을 input으로 치환해 callTool 인자를 만든다. */
function resolveArgs(
  config: Record<string, any>,
  input: Record<string, any>,
): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(config ?? {})) {
    out[k] =
      typeof v === 'string'
        ? v.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path: string) => {
            const resolved = path.split('.').reduce<any>((acc, p) => acc?.[p], input);
            return resolved == null ? '' : String(resolved);
          })
        : v;
  }
  return out;
}

/** MCP tool 결과 content에서 text를 추출한다. */
function extractText(res: { content?: Array<{ type: string; text?: string }> }): string {
  if (!res?.content) return '';
  return res.content
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n');
}
