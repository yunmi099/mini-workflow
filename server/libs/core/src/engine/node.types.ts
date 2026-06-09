/**
 * 노드 플러그인 공통 인터페이스 (★ 심장 2 — 확장성)
 *
 * trigger / processor / action 모든 노드가 이 인터페이스 하나로 통일된다.
 * 실행 엔진(workflow.engine.ts)은 오직 이 인터페이스만 알고, 구체 노드는 전혀 모른다.
 * 새 노드 추가 = 이 인터페이스를 구현한 클래스에 @WorkflowNodeDef를 붙이는 것.
 */

export type NodeKind = 'trigger' | 'processor' | 'action';

/** 노드 실행에 들어오는 컨텍스트 */
export interface NodeContext {
  /** definitionJson에 정의된 이 노드의 config (예: slack의 webhookUrl) */
  config: Record<string, any>;
  /** 상류 노드들의 output을 병합한 입력 (+ 트리거 payload) */
  input: Record<string, any>;
  /** 트리거가 최초로 받은 payload (그래프 전체에서 공유) */
  payload: Record<string, any>;
}

/** 노드 실행 결과 */
export interface NodeResult {
  /** 다음(하류) 노드로 전달될 출력 */
  output: Record<string, any>;
  /**
   * 조건분기 노드만 사용. 활성화할 out-edge의 label을 지정한다.
   * 예: branch='true' 이면 label!=='true' 인 가지의 하류는 prune(skip)된다.
   * 일반 노드는 undefined를 반환(= 모든 out-edge로 전달).
   */
  branch?: string;
}

/** UI 빌더가 노드 팔레트를 그릴 때 쓰는 메타 (config 폼 힌트) */
export interface NodeConfigField {
  key: string;
  label: string;
  type: 'string' | 'number' | 'select';
  placeholder?: string;
  options?: string[];
}

/** 모든 워크플로우 노드가 구현하는 인터페이스 */
export interface WorkflowNode {
  /** 노드 종류 식별자. definitionJson의 node.type과 매칭된다. (예: 'cron', 'condition', 'slack') */
  readonly type: string;
  /** UI 분류 및 검증용 (트리거는 진입점만, action은 말단만 등) */
  readonly kind: NodeKind;
  /** UI에 보일 이름 */
  readonly title: string;
  /** 빌더가 config 입력 폼을 그리기 위한 필드 정의(선택) */
  readonly configFields?: NodeConfigField[];
  /**
   * 실제 실행 로직.
   * trigger 노드(cron/webhook 등)도 그래프의 진입점으로서 엔진이 위상정렬 첫 순서에 실행한다.
   * 이때 trigger는 보통 받은 payload를 그대로 output으로 흘린다(pass-through).
   */
  execute(ctx: NodeContext): Promise<NodeResult>;
}

/* ───────────────── definitionJson(그래프) 타입 ───────────────── */

export interface WorkflowNodeDefJson {
  id: string;
  type: string;
  config?: Record<string, any>;
}

export interface WorkflowEdge {
  from: string;
  to: string;
  /** 조건분기 라벨. 없으면 무조건 전달되는 엣지. */
  label?: string;
}

export interface WorkflowDefinition {
  nodes: WorkflowNodeDefJson[];
  edges: WorkflowEdge[];
}
