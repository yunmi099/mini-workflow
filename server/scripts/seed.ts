import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { CoreModule, WorkflowService } from '@core';

/**
 * 데모 워크플로우 seed. 실행: npm run seed  (Redis 필요)
 *
 * 1) 임계값 → Slack:  webhook → condition(value > 100) → slack
 *      { "value": 150 } → slack 발송(dry-run) / { "value": 50 } → 조건 false → slack skipped
 * 2) MCP 활용:        webhook → mcp:demo:uppercase(text="{{message}}") → log
 *      { "message": "hello mcp" } → MCP 서버가 "HELLO MCP" 반환 → log
 *      ※ mcp:demo:* 노드는 MCP 브릿지가 부팅 시 데모 MCP 서버에서 자동 등록한다.
 */
async function main() {
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ['error'] });
  const workflows = app.get(WorkflowService);

  const slackWf = await workflows.create({
    name: '데모: 임계값 초과 시 Slack',
    status: 'active',
    definition: {
      nodes: [
        { id: '1', type: 'webhook' },
        { id: '2', type: 'condition', config: { field: 'value', op: '>', threshold: 100 } },
        { id: '3', type: 'slack', config: { webhookUrl: '', text: '임계값 초과: {{value}}' } },
      ],
      edges: [
        { from: '1', to: '2' },
        { from: '2', to: '3', label: 'true' },
      ],
    },
  });

  const mcpWf = await workflows.create({
    name: '데모: MCP로 텍스트 대문자화',
    status: 'active',
    definition: {
      nodes: [
        { id: '1', type: 'webhook' },
        { id: '2', type: 'mcp:demo:uppercase', config: { text: '{{message}}' } },
        { id: '3', type: 'log' },
      ],
      edges: [
        { from: '1', to: '2' },
        { from: '2', to: '3' },
      ],
    },
  });

  console.log(`[1] Slack 데모  id=${slackWf.id}`);
  console.log(`    curl -XPOST localhost:3001/workflows/${slackWf.id}/run -H 'content-type: application/json' -d '{"payload":{"value":150}}'`);
  console.log(`[2] MCP 데모    id=${mcpWf.id}`);
  console.log(`    curl -XPOST localhost:3001/workflows/${mcpWf.id}/run -H 'content-type: application/json' -d '{"payload":{"message":"hello mcp"}}'`);
  console.log(`    → 결과 NodeExecution에서 mcpResult: "HELLO MCP" 확인`);

  await app.close();
}
main();
