import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  addEdge,
  Background,
  Connection,
  Controls,
  Edge,
  MarkerType,
  Node,
  ReactFlowProvider,
  applyEdgeChanges,
  applyNodeChanges,
  EdgeChange,
  NodeChange,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { CustomNode, WfNodeData } from './CustomNode';
import { api, ExecutionRow, NodeDescriptor, WorkflowDefinition } from './api';

const rfNodeTypes = { wf: CustomNode };
let seq = 1;
const nextId = () => String(seq++);

export function App() {
  const [descriptors, setDescriptors] = useState<NodeDescriptor[]>([]);
  const [nodes, setNodes] = useState<Node<WfNodeData>[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [name, setName] = useState('내 워크플로우');
  const [workflowId, setWorkflowId] = useState<string | null>(null);
  const [payload, setPayload] = useState('{\n  "value": 150\n}');
  const [execution, setExecution] = useState<ExecutionRow | null>(null);
  const [message, setMessage] = useState('');
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    api.nodeTypes().then(setDescriptors).catch((e) => setMessage('node-types 로드 실패: ' + e));
    return () => {
      if (poll.current) clearInterval(poll.current);
    };
  }, []);

  const onNodesChange = useCallback(
    (c: NodeChange[]) => setNodes((ns) => applyNodeChanges(c, ns) as Node<WfNodeData>[]),
    [],
  );
  const onEdgesChange = useCallback((c: EdgeChange[]) => setEdges((es) => applyEdgeChanges(c, es)), []);

  const onConnect = useCallback((conn: Connection) => {
    // condition 노드의 출력 핸들 id(true/false)를 엣지 label로 전달
    const label = conn.sourceHandle ?? undefined;
    setEdges((es) =>
      addEdge(
        {
          ...conn,
          label,
          markerEnd: { type: MarkerType.ArrowClosed },
          style: label === 'false' ? { stroke: '#dc2626' } : undefined,
        },
        es,
      ),
    );
  }, []);

  const addNode = (d: NodeDescriptor) => {
    const id = nextId();
    const config: Record<string, any> = {};
    d.configFields.forEach((f) => (config[f.key] = f.type === 'number' ? 0 : ''));
    setNodes((ns) => [
      ...ns,
      {
        id,
        type: 'wf',
        position: { x: 120 + ns.length * 60, y: 80 + ns.length * 70 },
        data: { type: d.type, title: d.title, kind: d.kind, config },
      },
    ]);
  };

  const updateConfig = (key: string, value: any) => {
    if (!selectedNode) return;
    setNodes((ns) =>
      ns.map((n) =>
        n.id === selectedNode ? { ...n, data: { ...n.data, config: { ...n.data.config, [key]: value } } } : n,
      ),
    );
  };

  const toDefinition = (): WorkflowDefinition => ({
    nodes: nodes.map((n) => ({ id: n.id, type: n.data.type, config: n.data.config })),
    edges: edges.map((e) => ({ from: e.source, to: e.target, label: (e.label as string) || undefined })),
  });

  const save = async () => {
    try {
      const def = toDefinition();
      if (workflowId) {
        await api.updateWorkflow(workflowId, name, def);
        setMessage('저장됨(업데이트)');
      } else {
        const wf = await api.createWorkflow(name, def);
        setWorkflowId(wf.id);
        setMessage('저장됨 id=' + wf.id);
      }
    } catch (e) {
      setMessage('저장 실패: ' + e);
    }
  };

  const run = async () => {
    try {
      let parsed: Record<string, any> = {};
      try {
        parsed = JSON.parse(payload);
      } catch {
        setMessage('payload JSON 파싱 실패');
        return;
      }
      let id = workflowId;
      if (!id) {
        const wf = await api.createWorkflow(name, toDefinition());
        id = wf.id;
        setWorkflowId(id);
      } else {
        await api.updateWorkflow(id, name, toDefinition());
      }
      const exec = await api.run(id, parsed);
      setMessage('실행 큐 적재됨, 결과 폴링 중...');
      startPolling(exec.id);
    } catch (e) {
      setMessage('실행 실패: ' + e);
    }
  };

  const startPolling = (execId: string) => {
    if (poll.current) clearInterval(poll.current);
    poll.current = setInterval(async () => {
      const e = await api.execution(execId);
      setExecution(e);
      // 노드 상태를 캔버스에 반영
      const statusByNode = new Map(e.nodeExecutions.map((r) => [r.nodeId, r.status]));
      setNodes((ns) =>
        ns.map((n) => ({ ...n, data: { ...n.data, status: statusByNode.get(n.id) } })),
      );
      if (e.status === 'success' || e.status === 'failed') {
        if (poll.current) clearInterval(poll.current);
        setMessage('실행 완료: ' + e.status);
      }
    }, 600);
  };

  const selected = useMemo(() => nodes.find((n) => n.id === selectedNode) ?? null, [nodes, selectedNode]);
  const selectedDesc = selected ? descriptors.find((d) => d.type === selected.data.type) : null;

  return (
    <ReactFlowProvider>
      <div className="app">
        {/* 좌: 팔레트 (레지스트리에서 자동 로드) */}
        <aside className="palette">
          <h3>노드 팔레트</h3>
          <p className="hint">서버 레지스트리에서 자동 로드 (/node-types)</p>
          {(['trigger', 'processor', 'action'] as const).map((kind) => (
            <div key={kind} className="palette-group">
              <div className={`palette-kind ${kind}`}>{kind}</div>
              {descriptors
                .filter((d) => d.kind === kind)
                .map((d) => (
                  <button key={d.type} className="palette-item" onClick={() => addNode(d)}>
                    + {d.title} <span className="muted">{d.type}</span>
                  </button>
                ))}
            </div>
          ))}
        </aside>

        {/* 중앙: 캔버스 */}
        <main className="canvas">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={rfNodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, n) => setSelectedNode(n.id)}
            onPaneClick={() => setSelectedNode(null)}
            fitView
          >
            <Background />
            <Controls />
          </ReactFlow>
        </main>

        {/* 우: 설정 + 실행 */}
        <aside className="inspector">
          <div className="row">
            <input className="name" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn" onClick={save}>
              저장
            </button>
          </div>

          {selected && selectedDesc ? (
            <div className="config">
              <h4>
                {selected.data.title} <span className="muted">#{selected.id}</span>
              </h4>
              {selectedDesc.configFields.length === 0 && <p className="muted">설정 없음</p>}
              {selectedDesc.configFields.map((f) => (
                <label key={f.key} className="field">
                  <span>{f.label}</span>
                  {f.type === 'select' ? (
                    <select
                      value={selected.data.config[f.key] ?? ''}
                      onChange={(e) => updateConfig(f.key, e.target.value)}
                    >
                      <option value="">선택</option>
                      {f.options?.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.type === 'number' ? 'number' : 'text'}
                      placeholder={f.placeholder}
                      value={selected.data.config[f.key] ?? ''}
                      onChange={(e) =>
                        updateConfig(f.key, f.type === 'number' ? Number(e.target.value) : e.target.value)
                      }
                    />
                  )}
                </label>
              ))}
            </div>
          ) : (
            <p className="muted hint">노드를 클릭하면 설정이 여기 표시됩니다. condition 노드는 true/false 핸들로 분기를 연결하세요.</p>
          )}

          <div className="run">
            <h4>실행</h4>
            <textarea value={payload} onChange={(e) => setPayload(e.target.value)} rows={5} />
            <button className="btn run-btn" onClick={run}>
              ▶ Run
            </button>
          </div>

          {execution && (
            <div className="result">
              <h4>
                결과 <span className={`badge ${execution.status}`}>{execution.status}</span>
              </h4>
              <ul>
                {execution.nodeExecutions.map((r) => (
                  <li key={r.nodeId} className={`res ${r.status}`}>
                    <b>{r.nodeId}</b> {r.type} → {r.status}
                    {r.error && <div className="err">{r.error}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {message && <div className="msg">{message}</div>}
        </aside>
      </div>
    </ReactFlowProvider>
  );
}
