import { Injectable } from '@nestjs/common';
import { WorkflowNodeDef } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';

/**
 * Webhook 트리거 (실동작).
 * 진입점으로서 받은 payload를 그대로 하류로 흘린다(pass-through).
 * 실제 수신은 apps/api의 `POST /hooks/:workflowId`가 담당하고, 그 body가 payload가 된다.
 */
@WorkflowNodeDef('webhook', 'trigger')
@Injectable()
export class WebhookNode implements WorkflowNode {
  readonly type = 'webhook';
  readonly kind = 'trigger' as const;
  readonly title = 'Webhook';

  async execute(ctx: NodeContext): Promise<NodeResult> {
    return { output: { ...ctx.payload } };
  }
}
