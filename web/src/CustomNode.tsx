import { Handle, Position, NodeProps } from 'reactflow';

export interface WfNodeData {
  type: string;
  title: string;
  kind: 'trigger' | 'processor' | 'action';
  config: Record<string, any>;
  status?: 'success' | 'failed' | 'skipped';
}

const KIND_COLOR: Record<string, string> = {
  trigger: '#2563eb',
  processor: '#7c3aed',
  action: '#059669',
};

const STATUS_COLOR: Record<string, string> = {
  success: '#16a34a',
  failed: '#dc2626',
  skipped: '#9ca3af',
};

/** 워크플로우 노드 1개의 시각화. condition은 true/false 두 개의 출력 핸들을 가진다. */
export function CustomNode({ data, selected }: NodeProps<WfNodeData>) {
  const isTrigger = data.kind === 'trigger';
  const isCondition = data.type === 'condition';
  const border = data.status ? STATUS_COLOR[data.status] : selected ? '#111827' : '#d1d5db';

  return (
    <div className="wf-node" style={{ borderColor: border }}>
      {!isTrigger && <Handle type="target" position={Position.Left} />}

      <div className="wf-node-kind" style={{ background: KIND_COLOR[data.kind] }}>
        {data.kind}
      </div>
      <div className="wf-node-title">{data.title}</div>
      <div className="wf-node-type">{data.type}</div>
      {data.status && (
        <div className="wf-node-status" style={{ color: STATUS_COLOR[data.status] }}>
          ● {data.status}
        </div>
      )}

      {isCondition ? (
        <>
          <Handle id="true" type="source" position={Position.Right} style={{ top: '38%' }} />
          <span className="wf-handle-label" style={{ top: '32%', color: '#16a34a' }}>
            true
          </span>
          <Handle id="false" type="source" position={Position.Right} style={{ top: '68%' }} />
          <span className="wf-handle-label" style={{ top: '62%', color: '#dc2626' }}>
            false
          </span>
        </>
      ) : (
        <Handle type="source" position={Position.Right} />
      )}
    </div>
  );
}
