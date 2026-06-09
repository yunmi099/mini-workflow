import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Workflow, WorkflowStatus } from '../entities/workflow.entity';
import { Execution } from '../entities/execution.entity';
import { WorkflowDefinition } from '../engine/node.types';
import { QueueProducer } from '../queue/queue.producer';

export interface SaveWorkflowInput {
  name: string;
  definition: WorkflowDefinition;
  status?: WorkflowStatus;
}

@Injectable()
export class WorkflowService {
  constructor(
    @InjectRepository(Workflow) private readonly workflows: Repository<Workflow>,
    @InjectRepository(Execution) private readonly executions: Repository<Execution>,
    private readonly producer: QueueProducer,
  ) {}

  create(input: SaveWorkflowInput): Promise<Workflow> {
    return this.workflows.save(
      new Workflow({
        name: input.name,
        definition: input.definition,
        status: input.status ?? 'active',
      }),
    );
  }

  findAll(): Promise<Workflow[]> {
    return this.workflows.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<Workflow> {
    const wf = await this.workflows.findOne({ where: { id } });
    if (!wf) throw new NotFoundException(`workflow '${id}' 없음`);
    return wf;
  }

  async update(id: string, input: SaveWorkflowInput): Promise<Workflow> {
    const wf = await this.findOne(id);
    wf.name = input.name;
    wf.definition = input.definition;
    wf.status = input.status ?? wf.status;
    wf.version += 1; // 수정 시 버전 증가
    return this.workflows.save(wf);
  }

  /** active 이면서 cron 노드를 가진 워크플로우 (scheduler가 등록 대상으로 사용). */
  async listScheduled(): Promise<Array<{ workflow: Workflow; schedule: string }>> {
    const all = await this.workflows.find({ where: { status: 'active' } });
    const result: Array<{ workflow: Workflow; schedule: string }> = [];
    for (const wf of all) {
      const cron = wf.definition.nodes.find((n) => n.type === 'cron');
      const schedule = cron?.config?.schedule;
      if (schedule) result.push({ workflow: wf, schedule });
    }
    return result;
  }

  /**
   * 트리거(webhook/cron/수동)가 호출. Execution(pending)을 만들고 실행 큐에 적재한다.
   * webhook과 cron이 완전히 동일한 경로로 합류한다.
   */
  async trigger(workflowId: string, payload: Record<string, any>): Promise<Execution> {
    await this.findOne(workflowId); // 존재 검증
    const execution = await this.executions.save(
      new Execution({ workflowId, status: 'pending', triggerPayload: payload ?? {} }),
    );
    await this.producer.enqueueRun(execution.id);
    return execution;
  }
}
