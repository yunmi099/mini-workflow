import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { CoreModule, NodeRegistry, WorkflowEngine } from '@core';

/**
 * MCP 브릿지 격리 검증 (HTTP/큐 없이 CoreModule만 부팅).
 *   1) MCP 서버 tool들이 동적 노드로 등록됐는지 (registry.describe)
 *   2) 엔진이 MCP 노드를 실제로 실행하는지 (webhook -> mcp:demo:uppercase -> log)
 * 실행: DB_PATH=./verify.sqlite npx ts-node -r tsconfig-paths/register scripts/verify-mcp.ts
 */
async function main() {
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ['error', 'warn'] });

  const registry = app.get(NodeRegistry);
  const mcp = registry.describe().filter((d) => d.source === 'mcp');
  console.log('\n[1] MCP 동적 노드:', mcp.map((d) => d.type).join(', ') || '(없음)');
  mcp.forEach((d) => console.log(`    - ${d.type}  fields=${JSON.stringify(d.configFields)}`));

  // 복합 워크플로우: word_count(MCP) → transform 캡처 → condition(>3단어) →
  //   [true] uppercase(MCP) → slack / [false] log
  const complex = {
    nodes: [
      { id: '1', type: 'webhook' },
      { id: '2', type: 'mcp:demo:word_count', config: { text: '{{message}}' } },
      { id: '3', type: 'transform', config: { key: 'wordCount', value: '{{mcpResult}}' } },
      { id: '4', type: 'condition', config: { field: 'wordCount', op: '>', threshold: 3 } },
      { id: '5', type: 'mcp:demo:uppercase', config: { text: '{{message}}' } },
      { id: '6', type: 'slack', config: { webhookUrl: '', text: '긴 메시지({{wordCount}}단어): {{mcpResult}}' } },
      { id: '7', type: 'log' },
    ],
    edges: [
      { from: '1', to: '2' },
      { from: '2', to: '3' },
      { from: '3', to: '4' },
      { from: '4', to: '5', label: 'true' },
      { from: '5', to: '6' },
      { from: '4', to: '7', label: 'false' },
    ],
  };

  const engine = app.get(WorkflowEngine);
  for (const message of ['hello mcp world from n8n', 'hi there']) {
    const result = await engine.run(complex, { message });
    console.log(`\n[2] 복합 실행  message="${message}"  status=${result.status}`);
    result.records.forEach((r) =>
      console.log(`    ${r.nodeId} ${r.type} -> ${r.status}  out=${JSON.stringify(r.output)}`),
    );
  }

  await app.close();
  process.exit(0);
}
main();
