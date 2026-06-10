# mini-workflow

> 워크플로우를 **JSON DAG(그래프)로 표현**하고, 도메인과 분리된 **실행 엔진**이 위상정렬로 실행하는 "미니 n8n" 토이 프로젝트.
> React Flow로 노드를 끌어다 연결하면 NestJS 엔진이 트리거 → 조건분기 → 액션을 실행한다.

![mini-workflow 빌더](./docs/images/builder.png)

> 위 화면: `webhook → condition(temp > 30) → [true] 폭염 경보 / [false] 정상 → slack`.
> 좌측 팔레트는 서버 노드 레지스트리에서 자동 생성되고, 각 노드 카드에 설정값이 그대로 보인다. 조건은 true/false 핸들로 분기한다.

기획·운영 담당자가 백오피스에서 자동화를 **직접 조립**하게 만드는 게 동기다.
핵심 아이디어는 단 하나 — **워크플로우를 코드가 아니라 데이터로 표현하고, 그 데이터를 실행하는 엔진을 도메인과 완전히 분리한다.**
유저는 캔버스에서 노드를 끌어다 두지만, 실제로 만들어지는 건 아래 같은 JSON이다.

```jsonc
{
  "nodes": [
    { "id": "1", "type": "webhook" },
    { "id": "2", "type": "condition", "config": { "field": "value", "op": ">", "threshold": 100 } },
    { "id": "3", "type": "slack",     "config": { "text": "임계값 초과: {{value}}" } }
  ],
  "edges": [
    { "from": "1", "to": "2" },
    { "from": "2", "to": "3", "label": "true" }   // 조건이 true일 때만 slack
  ]
}
```

엔진은 이 JSON만 안다. `value=150`이면 slack을 보내고, `value=50`이면 조건 분기에서 slack 노드를 잘라낸다(skip).

---

## 아키텍처

```
┌─────────────┐   POST /hooks/:id        ┌──────────────────────────────┐
│ React Flow  │   POST /workflows/:id/run│            api (:3001)        │
│  빌더(:5173)│ ───────────────────────▶ │  CRUD · /node-types · 트리거  │
└─────────────┘                          └───────────────┬──────────────┘
       ▲  GET /node-types (팔레트 자동 생성)              │ Execution 생성
       │  GET /executions/:id (결과 폴링)                 ▼
       │                              ┌──────────────────────────────┐
       │                              │   BullMQ 큐 (Redis)           │
       │                              └───────────────┬──────────────┘
┌─────────────┐  cron 발화 → 트리거                    ▼
│  scheduler  │ ─────────────────────▶  ┌──────────────────────────────┐
│ (동적 cron) │                          │           worker             │
└─────────────┘                          │  WorkflowEngine.run()        │
                                         │  위상정렬 → 노드 실행 → 기록 │
                                         └───────────────┬──────────────┘
                                                         ▼
                                              SQLite (Workflow / Execution
                                                      / NodeExecution)
```

모든 앱은 `libs/core` 하나를 공유한다. **엔진·노드 레지스트리·엔티티·큐가 전부 core에 있고**, 세 앱(api/scheduler/worker)은 그걸 다른 진입점에서 import할 뿐이다.

```
mini-workflow/
├── server/                       # NestJS 모노레포
│   ├── libs/core/                # ★ 도메인 비의존 코어
│   │   ├── engine/               #   node.types · @WorkflowNodeDef+NodeRegistry · workflow.engine(+spec)
│   │   ├── entities/             #   Workflow / Execution / NodeExecution
│   │   ├── nodes/                #   webhook·cron·condition·transform·slack·http·log·queue-trigger
│   │   ├── queue/                #   BullMQ 모듈 · 타입세이프 프로듀서 · 중앙 retry 옵션
│   │   ├── mcp/                  #   MCP 브릿지: tools/list → 동적 노드 등록
│   │   └── services/             #   WorkflowService(트리거) · ExecutionService(엔진 구동)
│   ├── apps/api/                 # 워크플로우 CRUD · 노드 타입 · webhook/수동 실행 · 결과 조회
│   ├── apps/scheduler/           # cron 노드를 동적 등록 → 발화 시 큐 적재
│   ├── apps/worker/              # BullMQ consumer → 엔진 실행 + 재시도
│   ├── mcp/demo-mcp-server.mjs   # 자기완결 데모 MCP 서버 (uppercase/word_count)
│   └── mcp-servers.json          # 연결할 MCP 서버 설정
├── web/                          # Vite + React + React Flow 빌더
├── docker-compose.yml            # Redis
└── docs/SPEC.md                  # 아키텍처 심화 문서
```

---

## 두 개의 기술적 심장

### 1. 실행 엔진 — `server/libs/core/src/engine/workflow.engine.ts`

JSON 그래프를 받아 **검증 → 사이클 검출 → 위상정렬 → 순차 실행 → output을 다음 노드 input으로 전달**한다.
조건분기의 prune은 **"죽은 엣지(dead-edge)" 모델**로 처리한다 — 노드를 죽이는 게 아니라 엣지를 죽인다.

```
deadEdges = ∅
for nodeId in 위상정렬(order):
   if 들어오는 엣지가 전부 dead → skip (그 노드의 out-edge도 dead로 전파)
   input  = 살아있는 상류 엣지의 output 병합
   result = registry.get(type).execute({ config, input, payload })
   if result.branch != null:   # condition
      label != branch 인 out-edge를 dead로
   on error:                   # 실패
      out-edge 전부 dead → 하류 skip, 전체 status=failed
```

> **왜 노드가 아니라 엣지를 죽이나:** condition 노드는 항상 성공 실행돼 skip되지 않는다. "부모 노드가 skip됐나"로 판단하면 false 가지가 영영 안 잘린다. 끊긴 것은 *엣지*이므로 엣지를 죽이고, 노드는 진입 엣지가 전부 죽었을 때만 skip한다. → **다이아몬드 재병합**(한 가지만 죽어도 join 노드는 다른 활성 경로로 생존)이 공짜로 옳게 처리된다.

엔진은 `NodeRegistry`만 주입받는 거의 순수 로직이라 단위 테스트로 증명한다 — `workflow.engine.spec.ts` (7개).

### 2. 플러그인 확장성 — `server/libs/core/src/engine/workflow-node.decorator.ts`

trigger / processor / action 모든 노드가 인터페이스 하나(`WorkflowNode`)로 통일된다.
`@WorkflowNodeDef`를 붙인 클래스를 `DiscoveryModule`이 부팅 시 자동 수집해 `NodeRegistry`에 등록한다.

```ts
@WorkflowNodeDef('slack', 'action')
@Injectable()
export class SlackNode implements WorkflowNode {
  readonly type = 'slack';
  readonly kind = 'action' as const;
  readonly title = 'Slack';
  async execute(ctx: NodeContext): Promise<NodeResult> { /* ... */ }
}
```

**새 노드 추가 = 클래스 하나 + providers 배열에 한 줄.** 엔진/switch문은 절대 안 건드린다.
게다가 이 레지스트리는 `GET /node-types`로 노출되고, **React 빌더의 팔레트가 거기서 자동 생성**된다 — 새 노드를 추가하면 UI에도 자동으로 나타난다.

### 3. MCP 브릿지 — `server/libs/core/src/mcp/`

확장성을 한 단계 끌어올린 부분. **MCP 서버에 연결해 그 `tools/list`를 읽고, 각 tool을 워크플로우 노드로 자동 등록**한다.
MCP의 tool 모델이 우리 노드 모델과 거의 1:1이라 변환이 자연스럽다:

![MCP 노드를 포함한 워크플로우](./docs/images/builder-mcp.png)

> 위 화면: `Word Count`(`mcp:demo:word_count`)·`Uppercase`(`mcp:demo:uppercase`)는 **MCP 서버의 tool이 자동으로 노드가 된 것**.
> 코드 한 줄 안 짜고 MCP 서버만 꽂으면 팔레트에 노드로 나타나 워크플로우에 섞어 쓸 수 있다.


| MCP `tools/list` | 우리 `NodeRegistry` |
|---|---|
| `name` | `type` (`mcp:<server>:<tool>`) |
| `title` / `description` | `title` |
| `inputSchema` (JSON Schema) | `configFields` |
| `tools/call(name, args)` | `execute({ config })` |

```
MCP 서버 ── tools/list ──▶ McpBridgeService ──▶ NodeRegistry.registerDynamic
                                                      ↓
                                         /node-types ─▶ React 팔레트에 자동 노출
                                         엔진 실행 시 ─▶ client.callTool
```

→ **MCP 서버 하나 꽂으면 그 tool 전부가 팔레트에 노드로 쏟아진다.** 통합마다 노드를 짜는 대신, MCP 생태계를 그대로 상속.
- 연결 대상은 `server/mcp-servers.json`에서 설정 (없으면 브릿지는 no-op).
- 기본 제공: 자기완결적 데모 MCP 서버(`server/mcp/demo-mcp-server.mjs`, `uppercase`/`word_count`) — 키·네트워크 불필요.
  이건 "우리가 MCP 서버를 만들고(provider) + mini-n8n이 그걸 소비해 노드로 펼친다(consumer)"를 한 번에 보여준다.
- 외부 서버(filesystem/github 등)도 `command`/`args`만 추가하면 동일하게 노드로 들어온다.

> 토이 한계: api·worker가 각자 MCP 서버 프로세스를 띄운다(프로세스당 1 연결). 프로덕션이라면 worker만 라이브 연결,
> api는 tool 메타데이터를 캐시하는 식으로 분리하는 게 맞다.

---

## 실행 방법

```bash
# 1) Redis (호스트 6383 → 컨테이너 6379. 6379 충돌 회피용 포트)
docker compose up -d

# 2) 서버 (server/에서, 각각 별도 터미널)
cd server && npm install
npm run start:api          # :3001
npm run start:worker
npm run start:scheduler

# 3) 웹 빌더
cd web && npm install && npm run dev    # http://localhost:5173
```

빌더에서 `webhook → condition(value > 100) → slack`을 그린다(조건 노드는 **true/false 핸들**로 분기를 연결).
우측 패널의 payload에 `{ "value": 150 }`을 넣고 **Run** → slack 노드가 초록(success), `{ "value": 50 }` → 조건 false → slack 노드가 회색(**skipped**, 미발송).
노드들은 실행 상태별 색으로 칠해지고, 결과 패널에 노드별 status가 뜬다.

> `slack`의 webhookUrl을 비워두면 실제 전송 없이 로그만 남기는 **dry-run**으로 동작하므로, Slack 설정 없이도 데모가 돌아간다.

---

## 검증

```bash
cd server && npm test     # 단위 테스트 12개 (엔진 7 + MCP 스키마 변환 5)
```

| 항목 | 내용 |
|---|---|
| **엔진 단위 테스트** | 위상정렬 순서 · 사이클 거부 · 조건분기 prune · **다이아몬드 재병합** · unlabeled 무조건 전달 · input 병합 · 실패 전파 |
| **레지스트리 자동등록** | `/node-types`가 노드를 자동 노출 → 빌더 팔레트로 (static 8 + MCP 동적) |
| **조건분기 (핵심)** | `value:150` → slack success / `value:50` → slack **skipped**(미발송) |
| **Cron 경로** | scheduler가 cron 노드를 동적 등록 → 발화 → 큐 → worker 실행 |
| **BullMQ 재시도** | 실패 노드 → 지수 백오프 3회 재시도 → `NodeExecution.attempts` 기록, 전체 `failed` |
| **MCP 브릿지** | 데모 MCP 서버 연결 → `mcp:demo:uppercase`·`word_count` 노드 자동 등록 → 엔진이 `callTool` 실행 |

---

## 확장 포인트 (설계만, 의도적으로 토이 범위 밖)

- **메시지큐/이벤트 트리거** — `QueueTriggerNode` 스텁. 브로커(Kafka/SQS/Redis Streams) 리스너를 노드 인터페이스로 한 겹 감싸면 끝. 자동등록 덕에 엔진은 안 건드린다.
- **노드 추가** — `AINode`(요약/분류), `NotionNode`, `EmailNode` 등 전부 `@WorkflowNodeDef` 하나씩.
- **노드별 resume / 멱등성** — 현재 재시도는 DAG 전체 재실행(부작용 중복 가능). 성공 노드 output을 캐시해 실패 지점부터 재개하면 중복 없이 재시도(n8n 방식).
- **워크플로우 버전관리** — `Workflow.version`은 이미 증가식. 실행이 특정 version을 가리키게 확장.

자세한 아키텍처·데이터 모델·트레이드오프는 [`docs/SPEC.md`](./docs/SPEC.md) 참고.

---

## 기술 스택

NestJS 모노레포 · TypeORM + SQLite · BullMQ + Redis · `@nestjs/schedule` · React + Vite + React Flow
