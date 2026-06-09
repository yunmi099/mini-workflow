import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Execution } from '../entities/execution.entity';
import { NodeExecution } from '../entities/node-execution.entity';
import { Workflow } from '../entities/workflow.entity';
import { EngineResult, WorkflowEngine } from '../engine/workflow.engine';

@Injectable()
export class ExecutionService {
  constructor(
    @InjectRepository(Execution) private readonly executions: Repository<Execution>,
    @InjectRepository(NodeExecution) private readonly nodeExecutions: Repository<NodeExecution>,
    @InjectRepository(Workflow) private readonly workflows: Repository<Workflow>,
    private readonly engine: WorkflowEngine,
  ) {}

  findOne(id: string): Promise<Execution | null> {
    return this.executions.findOne({
      where: { id },
      relations: { nodeExecutions: true },
      order: { nodeExecutions: { finishedAt: 'ASC' } },
    });
  }

  listByWorkflow(workflowId: string): Promise<Execution[]> {
    return this.executions.find({
      where: { workflowId },
      relations: { nodeExecutions: true },
      order: { startedAt: 'DESC' },
      take: 20,
    });
  }

  /**
   * 실행을 구동한다(worker Processor가 호출). 엔진을 돌리고 노드별 기록을 영속화한다.
   * 반환값의 status가 'failed'면 호출자(worker)가 throw → BullMQ 재시도.
   */
  async run(executionId: string, attempt = 1): Promise<EngineResult> {
    const execution = await this.executions.findOne({ where: { id: executionId } });
    if (!execution) throw new NotFoundException(`execution '${executionId}' 없음`);

    const workflow = await this.workflows.findOne({ where: { id: execution.workflowId } });
    if (!workflow) throw new NotFoundException(`workflow '${execution.workflowId}' 없음`);

    execution.status = 'running';
    await this.executions.save(execution);

    // 재시도(같은 executionId 재실행) 시 이전 노드 기록 정리 → 중복 누적 방지
    await this.nodeExecutions.delete({ executionId });

    const result = await this.engine.run(
      workflow.definition,
      execution.triggerPayload ?? {},
      async (record) => {
        await this.nodeExecutions.save(
          new NodeExecution({
            executionId,
            nodeId: record.nodeId,
            type: record.type,
            status: record.status,
            input: record.input,
            output: record.output,
            error: record.error ?? null,
            attempts: attempt, // BullMQ 시도 횟수(재시도 관찰성)
            finishedAt: new Date(),
          }),
        );
      },
    );

    execution.status = result.status;
    execution.finishedAt = new Date();
    await this.executions.save(execution);

    return result;
  }
}
