import { Injectable, Logger } from '@nestjs/common';
import { WorkflowNodeDef } from '../engine/workflow-node.decorator';
import { NodeContext, NodeResult, WorkflowNode } from '../engine/node.types';

/**
 * Slack 노드 (action 예시).
 * Slack Incoming Webhook으로 메시지를 POST한다. config.text의 {{field}}는 input 값으로 치환.
 * webhookUrl이 비어있으면(데모 편의) 실제 전송 없이 로그만 남기고 성공 처리한다.
 */
@WorkflowNodeDef('slack', 'action')
@Injectable()
export class SlackNode implements WorkflowNode {
  private readonly logger = new Logger(SlackNode.name);

  readonly type = 'slack';
  readonly kind = 'action' as const;
  readonly title = 'Slack';
  readonly configFields = [
    {
      key: 'webhookUrl',
      label: 'Incoming Webhook URL',
      type: 'string' as const,
      placeholder: 'https://hooks.slack.com/services/...  (비우면 로그만)',
    },
    { key: 'text', label: '메시지', type: 'string' as const, placeholder: '임계값 초과: {{value}}' },
  ];

  async execute(ctx: NodeContext): Promise<NodeResult> {
    const { webhookUrl, text } = ctx.config as { webhookUrl?: string; text?: string };
    const message = this.interpolate(text ?? '', ctx.input);

    // 데모 편의: webhookUrl 미설정 시 실제 전송 생략(로그만)
    if (!webhookUrl) {
      this.logger.log(`[slack:dry-run] ${message}`);
      return { output: { ...ctx.input, slackSent: false, slackText: message, dryRun: true } };
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: message }),
    });

    // 실패 시 throw → 엔진이 failed로 기록, worker가 재던지면 BullMQ가 재시도
    if (!res.ok) {
      throw new Error(`SlackNode: webhook 응답 ${res.status} ${await res.text()}`);
    }

    return { output: { ...ctx.input, slackSent: true, slackText: message } };
  }

  /** "{{value}}" → input.value 치환 */
  private interpolate(template: string, input: Record<string, any>): string {
    return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => {
      const v = key.split('.').reduce<any>((acc, k) => acc?.[k], input);
      return v === undefined || v === null ? '' : String(v);
    });
  }
}
