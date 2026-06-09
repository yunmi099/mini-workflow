import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { WorkflowService } from '@core';

/**
 * 부팅 시 active + cron 노드를 가진 워크플로우를 스캔해 동적 cron job으로 등록한다.
 * 발화하면 webhook과 동일하게 WorkflowService.trigger()로 실행을 큐에 적재한다.
 *
 * (확장: DB 변경 감지/주기 재스캔으로 핫리로드 가능 — 토이는 부팅 시 1회 등록.)
 */
@Injectable()
export class CronRegistrar implements OnModuleInit {
  private readonly logger = new Logger(CronRegistrar.name);

  constructor(
    private readonly workflows: WorkflowService,
    private readonly registry: SchedulerRegistry,
  ) {}

  async onModuleInit(): Promise<void> {
    const scheduled = await this.workflows.listScheduled();
    for (const { workflow, schedule } of scheduled) {
      const name = `wf-${workflow.id}`;
      const job = CronJob.from({
        cronTime: schedule,
        onTick: () => {
          this.logger.log(`fire ${workflow.name} (${schedule})`);
          void this.workflows.trigger(workflow.id, { scheduledAt: new Date().toISOString() });
        },
      });
      this.registry.addCronJob(name, job as any);
      job.start();
      this.logger.log(`registered ${name} @ '${schedule}'`);
    }
    if (scheduled.length === 0) this.logger.log('등록할 cron 워크플로우 없음');
  }
}
