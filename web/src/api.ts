const BASE = (import.meta as any).env?.VITE_API ?? 'http://localhost:3001';

export interface NodeDescriptor {
  type: string;
  kind: 'trigger' | 'processor' | 'action';
  title: string;
  configFields: Array<{
    key: string;
    label: string;
    type: 'string' | 'number' | 'select';
    placeholder?: string;
    options?: string[];
  }>;
}

export interface WorkflowDefinition {
  nodes: Array<{ id: string; type: string; config?: Record<string, any> }>;
  edges: Array<{ from: string; to: string; label?: string }>;
}

export interface NodeExecutionRow {
  nodeId: string;
  type: string;
  status: 'success' | 'failed' | 'skipped';
  output: Record<string, any> | null;
  error: string | null;
}

export interface ExecutionRow {
  id: string;
  status: 'pending' | 'running' | 'success' | 'failed';
  nodeExecutions: NodeExecutionRow[];
}

export interface WorkflowSummary {
  id: string;
  name: string;
  status: 'active' | 'draft';
  version: number;
}

export interface WorkflowDetail extends WorkflowSummary {
  definition: WorkflowDefinition;
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

export const api = {
  nodeTypes: () => http<NodeDescriptor[]>('/node-types'),
  listWorkflows: () => http<WorkflowSummary[]>('/workflows'),
  getWorkflow: (id: string) => http<WorkflowDetail>(`/workflows/${id}`),
  createWorkflow: (name: string, definition: WorkflowDefinition) =>
    http<{ id: string }>('/workflows', {
      method: 'POST',
      body: JSON.stringify({ name, definition, status: 'active' }),
    }),
  updateWorkflow: (id: string, name: string, definition: WorkflowDefinition) =>
    http<{ id: string }>(`/workflows/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name, definition, status: 'active' }),
    }),
  run: (id: string, payload: Record<string, any>) =>
    http<{ id: string }>(`/workflows/${id}/run`, {
      method: 'POST',
      body: JSON.stringify({ payload }),
    }),
  execution: (id: string) => http<ExecutionRow>(`/executions/${id}`),
};
