import { Injectable, Logger } from '@nestjs/common';
import { WorkflowNodeDef } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';

/** Log 노드 (action 예시) — input을 콘솔에 찍는다. 디버깅/데모용 말단 노드. */
@WorkflowNodeDef('log', 'action')
@Injectable()
export class LogNode implements WorkflowNode {
  private readonly logger = new Logger('WorkflowLog');

  readonly type = 'log';
  readonly kind = 'action' as const;
  readonly title = 'Log';

  async execute(ctx: NodeContext): Promise<NodeResult> {
    this.logger.log(JSON.stringify(ctx.input));
    return { output: { ...ctx.input, logged: true } };
  }
}
