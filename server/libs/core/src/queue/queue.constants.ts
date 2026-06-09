import { JobsOptions } from 'bullmq';

/** 워크플로우 실행 큐 이름 (api/scheduler가 produce, worker가 consume) */
export const WORKFLOW_EXEC_QUEUE = 'workflow-exec';

/** 큐에 적재되는 job 이름 */
export const RUN_JOB = 'run';

export interface RunJobData {
  executionId: string;
}

/**
 * 중앙 retry 옵션. 실패(Processor throw) 시 BullMQ가 지수 백오프로 3회까지 재시도한다.
 * ⚠️ 재시도 단위는 워크플로우 전체 — DAG를 처음부터 재실행한다(SPEC §7 한계 참고).
 */
export const RUN_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 3000 },
  removeOnComplete: true,
  removeOnFail: false,
};
