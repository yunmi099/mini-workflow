import { Injectable } from '@nestjs/common';
import { WorkflowNodeDef } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';

/**
 * Transform 노드 (processor 예시).
 * input에 한 필드를 추가/덮어쓴다. value의 {{token}}은 input 값으로 치환된다.
 * (간단 매핑만 — 복잡한 표현식은 토이 범위 밖)
 */
@WorkflowNodeDef('transform', 'processor')
@Injectable()
export class TransformNode implements WorkflowNode {
  readonly type = 'transform';
  readonly kind = 'processor' as const;
  readonly title = 'Transform';
  readonly configFields = [
    { key: 'key', label: '추가할 키', type: 'string' as const, placeholder: 'label' },
    { key: 'value', label: '값 (템플릿)', type: 'string' as const, placeholder: '{{value}} 처리됨' },
  ];

  async execute(ctx: NodeContext): Promise<NodeResult> {
    const { key, value } = ctx.config as { key: string; value: string };
    const resolved = interpolate(String(value ?? ''), ctx.input);
    return { output: { ...ctx.input, [key]: resolved } };
  }
}

function interpolate(template: string, input: Record<string, any>): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path: string) => {
    const v = path.split('.').reduce<any>((acc, k) => acc?.[k], input);
    return v === undefined || v === null ? '' : String(v);
  });
}
