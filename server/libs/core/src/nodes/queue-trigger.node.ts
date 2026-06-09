import { Injectable } from '@nestjs/common';
import { WorkflowNodeDef } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';

/**
 * 메시지큐/이벤트 트리거 (★ 확장 포인트 — 스텁).
 *
 * 설계만 제공한다. 실제 구현 시: 메시지 브로커(Kafka/SQS/Redis Streams 등) 리스너를
 * 이 노드 인터페이스로 한 겹 감싸면 끝이다. 리스너가 이벤트를 받으면 webhook 트리거와
 * 동일하게 Execution을 만들고 QueueProducer.enqueueRun()으로 실행을 적재한다.
 *
 * → 노드 자동등록(@WorkflowNodeDef) 덕에 엔진/스위치문 수정 없이 트리거 종류만 늘어난다.
 *   이게 발표의 "그래프트 한 줄": 이벤트 리스너 데코레이터를 노드로 감싸기만 하면 된다.
 */
@WorkflowNodeDef('queue-trigger', 'trigger')
@Injectable()
export class QueueTriggerNode implements WorkflowNode {
  readonly type = 'queue-trigger';
  readonly kind = 'trigger' as const;
  readonly title = 'Queue Trigger (stub)';

  async execute(ctx: NodeContext): Promise<NodeResult> {
    // 진입점으로서 payload pass-through. 실제 토픽 구독/오프셋 관리는 확장 시 추가.
    return { output: { ...ctx.payload } };
  }
}
