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

  const engine = app.get(WorkflowEngine);
  const result = await engine.run(
    {
      nodes: [
        { id: '1', type: 'webhook' },
        { id: '2', type: 'mcp:demo:uppercase', config: { text: '{{name}}' } },
        { id: '3', type: 'log' },
      ],
      edges: [
        { from: '1', to: '2' },
        { from: '2', to: '3' },
      ],
    },
    { name: 'hello world' },
  );

  console.log('\n[2] 엔진 실행 status:', result.status);
  result.records.forEach((r) =>
    console.log(`    ${r.nodeId} ${r.type} -> ${r.status}  out=${JSON.stringify(r.output)}`),
  );

  await app.close();
  process.exit(0);
}
main();
