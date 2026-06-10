# 노드 가이드 — kind / type / 사용법

> 아키텍처·엔진 원리는 [SPEC.md](./SPEC.md), 실행법은 [루트 README](../README.md) 참고.
> 이 문서는 **워크플로우를 구성하는 노드를 어떻게 세팅하는가**에 집중한다.

---

## 1. "종류(kind)"와 "노드(type)"는 다른 층위다

헷갈리기 쉬운데, 두 개념이 섞여 있다.

- **kind** = 역할 분류 (3가지 큰 묶음): `trigger` / `processor` / `action`
- **type** = 실제 노드 (8개): `webhook`, `cron`, `condition`, `slack` …

`condition`은 노드(type)이고, 그 노드의 kind는 `processor`다.
즉 **kind는 "이 노드가 워크플로우에서 어느 자리에 서는가"** 를 나타내는 분류일 뿐이다.

```
trigger(시작점)  →  processor(중간 가공/분기)  →  action(끝, 바깥에 영향)
 "언제 시작?"          "데이터 만지기"               "실제로 뭔가 함"
```

| kind | 자리 | 들어오는 엣지 | 나가는 엣지 | 하는 일 |
|---|---|---|---|---|
| `trigger` | 맨 앞 (진입점) | 없음 | 있음 | payload를 받아 하류로 흘림 |
| `processor` | 중간 | 있음 | 있음 | input을 가공하거나 분기 |
| `action` | 맨 끝 (말단) | 있음 | 보통 없음 | 바깥세상에 영향 (Slack/HTTP/Log) |

---

## 2. 8개 노드 전체 설정표

각 노드를 `definition.nodes`에 넣을 때 **`config`에 뭘 넣어야 하는지**가 핵심이다.

| type | kind | config | output에 추가되는 것 | 한 줄 설명 |
|---|---|---|---|---|
| `webhook` | trigger | (없음) | payload 그대로 | `POST /hooks/:id` body를 받는 입구 |
| `cron` | trigger | `{ schedule: "0 9 * * *" }` | `firedAt` | scheduler가 시간 맞춰 발화 |
| `queue-trigger` | trigger | (스텁) | - | 메시지큐 구독용 (설계만, 미구현) |
| `condition` | processor | `{ field, op, threshold }` | `conditionPassed` + **`branch`** | 숫자 비교 → true/false 분기 |
| `transform` | processor | `{ key, value }` | `value`를 치환해 `key`로 추가 | input에 필드 하나 추가 |
| `slack` | action | `{ webhookUrl?, text }` | `slackSent`, `slackText` | Slack 전송 (URL 비면 로그만) |
| `http` | action | `{ url, method }` | `status`, `response` | 범용 HTTP 호출 |
| `log` | action | (없음) | `logged: true` | input을 콘솔에 출력 (디버깅) |

> 💡 모든 노드는 받은 input을 그대로 유지하고(`...ctx.input`) 자기 결과만 **얹어서** 다음 노드로 넘긴다. 그래서 데이터가 흐르면서 점점 쌓인다.

---

## 3. condition만 특별한 이유 — `branch`

다른 노드는 `output`만 반환하지만, **condition은 `branch`를 추가로 반환**한다. 이게 엔진의 가지치기(prune)를 작동시키는 스위치다.

```ts
// condition.node.ts
return {
  output: { ...ctx.input, conditionPassed: passed },
  branch: passed ? 'true' : 'false',   // ← 이 라벨과 다른 엣지는 죽는다
};
```

그래서 condition에서 나가는 엣지는 **반드시 `label`을 달아야** 한다.

```json
{ "from": "조건노드", "to": "슬랙", "label": "true"  }
{ "from": "조건노드", "to": "로그", "label": "false" }
```

label 없는 엣지는 **무조건 전달**(분기 없음)이다.

---

## 4. 실전 예시: 두 갈래로 나뉘는 워크플로우

`value`가 100 넘으면 Slack 경고, 아니면 그냥 로그만.

```json
{
  "name": "임계값 분기 알림",
  "definition": {
    "nodes": [
      { "id": "trig", "type": "webhook" },
      { "id": "cond", "type": "condition",
        "config": { "field": "value", "op": ">", "threshold": 100 } },
      { "id": "tf",   "type": "transform",
        "config": { "key": "msg", "value": "위험! 현재값 {{value}}" } },
      { "id": "noti", "type": "slack",
        "config": { "text": "{{msg}}" } },
      { "id": "lg",   "type": "log" }
    ],
    "edges": [
      { "from": "trig", "to": "cond" },
      { "from": "cond", "to": "tf",  "label": "true"  },
      { "from": "tf",   "to": "noti" },
      { "from": "cond", "to": "lg",  "label": "false" }
    ]
  }
}
```

그래프 모양:

```
        webhook(trig)
            │
        condition(cond)
        ┌───┴───┐
   true │       │ false
   transform(tf) │
        │        │
     slack(noti) log(lg)
```

**`{ "value": 150 }`로 트리거하면:**

| 노드 | kind | 무슨 일 | input → output |
|---|---|---|---|
| `trig` | trigger | payload 흘림 | `{value:150}` |
| `cond` | processor | 150>100=true → `branch:'true'` | `{value:150, conditionPassed:true}` → `label:false` 엣지(lg로 가는 길) 죽음 |
| `tf` | processor | `{{value}}` 치환 | `+msg:"위험! 현재값 150"` |
| `noti` | action | Slack 전송 | `+slackSent` ✅ |
| `lg` | action | 진입 엣지가 죽어서 | `skipped` ⏭️ |

**`{ "value": 50 }`이면 정반대** — `cond`가 `branch:'false'` → `tf`로 가는 길이 죽어서 `tf`·`noti`는 skip, `lg`만 실행된다.

---

## 5. (심화) 다이아몬드 재병합 — join 노드는 살아남은 경로로 실행

분기 후 다시 한 노드로 **합쳐지는** 구조. 엔진의 dead-edge 모델 덕에, 어느 쪽으로 분기되든 join 노드는 **정확히 한 번** 살아남은 쪽 데이터로 실행된다.

```
        webhook
           │
       condition (temp > 30)
       ┌───┴───┐
  true │       │ false
 transform   transform
 "🔥폭염"     "✅정상"
       └───┬───┘
        slack (재병합)
```

```json
{
  "name": "온도 분기 → 재병합 알림",
  "definition": {
    "nodes": [
      { "id": "trig", "type": "webhook" },
      { "id": "cond", "type": "condition",
        "config": { "field": "temp", "op": ">", "threshold": 30 } },
      { "id": "hot",  "type": "transform",
        "config": { "key": "msg", "value": "🔥 폭염 경보: 현재 {{temp}}℃" } },
      { "id": "ok",   "type": "transform",
        "config": { "key": "msg", "value": "✅ 정상 온도: 현재 {{temp}}℃" } },
      { "id": "noti", "type": "slack",
        "config": { "webhookUrl": "", "text": "{{msg}}" } }
    ],
    "edges": [
      { "from": "trig", "to": "cond" },
      { "from": "cond", "to": "hot",  "label": "true"  },
      { "from": "cond", "to": "ok",   "label": "false" },
      { "from": "hot",  "to": "noti" },
      { "from": "ok",   "to": "noti" }
    ]
  }
}
```

- `temp:35` → `ok` skip, `hot` 실행 → `noti`는 `hot`에서 오는 엣지가 살아있어 실행 (🔥 메시지)
- `temp:22` → `hot` skip, `ok` 실행 → `noti`는 `ok`에서 오는 엣지로 실행 (✅ 메시지)

"부모가 skip됐나"가 아니라 **엣지를 죽이는** 방식이라, join 노드의 재병합이 공짜로 옳게 처리된다. (원리는 [SPEC.md §5](./SPEC.md) 참고.)

---

## 6. 세팅할 때 머릿속 순서

1. **trigger 하나 고르기** — 누가 시작시키나? 외부 호출이면 `webhook`, 시간이면 `cron`
2. **processor로 중간 처리** — 분기 필요하면 `condition`(+엣지에 `label`!), 데이터 가공이면 `transform`
3. **action으로 마무리** — 알림이면 `slack`, API 호출이면 `http`, 확인용이면 `log`
4. **edges로 연결** — condition에서 나가는 엣지만 `label:"true"/"false"` 달고, 나머지는 그냥 `from`/`to`

> **한 줄 요약**: trigger=시작 입구, processor=중간 가공·분기, action=바깥에 영향 주는 끝.
> 노드는 `config`로 동작을 정하고 `edges`로 연결하며, **분기는 오직 condition의 `branch` + 엣지 `label` 조합으로만** 일어난다.

---

## 7. 등록 & 실행

```bash
# 워크플로우 등록 (위 JSON을 그대로 body로)
curl -XPOST localhost:3001/workflows -H 'content-type: application/json' -d @workflow.json

# 수동 실행
curl -XPOST localhost:3001/workflows/<id>/run \
  -H 'content-type: application/json' -d '{"payload":{"value":150}}'

# Webhook 트리거 (body 전체가 payload)
curl -XPOST localhost:3001/hooks/<id> -d '{"value":150}'

# 결과 확인 (노드별 status·input·output)
curl localhost:3001/workflows/<id>/executions
```

> ⚠️ 실제 실행은 **worker 서버**가 큐를 소비해야 일어난다(안 떠 있으면 Execution이 `pending`에 머묾).
> slack의 `webhookUrl`을 비우면 실제 전송 없이 **dry-run 로그**만 남고 success 처리된다.
