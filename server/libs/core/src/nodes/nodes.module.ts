import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { NodeRegistry } from '../engine/workflow-node.decorator';
import { WorkflowEngine } from '../engine/workflow.engine';
import { WebhookNode } from './webhook.node';
import { CronNode } from './cron.node';
import { ConditionNode } from './condition.node';
import { TransformNode } from './transform.node';
import { SlackNode } from './slack.node';
import { HttpNode } from './http.node';
import { LogNode } from './log.node';
import { QueueTriggerNode } from './queue-trigger.node';

/**
 * 모든 노드 + 레지스트리 + 엔진을 한 모듈로 묶는다.
 *
 * ★ 새 노드 추가 = 클래스 작성 후 이 providers 배열에 한 줄 추가가 전부.
 *   엔진/스위치문은 절대 안 건드린다. NodeRegistry가 DiscoveryModule로 자동 수집한다.
 */
const NODES = [
  WebhookNode,
  CronNode,
  ConditionNode,
  TransformNode,
  SlackNode,
  HttpNode,
  LogNode,
  QueueTriggerNode,
];

@Module({
  imports: [DiscoveryModule],
  providers: [NodeRegistry, WorkflowEngine, ...NODES],
  exports: [NodeRegistry, WorkflowEngine],
})
export class NodesModule {}
