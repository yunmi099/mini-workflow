import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';
import { RUN_JOB, RUN_JOB_OPTIONS, RunJobData, WORKFLOW_EXEC_QUEUE } from './queue.constants';

/** 타입세이프 큐 프로듀서. 트리거(webhook/cron)가 실행을 큐에 적재할 때 사용. */
@Injectable()
export class QueueProducer {
  constructor(@InjectQueue(WORKFLOW_EXEC_QUEUE) private readonly queue: Queue) {}

  async enqueueRun(executionId: string): Promise<void> {
    await this.queue.add(RUN_JOB, { executionId } satisfies RunJobData, RUN_JOB_OPTIONS);
  }
}
