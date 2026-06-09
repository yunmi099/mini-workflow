import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { CoreModule, WorkflowService } from '@core';

/**
 * 데모 워크플로우 seed: webhook → condition(value > 100) → slack.
 * 실행: npm run seed  (Redis 필요)
 *
 * 이후: POST /workflows/:id/run  { "payload": { "value": 150 } } → slack 발송(dry-run 로그)
 *       { "value": 50 } → 조건 false → slack skipped
 */
async function main() {
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: false });
  const workflows = app.get(WorkflowService);

  const wf = await workflows.create({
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

  console.log(`seeded workflow id=${wf.id}`);
  console.log(`try: curl -XPOST localhost:3001/workflows/${wf.id}/run -H 'content-type: application/json' -d '{"payload":{"value":150}}'`);
  await app.close();
}
main();
