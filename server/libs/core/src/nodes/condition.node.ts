import { Injectable } from '@nestjs/common';
import { WorkflowNodeDef } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';

type Operator = '>' | '>=' | '<' | '<=' | '==' | '!=';

/**
 * 조건분기 노드 (processor 예시).
 * input의 특정 필드를 비교 연산자로 평가해 branch: 'true' | 'false' 를 반환한다.
 * 엔진은 이 branch와 다른 label을 가진 out-edge의 하류를 prune한다.
 */
@WorkflowNodeDef('condition', 'processor')
@Injectable()
export class ConditionNode implements WorkflowNode {
  readonly type = 'condition';
  readonly kind = 'processor' as const;
  readonly title = 'Condition';
  readonly configFields = [
    { key: 'field', label: '비교할 필드', type: 'string' as const, placeholder: 'value' },
    {
      key: 'op',
      label: '연산자',
      type: 'select' as const,
      options: ['>', '>=', '<', '<=', '==', '!='],
    },
    { key: 'threshold', label: '임계값', type: 'number' as const, placeholder: '100' },
  ];

  async execute(ctx: NodeContext): Promise<NodeResult> {
    const { field, op, threshold } = ctx.config as {
      field: string;
      op: Operator;
      threshold: number;
    };

    const actual = ctx.input[field];
    const passed = this.compare(Number(actual), op, Number(threshold));

    return {
      output: { ...ctx.input, conditionPassed: passed },
      branch: passed ? 'true' : 'false',
    };
  }

  private compare(a: number, op: Operator, b: number): boolean {
    switch (op) {
      case '>':
        return a > b;
      case '>=':
        return a >= b;
      case '<':
        return a < b;
      case '<=':
        return a <= b;
      case '==':
        return a === b;
      case '!=':
        return a !== b;
      default:
        throw new Error(`지원하지 않는 연산자: ${op}`);
    }
  }
}
