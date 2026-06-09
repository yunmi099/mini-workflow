import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { NodeExecution } from './node-execution.entity';

export type ExecutionStatus = 'pending' | 'running' | 'success' | 'failed';

/** 워크플로우 1회 실행. */
@Entity('executions')
export class Execution {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  workflowId: string;

  @Column({ type: 'varchar', default: 'pending' })
  status: ExecutionStatus;

  /** 트리거가 받은 최초 payload */
  @Column({ type: 'simple-json', nullable: true })
  triggerPayload: Record<string, any> | null;

  @CreateDateColumn()
  startedAt: Date;

  @Column({ type: 'datetime', nullable: true })
  finishedAt: Date | null;

  @OneToMany(() => NodeExecution, (n) => n.execution)
  nodeExecutions: NodeExecution[];

  constructor(partial?: Partial<Execution>) {
    if (partial) Object.assign(this, partial);
  }
}
