/**
 * 노드 자동 등록 (★ 심장 2 — 확장성)
 *
 * 표준 NestJS DiscoveryModule 패턴: 메타데이터 데코레이터로 표시된 provider를
 * 부팅 시 스캔해 Registry에 모은다. (이벤트 핸들러/스케줄 작업 자동등록에 흔히 쓰는 기법)
 *   @WorkflowNodeDef(type) → DiscoveryModule 스캔 → NodeRegistry 등록
 *
 * 효과: 새 노드를 추가할 때 엔진/팩토리/switch문을 건드릴 필요가 전혀 없다.
 *       @WorkflowNodeDef를 붙인 @Injectable 클래스를 모듈 provider에 넣기만 하면
 *       부팅 시 자동으로 레지스트리에 등록된다.
 */

import { Injectable, OnModuleInit, SetMetadata, Type } from '@nestjs/common';
import { DiscoveryService, Reflector } from '@nestjs/core';
import { NodeKind, WorkflowNode } from './node.types';

export const WORKFLOW_NODE_METADATA = 'WORKFLOW_NODE_METADATA';

export interface WorkflowNodeMetadata {
  type: string;
  kind: NodeKind;
}

/**
 * 노드 클래스에 붙이는 데코레이터.
 *
 * @example
 *   @WorkflowNodeDef('slack', 'action')
 *   @Injectable()
 *   export class SlackNode implements WorkflowNode { ... }
 */
export const WorkflowNodeDef = (type: string, kind: NodeKind): ClassDecorator =>
  SetMetadata(WORKFLOW_NODE_METADATA, { type, kind } satisfies WorkflowNodeMetadata);

/** UI 빌더가 팔레트를 그릴 때 받는 노드 설명 */
export interface NodeDescriptor {
  type: string;
  kind: NodeKind;
  title: string;
  configFields: WorkflowNode['configFields'];
  /** 정적(@WorkflowNodeDef) vs 런타임 동적(MCP 브릿지 등) 출처 */
  source: 'static' | 'mcp';
}

/**
 * 부팅 시 @WorkflowNodeDef가 붙은 모든 provider를 스캔해 type → 인스턴스 맵을 만든다.
 * 엔진은 registry.get(node.type) 으로만 노드를 가져온다.
 */
@Injectable()
export class NodeRegistry implements OnModuleInit {
  private readonly nodes = new Map<string, WorkflowNode>();
  /** 런타임 동적 등록(MCP 등) type 집합 — 출처 구분용 */
  private readonly dynamicTypes = new Set<string>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly reflector: Reflector,
  ) {}

  onModuleInit(): void {
    const providers = this.discovery.getProviders();

    for (const wrapper of providers) {
      const { instance } = wrapper;
      if (!instance || typeof instance !== 'object') continue;

      const metadata = this.reflector.get<WorkflowNodeMetadata>(
        WORKFLOW_NODE_METADATA,
        (instance as object).constructor as Type,
      );
      if (!metadata) continue;

      if (this.nodes.has(metadata.type)) {
        throw new Error(`[NodeRegistry] 노드 type 중복: '${metadata.type}'`);
      }
      this.nodes.set(metadata.type, instance as WorkflowNode);
    }
  }

  /**
   * 런타임에 노드를 등록한다(@WorkflowNodeDef 스캔 외 경로).
   * MCP 브릿지가 원격 tool을 WorkflowNode로 변환해 여기에 꽂는다.
   * → 엔진/팔레트는 정적 노드와 완전히 동일하게 취급한다.
   */
  registerDynamic(node: WorkflowNode): void {
    if (this.nodes.has(node.type)) {
      throw new Error(`[NodeRegistry] 노드 type 중복(dynamic): '${node.type}'`);
    }
    this.nodes.set(node.type, node);
    this.dynamicTypes.add(node.type);
  }

  get(type: string): WorkflowNode {
    const node = this.nodes.get(type);
    if (!node) {
      throw new Error(
        `[NodeRegistry] 등록되지 않은 노드 type: '${type}'. ` +
          `@WorkflowNodeDef('${type}', ...)가 붙은 provider가 모듈에 등록됐는지 확인하라.`,
      );
    }
    return node;
  }

  has(type: string): boolean {
    return this.nodes.has(type);
  }

  /** 디버깅/검증용: 등록된 모든 노드 type */
  registeredTypes(): string[] {
    return [...this.nodes.keys()];
  }

  /** UI 빌더용: 등록된 노드 메타데이터 목록 (레지스트리가 곧 팔레트가 된다) */
  describe(): NodeDescriptor[] {
    return [...this.nodes.values()].map((n) => ({
      type: n.type,
      kind: n.kind,
      title: n.title,
      configFields: n.configFields ?? [],
      source: this.dynamicTypes.has(n.type) ? 'mcp' : 'static',
    }));
  }
}
