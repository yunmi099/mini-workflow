# 아키텍처 — mini-workflow

> 프로젝트 소개·실행법은 [루트 README](../README.md)에 있다. 이 문서는 내부 구조·데이터 모델·설계 트레이드오프를 다룬다.

---

## 1. 핵심 아이디어

**워크플로우를 데이터(JSON 그래프)로 표현하고, 도메인과 완전히 분리된 실행 엔진이 그 그래프를 실행한다.**
유저는 React Flow 캔버스에서 노드를 끌어다 두지만 실제로는 `definitionJson`을 만드는 것이고, 엔진은 그 JSON만 안다.

```
워크플로우 = DAG(방향성 비순환 그래프)

trigger(시작) → processor(가공/분기) → action(출력)
   webhook         조건분기 / transform   slack / http / log
   cron
   queue(스텁)
```

도메인 색을 일부러 뺀 일반화 모델이라(숫자/임계값 기반), 같은 엔진 위에 어떤 업무 자동화든 노드만 추가해 올릴 수 있다.

---

## 2. 모노레포 구조

```
server/
├── nest-cli.json                 # projects: api, scheduler, worker + core(lib), webpack 번들
├── libs/core/                    # 도메인 0 의존 코어 (3개 앱이 공유)
│   ├── engine/                   #   node.types · workflow-node.decorator · workflow.engine(+spec)
│   ├── entities/                 #   Workflow · Execution · NodeExecution
│   ├── nodes/                    #   8개 노드 + nodes.module
│   ├── queue/                    #   queue.module · queue.producer · queue.constants
│   ├── services/                 #   workflow.service · execution.service
│   └── core.module.ts            #   TypeORM(SQLite) + Queue + Nodes + Services 묶음
└── apps/
    ├── api/                      # 컨트롤러: CRUD · /node-types · 트리거 · 결과 조회
    ├── scheduler/                # CronRegistrar: cron 노드 동적 등록
    └── worker/                   # WorkflowProcessor: BullMQ consumer
```

- DB는 SQLite 단일 파일 → 3개 앱이 같은 파일 공유 (`@core`의 `CoreModule`이 `TypeOrmModule.forRoot({ type: 'better-sqlite3' })`).
- `@core` path alias로 lib을 import하고, 빌드는 webpack 번들이라 `dist/apps/*/main.js`를 `node`로 바로 실행 가능.

계층 분리:

```
Controller (api)  →  WorkflowService / ExecutionService (core)
                          ↓
                     WorkflowEngine (core: 도메인 0 의존, 그래프 실행)
                          ↓
                     NodeRegistry → WorkflowNode (core: 플러그인)
                          ↓
                     Repository → Entity (core: SQLite)
```

---

## 3. 데이터 모델 — `libs/core/src/entities`

```ts
// Workflow — definition(그래프)을 데이터로 들고 있는 게 핵심
Workflow { id, name, version, definition: { nodes, edges }, status: 'active'|'draft', createdAt }

// definition 스키마
{ nodes: [{ id, type, config }], edges: [{ from, to, label? }] }
//   label?: 조건분기에서 'true'|'false' 같은 분기 라벨 (없으면 무조건 전달)

// Execution — 워크플로우 1회 실행
Execution { id, workflowId, status: 'pending'|'running'|'success'|'failed',
            triggerPayload, startedAt, finishedAt }

// NodeExecution — 노드별 실행 기록 (재시도/관찰성)
NodeExecution { id, executionId, nodeId, type, status, input, output,
                error?, attempts, finishedAt }
```

엔티티는 `constructor(partial?) { Object.assign(this, partial) }` 패턴. `definition`/`payload`/`input`/`output`은 `simple-json` 컬럼으로 SQLite에 JSON 직렬화 저장.

---

## 4. 노드 플러그인 모델 (★ 확장성) — `libs/core/src/engine`

모든 노드가 인터페이스 하나로 통일된다.

```ts
type NodeKind = 'trigger' | 'processor' | 'action';

interface NodeContext {
  config: Record<string, any>;   // 노드 정의의 config
  input: Record<string, any>;    // 상류 노드들의 output 병합 (+ payload)
  payload: Record<string, any>;  // 트리거 최초 payload (그래프 전체 공유)
}
interface NodeResult {
  output: Record<string, any>;   // 다음 노드로 전달
  branch?: string;               // condition 노드: 활성화할 edge label
}
interface WorkflowNode {
  readonly type: string;         // 'cron' | 'condition' | 'slack' ...
  readonly kind: NodeKind;
  readonly title: string;        // UI 표시명
  readonly configFields?: [...]; // 빌더가 config 폼을 그릴 힌트
  execute(ctx: NodeContext): Promise<NodeResult>;
}
```

**자동 등록 (표준 NestJS `DiscoveryModule` 패턴):**
- `@WorkflowNodeDef('slack', 'action')` → `SetMetadata`
- `NodeRegistry`가 `OnModuleInit`에서 `DiscoveryService`로 모든 provider를 스캔 → 메타데이터가 붙은 것을 `Map<type, WorkflowNode>`에 등록
- **새 노드 = 클래스 작성 + `nodes.module.ts`의 providers 배열에 한 줄.** 엔진/switch문 수정 0.
- `NodeRegistry.describe()` → `GET /node-types` → **React 빌더 팔레트가 자동 생성**. 노드를 추가하면 UI에도 자동으로 나타난다.

| kind | 노드 | 비고 |
|---|---|---|
| trigger | `webhook`, `cron` | 실동작 |
| trigger | `queue-trigger` | **스텁** — 메시지큐/이벤트 구독을 노드로 감싸는 확장 포인트 |
| processor | `condition` | input 비교 → `branch: 'true'\|'false'` |
| processor | `transform` | input에 필드 추가({{token}} 치환) |
| action | `slack` | Incoming Webhook POST (URL 비우면 dry-run 로그) |
| action | `http`, `log` | 범용 HTTP / 콘솔 로그 |

### 4.1 MCP 브릿지 — `libs/core/src/mcp/`

같은 플러그인 모델을 한 단계 확장한 것. **MCP 서버에 연결해 `tools/list`를 읽고, 각 tool을
동적 WorkflowNode로 등록**한다(`McpBridgeService`, `OnModuleInit`). MCP의 tool 모델이 우리 노드
모델과 거의 1:1이라 변환이 자연스럽다:

| MCP `tools/list` | WorkflowNode |
|---|---|
| `name` | `type` = `mcp:<server>:<tool>` |
| `title`/`description` | `title` |
| `inputSchema` (JSON Schema) | `configFields` (`schema-to-fields.ts`) |
| `tools/call(name, args)` | `execute({ config })` → `client.callTool` |

- 정적 노드(@WorkflowNodeDef 스캔)와 동적 노드(MCP)는 `NodeRegistry`에서 동일 취급
  (`registerDynamic`, `describe().source = 'static' | 'mcp'`).
- 연결 대상은 `server/mcp-servers.json`(`{ servers: [{ name, command, args, kind? }] }`).
  파일이 없으면 브릿지는 no-op → MCP는 옵트인.
- `execute`는 config의 `{{token}}`을 input으로 치환한 뒤 `callTool` → 결과 text를 `output.mcpResult`로.
- 자기완결 데모 서버 `server/mcp/demo-mcp-server.mjs`(`uppercase`/`word_count`, 무상태)를 함께 제공 →
  "우리가 MCP 서버를 만들고(provider) + mini-n8n이 소비해 노드로 펼친다(consumer)"를 한 번에 시연.
- ⚠️ 토이 한계: api·worker가 각자 MCP 서버 프로세스를 스폰(프로세스당 1 연결). 프로덕션이라면
  worker만 라이브 연결, api는 메타데이터 캐시로 분리.
- ⚠️ MCP SDK는 ESM-only. nest **webpack 번들**이 ESM 의존성을 묶어주므로 정적 import로 동작한다.

> 방향 정리: "MCP **서버**를 만든다"=우리 기능을 LLM에 노출(provider). "tool list를 mini-n8n에
> 노출"=mini-n8n이 MCP **클라이언트**로 외부 서버를 소비(consumer, =이 브릿지). 이 프로젝트는 둘 다 한다.

---

## 5. 실행 엔진 (★ 심장) — `libs/core/src/engine/workflow.engine.ts`

```
run(definition, payload):
  1. validate            노드 id 중복 · 고아 엣지 · 미등록 type 조기 검출
  2. detectCycle         Kahn 알고리즘 — 위상정렬로 전부 소진 못 하면 사이클 → 거부 (DAG 보장)
  3. topoSort            진입차수 기반 위상정렬 → 실행 순서
  4. execute (순차, dead-edge 모델):
       deadEdges = ∅                       # 죽은 엣지 집합(노드 집합 아님 ← 핵심)
       for nodeId in order:
         inEdges = nodeId의 incoming 엣지
         if inEdges 비어있지 않고 전부 deadEdges에 있음:   # 모든 진입로가 끊김
            status='skipped'; nodeId의 out-edge 전부 deadEdges에 추가; continue
         input  = (살아있는 상류 엣지들).map(출처 노드 output) 병합 + payload
         result = await registry.get(type).execute({ config, input, payload })
         outputs[nodeId] = result.output
         if result.branch != null:           # 조건분기
            label != branch 인 out-edge를 deadEdges에 추가
         on error:                           # 노드 실패
            failed=true; nodeId의 out-edge 전부 deadEdges에 추가
         NodeExecution 기록 (onNodeComplete 콜백으로 영속화 위임)
  5. status = 실패 노드 없으면 'success', 있으면 'failed'
```

**왜 "노드 skip" 집합이 아니라 "dead-edge" 집합인가:**
condition 노드는 항상 성공 실행돼 skip되지 않는다. "부모 노드가 skip됐는지"로 판단하면 비선택 가지의 자식이 영영 prune되지 않는다(= false 가지의 slack이 발송돼버리는 버그). 끊긴 것은 *엣지*이므로 엣지를 죽인다. 노드는 진입 엣지가 전부 죽었을 때만 skip된다.
→ **다이아몬드 재병합**(한 가지만 죽어도 join 노드는 다른 활성 경로로 생존)이 공짜로 옳게 처리된다.

엔진은 `NodeRegistry`만 주입받는 거의 순수 로직이라, DB/큐 없이 단위 테스트로 증명한다 — `workflow.engine.spec.ts`:
위상정렬 순서 · 사이클 거부 · 조건분기 prune · 다이아몬드 재병합 · unlabeled 무조건 전달 · input 병합 · 실패 전파.

영속화(`NodeExecution` 저장)는 엔진이 직접 하지 않고 `onNodeComplete` 콜백으로 외부에 위임한다 → `ExecutionService`가 그 콜백에서 repository.save를 호출.

---

## 6. 트리거 → 큐 → 워커

| 트리거 | 어디서 | 흐름 |
|---|---|---|
| **webhook / 수동 실행** | `apps/api` | `POST /hooks/:id` 또는 `/workflows/:id/run` → `WorkflowService.trigger()` → `Execution(pending)` 생성 → 큐 적재 |
| **cron** | `apps/scheduler` | `CronRegistrar`가 부팅 시 active + cron 노드 워크플로우를 동적 등록 → 발화 시 webhook과 **동일 경로**로 `trigger()` |
| **메시지큐/이벤트** | (설계만) | `queue-trigger` 스텁 — 이벤트 리스너를 노드 인터페이스로 구현하면 끝 |

webhook과 cron이 `WorkflowService.trigger()` 한 지점으로 합류하는 게 포인트 — 트리거 종류가 늘어도 하류(큐/워커/엔진)는 그대로다.

**큐 + 워커** (`libs/core/src/queue`, `apps/worker`):
- `QueueProducer.enqueueRun(executionId)` → BullMQ `workflow-exec` 큐.
- 중앙 retry 옵션: `{ attempts: 3, backoff: { type: 'exponential', delay: 3000 } }`.
- `WorkflowProcessor`(`@Processor extends WorkerHost`)가 `ExecutionService.run()` 호출.

---

## 7. 재시도 의미와 한계

- 엔진은 노드 실패를 잡아 `status='failed'`로 **정상 return**한다(부분 결과를 기록하기 위해). 그래서 BullMQ 재시도를 걸려면 `WorkflowProcessor`가 `result.status === 'failed'`일 때 **명시적으로 `throw`** 한다. 그래야 `attemptsMade`가 증가하고, 그 값을 `NodeExecution.attempts`에 기록한다.
- ⚠️ **재시도 단위 = 워크플로우 전체.** `throw` 시 BullMQ는 job 전체를 재실행하므로 **DAG가 처음부터 다시 돈다.** 앞에서 이미 성공한 action(slack/email 등)은 재시도마다 **중복 실행**될 수 있다. (`ExecutionService.run`은 재실행 시 이전 `NodeExecution`을 지워 기록 중복은 막지만, 외부 부작용 자체는 막지 못한다.)
- → 프로덕션이라면 노드별 멱등성 키 또는 노드별 상태 resume(n8n 방식: 성공 노드 output을 캐시하고 실패 지점부터 재개)이 필요. 토이는 의도적 단순화로 남긴다.

---

## 8. 확장 포인트 (설계만, 토이 범위 밖)

- **메시지큐/이벤트 트리거**: `queue-trigger`가 브로커(Kafka/SQS/Redis Streams) 리스너를 `WorkflowNode`로 감싸기. 자동등록 덕에 엔진은 안 건드린다.
- **노드 추가**: `AINode`(요약/분류), `NotionNode`, `EmailNode` — 전부 `@WorkflowNodeDef` 하나씩.
- **노드별 resume / 멱등성**: §7 한계 해소.
- **워크플로우 버전관리**: `Workflow.version` 증가식 이미 설계. 실행이 특정 version을 가리키게.
- **인증/권한, transactional outbox**: 운영화 시 추가.

---

## 9. 검증

```bash
cd server && npm test     # 엔진 단위 테스트 7개
```

E2E: Redis 기동 → api/worker/scheduler 부팅 → 빌더에서 `webhook → condition → slack` 작성 → Run.
`value:150` → slack success / `value:50` → 조건 false → slack `skipped`. cron 노드를 두면 scheduler가 주기 발화. slack URL을 깨뜨리면 3회 재시도 후 `failed`(attempts=3).
