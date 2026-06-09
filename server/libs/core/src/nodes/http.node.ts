import { Injectable } from '@nestjs/common';
import { WorkflowNodeDef } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';

/**
 * HTTP 노드 (action 예시) — 범용 HTTP 요청.
 * config.url 의 {{token}}은 input 값으로 치환된다. 응답 본문을 output.response로 전달.
 */
@WorkflowNodeDef('http', 'action')
@Injectable()
export class HttpNode implements WorkflowNode {
  readonly type = 'http';
  readonly kind = 'action' as const;
  readonly title = 'HTTP';
  readonly configFields = [
    { key: 'url', label: 'URL', type: 'string' as const, placeholder: 'https://api.example.com' },
    { key: 'method', label: 'Method', type: 'select' as const, options: ['GET', 'POST'] },
  ];

  async execute(ctx: NodeContext): Promise<NodeResult> {
    const { url, method } = ctx.config as { url: string; method?: string };
    if (!url) throw new Error('HttpNode: config.url이 필요합니다.');

    const resolved = url.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => {
      const v = k.split('.').reduce<any>((acc, key) => acc?.[key], ctx.input);
      return v == null ? '' : String(v);
    });

    const res = await fetch(resolved, {
      method: (method ?? 'GET').toUpperCase(),
      headers: { 'Content-Type': 'application/json' },
      body: (method ?? 'GET').toUpperCase() === 'POST' ? JSON.stringify(ctx.input) : undefined,
    });
    if (!res.ok) throw new Error(`HttpNode: 응답 ${res.status}`);

    const body = await res.text();
    return { output: { ...ctx.input, status: res.status, response: body } };
  }
}
