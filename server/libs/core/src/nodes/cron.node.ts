import { Injectable } from '@nestjs/common';
import { WorkflowNodeDef } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';

/**
 * Cron 트리거 (실동작).
 * config.schedule(cron 표현식)은 apps/scheduler가 읽어 동적 등록한다.
 * 발화 시 엔진이 이 노드를 진입점으로 실행 → payload를 pass-through.
 */
@WorkflowNodeDef('cron', 'trigger')
@Injectable()
export class CronNode implements WorkflowNode {
  readonly type = 'cron';
  readonly kind = 'trigger' as const;
  readonly title = 'Cron';
  readonly configFields = [
    { key: 'schedule', label: 'Cron 표현식', type: 'string' as const, placeholder: '0 9 * * *' },
  ];

  async execute(ctx: NodeContext): Promise<NodeResult> {
    return { output: { ...ctx.payload, firedAt: new Date().toISOString() } };
  }
}
