/**
 * 실행 엔진 단위 테스트 (발표 때 라이브로 돌릴 것)
 *
 * 증명 항목:
 *   1.   위상정렬 — 상류가 항상 하류보다 먼저 실행된다
 *   2.   사이클 그래프는 거부된다 (DAG 보장)
 *   3.   조건분기 — 선택 안 된 라벨의 하류는 prune(skip)된다
 *   3-b. 다이아몬드 재병합 — 한 가지가 prune돼도 다른 활성 경로의 join 노드는 산다 (dead-edge 모델 핵심)
 *   3-c. unlabeled 엣지는 분기 결정과 무관하게 항상 전달된다
 *   4.   input 병합 — 상류 output이 다음 노드 input으로 전달된다
 *   5.   노드 실패 시 하류 skip + 전체 status=failed
 *
 * NodeRegistry를 실제 DiscoveryModule 없이 가짜로 주입해 엔진만 격리 테스트한다.
 */

import { NodeRegistry } from './workflow-node.decorator';
import { WorkflowEngine } from './workflow.engine';
import { NodeContext, NodeResult, WorkflowDefinition, WorkflowNode } from './node.types';

/** 테스트용 인라인 노드 + 가짜 레지스트리 */
function makeRegistry(
  nodes: Record<string, Partial<WorkflowNode> & { run?: (ctx: NodeContext) => NodeResult }>,
): NodeRegistry {
  const map = new Map<string, WorkflowNode>();
  for (const [type, n] of Object.entries(nodes)) {
    map.set(type, {
      type,
      kind: n.kind ?? 'processor',
      title: type,
      execute: async (ctx) => (n.run ? n.run(ctx) : { output: {} }),
    });
  }
  return {
    get: (t: string) => {
      const node = map.get(t);
      if (!node) throw new Error(`unregistered: ${t}`);
      return node;
    },
    has: (t: string) => map.has(t),
    registeredTypes: () => [...map.keys()],
  } as unknown as NodeRegistry;
}

describe('WorkflowEngine', () => {
  it('1. 위상정렬: 상류가 하류보다 먼저 실행된다', async () => {
    const executed: string[] = [];
    const registry = makeRegistry({
      a: { kind: 'trigger', run: () => (executed.push('1'), { output: {} }) },
      b: { run: () => (executed.push('2'), { output: {} }) },
      c: { run: () => (executed.push('3'), { output: {} }) },
    });
    // 일부러 def.nodes 순서를 실행순서와 다르게 둔다: c, a, b
    const def: WorkflowDefinition = {
      nodes: [
        { id: '3', type: 'c' },
        { id: '1', type: 'a' },
        { id: '2', type: 'b' },
      ],
      edges: [
        { from: '1', to: '2' },
        { from: '2', to: '3' },
      ],
    };
    const res = await new WorkflowEngine(registry).run(def);

    expect(res.status).toBe('success');
    expect(executed).toEqual(['1', '2', '3']); // 정의 순서와 무관하게 1 → 2 → 3 보장
  });

  it('2. 사이클 그래프는 거부된다', async () => {
    const registry = makeRegistry({ x: {}, y: {} });
    const def: WorkflowDefinition = {
      nodes: [
        { id: '1', type: 'x' },
        { id: '2', type: 'y' },
      ],
      edges: [
        { from: '1', to: '2' },
        { from: '2', to: '1' }, // 사이클
      ],
    };
    await expect(new WorkflowEngine(registry).run(def)).rejects.toThrow(/사이클/);
  });

  it('3. 조건분기: false 가지의 하류는 skip된다', async () => {
    const registry = makeRegistry({
      start: { kind: 'trigger', run: () => ({ output: {} }) },
      cond: { run: () => ({ output: {}, branch: 'true' }) },
      onTrue: { kind: 'action', run: () => ({ output: { ran: 'true' } }) },
      onFalse: { kind: 'action', run: () => ({ output: { ran: 'false' } }) },
    });
    const def: WorkflowDefinition = {
      nodes: [
        { id: '1', type: 'start' },
        { id: '2', type: 'cond' },
        { id: '3', type: 'onTrue' },
        { id: '4', type: 'onFalse' },
      ],
      edges: [
        { from: '1', to: '2' },
        { from: '2', to: '3', label: 'true' },
        { from: '2', to: '4', label: 'false' },
      ],
    };
    const res = await new WorkflowEngine(registry).run(def);

    const byId = Object.fromEntries(res.records.map((r) => [r.nodeId, r.status]));
    expect(byId['3']).toBe('success'); // true 가지 실행
    expect(byId['4']).toBe('skipped'); // false 가지 prune
    expect(res.status).toBe('success');
  });

  it('3-b. 다이아몬드 재병합: 한 가지가 prune돼도 다른 활성 경로의 join 노드는 산다', async () => {
    const registry = makeRegistry({
      cond: { run: () => ({ output: {}, branch: 'true' }) }, // true 선택 → B(false) prune
      A: { kind: 'action', run: () => ({ output: { from: 'A' } }) },
      B: { kind: 'action', run: () => ({ output: { from: 'B' } }) },
      C: { kind: 'action', run: () => ({ output: {} }) },
    });
    const def: WorkflowDefinition = {
      nodes: [
        { id: '1', type: 'cond' },
        { id: '2', type: 'A' },
        { id: '3', type: 'B' },
        { id: '4', type: 'C' },
      ],
      edges: [
        { from: '1', to: '2', label: 'true' },
        { from: '1', to: '3', label: 'false' },
        { from: '2', to: '4' },
        { from: '3', to: '4' },
      ],
    };
    const res = await new WorkflowEngine(registry).run(def);

    const byId = Object.fromEntries(res.records.map((r) => [r.nodeId, r.status]));
    expect(byId['2']).toBe('success'); // A: true 가지
    expect(byId['3']).toBe('skipped'); // B: false 가지 prune
    expect(byId['4']).toBe('success'); // C(join): A 경로가 살아있어 실행됨 ← dead-edge 모델 핵심
    expect(res.status).toBe('success');
  });

  it('3-c. unlabeled 엣지는 분기 결정과 무관하게 prune되지 않는다', async () => {
    const registry = makeRegistry({
      cond: { run: () => ({ output: {}, branch: 'true' }) },
      always: { kind: 'action', run: () => ({ output: {} }) },
      onFalse: { kind: 'action', run: () => ({ output: {} }) },
    });
    const def: WorkflowDefinition = {
      nodes: [
        { id: '1', type: 'cond' },
        { id: '2', type: 'always' },
        { id: '3', type: 'onFalse' },
      ],
      edges: [
        { from: '1', to: '2' }, // label 없음 → 무조건 전달
        { from: '1', to: '3', label: 'false' },
      ],
    };
    const res = await new WorkflowEngine(registry).run(def);

    const byId = Object.fromEntries(res.records.map((r) => [r.nodeId, r.status]));
    expect(byId['2']).toBe('success');
    expect(byId['3']).toBe('skipped');
  });

  it('4. input 병합: 상류 output이 하류 input으로 전달된다', async () => {
    let seenInput: Record<string, any> = {};
    const registry = makeRegistry({
      src: { kind: 'trigger', run: () => ({ output: { value: 42 } }) },
      sink: {
        kind: 'action',
        run: (ctx) => {
          seenInput = ctx.input;
          return { output: {} };
        },
      },
    });
    const def: WorkflowDefinition = {
      nodes: [
        { id: '1', type: 'src' },
        { id: '2', type: 'sink' },
      ],
      edges: [{ from: '1', to: '2' }],
    };
    await new WorkflowEngine(registry).run(def, { fromTrigger: true });

    expect(seenInput).toMatchObject({ value: 42, fromTrigger: true });
  });

  it('5. 노드 실패 시 하류는 skip되고 전체 status=failed', async () => {
    const registry = makeRegistry({
      start: { kind: 'trigger', run: () => ({ output: {} }) },
      boom: {
        run: () => {
          throw new Error('의도적 실패');
        },
      },
      after: { kind: 'action', run: () => ({ output: {} }) },
    });
    const def: WorkflowDefinition = {
      nodes: [
        { id: '1', type: 'start' },
        { id: '2', type: 'boom' },
        { id: '3', type: 'after' },
      ],
      edges: [
        { from: '1', to: '2' },
        { from: '2', to: '3' },
      ],
    };
    const res = await new WorkflowEngine(registry).run(def);

    const byId = Object.fromEntries(res.records.map((r) => [r.nodeId, r.status]));
    expect(byId['2']).toBe('failed');
    expect(byId['3']).toBe('skipped');
    expect(res.status).toBe('failed');
  });
});
