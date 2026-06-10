import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CoreModule, Workflow, WorkflowService, SaveWorkflowInput } from '@core';

/**
 * 데모 워크플로우 seed (멱등). 실행: npm run seed  (Redis 필요)
 * 같은 이름의 기존 데모만 교체하고, 직접 만든 워크플로우는 보존한다.
 *
 *   1) 임계값 → Slack:  webhook → condition(value>100) → slack
 *   2) MCP 단순:        webhook → mcp:demo:uppercase → log
 *   3) MCP 복합:        webhook → word_count(MCP) → transform → condition(>3단어) →
 *                          [true]  uppercase(MCP) → slack
 *                          [false] log
 *   ※ mcp:demo:* 노드는 MCP 브릿지가 부팅 시 데모 MCP 서버에서 자동 등록한다.
 */
const demos: SaveWorkflowInput[] = [
  {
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
  },
  {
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
  },
  {
    // MCP tool 2개 + 캡처(transform) + 분기를 엮은 복합 워크플로우
    name: '데모: MCP 단어수 분기 → 대문자 알림',
    status: 'active',
    definition: {
      nodes: [
        { id: '1', type: 'webhook' },
        // (1) MCP: 메시지의 단어 수를 센다 → mcpResult
        { id: '2', type: 'mcp:demo:word_count', config: { text: '{{message}}' } },
        // (2) 다음 MCP 호출이 mcpResult를 덮어쓰므로 wordCount로 캡처해둔다
        { id: '3', type: 'transform', config: { key: 'wordCount', value: '{{mcpResult}}' } },
        // (3) 단어 수로 분기
        { id: '4', type: 'condition', config: { field: 'wordCount', op: '>', threshold: 3 } },
        // (4-true) MCP: 대문자화 후 슬랙 알림
        { id: '5', type: 'mcp:demo:uppercase', config: { text: '{{message}}' } },
        {
          id: '6',
          type: 'slack',
          config: { webhookUrl: '', text: '긴 메시지({{wordCount}}단어): {{mcpResult}}' },
        },
        // (4-false) 짧으면 로그만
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
    },
  },
];

async function main() {
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ['error'] });
  const workflows = app.get(WorkflowService);
  const repo = app.get<Repository<Workflow>>(getRepositoryToken(Workflow));

  for (const demo of demos) {
    await repo.delete({ name: demo.name }); // 멱등: 같은 이름 데모만 교체
    const wf = await workflows.create(demo);
    console.log(`seeded "${demo.name}"  id=${wf.id}`);
  }

  console.log('\n복합 데모 실행 예:');
  console.log(`  긴 메시지(>3단어): {"payload":{"message":"hello mcp world from n8n"}} → slack`);
  console.log(`  짧은 메시지(<=3단어): {"payload":{"message":"hi there"}} → log`);

  await app.close();
}
main();
