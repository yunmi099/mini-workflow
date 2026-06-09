import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { ExecutionService, RunJobData, WORKFLOW_EXEC_QUEUE } from '@core';

/**
 * 실행 큐 consumer. 엔진을 돌리고, 실패면 throw → BullMQ 재시도(attempts).
 *
 * ⚠️ 엔진은 실패를 잡아 status='failed'로 정상 return하므로, 여기서 명시적으로
 *    throw 해야만 재시도가 걸린다. (재시도는 DAG 전체 재실행 — SPEC §7 한계)
 */
@Processor(WORKFLOW_EXEC_QUEUE)
export class WorkflowProcessor extends WorkerHost {
  private readonly logger = new Logger(WorkflowProcessor.name);

  constructor(private readonly executions: ExecutionService) {
    super();
  }

  async process(job: Job<RunJobData>): Promise<string> {
    const { executionId } = job.data;
    const attempt = job.attemptsMade + 1;
    this.logger.log(`run execution=${executionId} (attempt ${attempt})`);

    const result = await this.executions.run(executionId, attempt);

    if (result.status === 'failed') {
      throw new Error(`execution ${executionId} 실패 — 재시도 대상`);
    }
    return result.status;
  }
}
