/**
 * 워크플로우 실행 엔진 (★ 심장 1)
 *
 * JSON 그래프 → DAG 검증 → 위상정렬 → 노드 하나씩 실행 → output을 다음 노드 input으로 전달.
 * 조건분기 노드가 branch를 반환하면, 선택 안 된 라벨의 하류 서브그래프를 prune(skip)한다.
 *
 * prune 모델: "죽은 엣지(dead-edge)" 집합으로 추적한다.
 *   - 엣지가 죽는 경우: ① condition이 안 고른 라벨 엣지 ② source 노드가 skip됨 ③ source 노드가 실패함
 *   - 노드 prune 조건: incoming 엣지가 있고, 그 전부가 dead일 때만 (incoming 없는 root는 항상 실행)
 *   - 위상정렬 순서라 노드 도달 시점엔 부모가 모두 처리됨 → 재귀 없이 실행 루프에서 한 번에 판정.
 *   - 다이아몬드 재병합: join 노드의 incoming 중 하나라도 살아있으면 실행된다.
 *
 * 설계 의도: 이 엔진은 NodeRegistry만 주입받는 거의 순수 로직이다.
 *   - 도메인/DB/큐를 전혀 모른다 → 단위 테스트로 위상정렬·사이클검출·분기를 증명할 수 있다.
 *   - 영속화(NodeExecution 저장)는 onNodeComplete 콜백으로 외부에 위임한다.
 */

import { Injectable } from '@nestjs/common';
import { NodeRegistry } from './workflow-node.decorator';
import { WorkflowDefinition, WorkflowEdge } from './node.types';

export type NodeRunStatus = 'success' | 'failed' | 'skipped';

export interface NodeRunRecord {
  nodeId: string;
  type: string;
  status: NodeRunStatus;
  input: Record<string, any>;
  output: Record<string, any> | null;
  branch?: string;
  error?: string;
}

export interface EngineResult {
  status: 'success' | 'failed';
  records: NodeRunRecord[];
  /** nodeId → output (성공 노드만) */
  outputs: Record<string, Record<string, any>>;
}

/** 노드 1개 실행이 끝날 때마다 호출(영속화 훅). 실제 앱에서 NodeExecution을 저장한다. */
export type OnNodeComplete = (record: NodeRunRecord) => void | Promise<void>;

@Injectable()
export class WorkflowEngine {
  constructor(private readonly registry: NodeRegistry) {}

  /**
   * 워크플로우 1회 실행.
   * @param def     definitionJson 파싱 결과
   * @param payload 트리거가 받은 최초 입력
   */
  async run(
    def: WorkflowDefinition,
    payload: Record<string, any> = {},
    onNodeComplete?: OnNodeComplete,
  ): Promise<EngineResult> {
    this.validate(def); // 1. 구조 검증 (고아 엣지 등)
    const order = this.topoSort(def); // 2~3. 사이클 검출 + 위상정렬

    const outgoing = this.groupEdges(def.edges); // from → edges[]
    const incoming = this.groupIncoming(def.edges); // to   → edges[]

    const outputs: Record<string, Record<string, any>> = {};
    const records: NodeRunRecord[] = [];
    const deadEdges = new Set<WorkflowEdge>(); // 죽은 엣지(엣지 객체 동일성으로 추적)
    let failed = false;

    /** 노드의 out-edge 전부를 dead로 표시(노드가 skip/실패했을 때). */
    const killAllOutgoing = (id: string) => {
      for (const edge of outgoing.get(id) ?? []) deadEdges.add(edge);
    };

    for (const nodeId of order) {
      const nodeDef = def.nodes.find((n) => n.id === nodeId)!; // topoSort가 존재 보장
      const inEdges = incoming.get(nodeId) ?? [];

      // 4-a. incoming이 있고 그 전부가 dead면 prune → skip 기록만 남기고, 하류로도 dead 전파
      if (inEdges.length > 0 && inEdges.every((e) => deadEdges.has(e))) {
        killAllOutgoing(nodeId);
        const rec: NodeRunRecord = {
          nodeId,
          type: nodeDef.type,
          status: 'skipped',
          input: {},
          output: null,
        };
        records.push(rec);
        await onNodeComplete?.(rec);
        continue;
      }

      // 4-b. 살아있는 상류 엣지의 output만 병합 → input
      const input = this.collectInput(inEdges, outputs, payload, deadEdges);

      // 4-c. 실행
      try {
        const node = this.registry.get(nodeDef.type);
        const result = await node.execute({
          config: nodeDef.config ?? {},
          input,
          payload,
        });
        outputs[nodeId] = result.output;

        // 4-d. 조건분기: 선택 안 된 라벨의 out-edge를 dead로 표시
        if (result.branch !== undefined) {
          for (const edge of outgoing.get(nodeId) ?? []) {
            if (edge.label !== undefined && edge.label !== result.branch) {
              deadEdges.add(edge);
            }
          }
        }

        const rec: NodeRunRecord = {
          nodeId,
          type: nodeDef.type,
          status: 'success',
          input,
          output: result.output,
          branch: result.branch,
        };
        records.push(rec);
        await onNodeComplete?.(rec);
      } catch (err) {
        failed = true;
        // 노드 실패 시 하류로 진행하지 않도록 out-edge 전부 dead (부분 결과는 기록됨)
        killAllOutgoing(nodeId);
        const rec: NodeRunRecord = {
          nodeId,
          type: nodeDef.type,
          status: 'failed',
          input,
          output: null,
          error: err instanceof Error ? err.message : String(err),
        };
        records.push(rec);
        await onNodeComplete?.(rec);
      }
    }

    return { status: failed ? 'failed' : 'success', records, outputs };
  }

  /* ───────────────── 1. 구조 검증 ───────────────── */

  private validate(def: WorkflowDefinition): void {
    if (!def.nodes?.length) throw new Error('워크플로우에 노드가 없습니다.');

    const ids = new Set(def.nodes.map((n) => n.id));
    if (ids.size !== def.nodes.length) {
      throw new Error('노드 id가 중복되었습니다.');
    }
    for (const edge of def.edges ?? []) {
      if (!ids.has(edge.from)) throw new Error(`엣지 from이 존재하지 않는 노드: '${edge.from}'`);
      if (!ids.has(edge.to)) throw new Error(`엣지 to가 존재하지 않는 노드: '${edge.to}'`);
    }
    // 등록되지 않은 노드 type 조기 검출
    for (const node of def.nodes) {
      if (!this.registry.has(node.type)) {
        throw new Error(`등록되지 않은 노드 type: '${node.type}' (node id=${node.id})`);
      }
    }
  }

  /* ───────────────── 2~3. 사이클 검출 + 위상정렬 (Kahn) ───────────────── */

  /**
   * Kahn 알고리즘: 진입차수 0인 노드부터 제거해 나간다.
   * 모든 노드를 소진하지 못하면(= 남은 노드가 있으면) 사이클이 존재 → 에러.
   */
  private topoSort(def: WorkflowDefinition): string[] {
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();

    for (const node of def.nodes) {
      inDegree.set(node.id, 0);
      adj.set(node.id, []);
    }
    for (const edge of def.edges ?? []) {
      adj.get(edge.from)!.push(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }

    // 진입차수 0인 노드를 큐에 (입력 순서 안정성 위해 def.nodes 순서 유지)
    const queue = def.nodes.filter((n) => inDegree.get(n.id) === 0).map((n) => n.id);
    const order: string[] = [];

    while (queue.length) {
      const id = queue.shift()!;
      order.push(id);
      for (const next of adj.get(id)!) {
        const deg = inDegree.get(next)! - 1;
        inDegree.set(next, deg);
        if (deg === 0) queue.push(next);
      }
    }

    if (order.length !== def.nodes.length) {
      const remaining = def.nodes.map((n) => n.id).filter((id) => !order.includes(id));
      throw new Error(`사이클이 감지되었습니다(DAG 아님). 관련 노드: ${remaining.join(', ')}`);
    }
    return order;
  }

  /* ───────────────── 4. 실행 보조 ───────────────── */

  private groupEdges(edges: WorkflowEdge[] = []): Map<string, WorkflowEdge[]> {
    const map = new Map<string, WorkflowEdge[]>();
    for (const edge of edges) {
      if (!map.has(edge.from)) map.set(edge.from, []);
      map.get(edge.from)!.push(edge);
    }
    return map;
  }

  private groupIncoming(edges: WorkflowEdge[] = []): Map<string, WorkflowEdge[]> {
    const map = new Map<string, WorkflowEdge[]>();
    for (const edge of edges) {
      if (!map.has(edge.to)) map.set(edge.to, []);
      map.get(edge.to)!.push(edge);
    }
    return map;
  }

  /**
   * 살아있는 상류 엣지의 output만 병합. payload를 베이스로 깔고 상류 output을 덮어쓴다.
   * dead 엣지(끊긴 분기/실패·skip된 상류)는 제외해 죽은 경로의 output이 섞이지 않게 한다.
   */
  private collectInput(
    incomingEdges: WorkflowEdge[],
    outputs: Record<string, Record<string, any>>,
    payload: Record<string, any>,
    deadEdges: Set<WorkflowEdge>,
  ): Record<string, any> {
    const merged: Record<string, any> = { ...payload };
    for (const edge of incomingEdges) {
      if (deadEdges.has(edge)) continue;
      const upstream = outputs[edge.from];
      if (upstream) Object.assign(merged, upstream);
    }
    return merged;
  }
}
