import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Execution } from './execution.entity';
import { NodeRunStatus } from '../engine/workflow.engine';

/** 노드별 실행 기록 (재시도/관찰성). 엔진의 NodeRunRecord가 그대로 영속화된다. */
@Entity('node_executions')
export class NodeExecution {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  executionId: string;

  @ManyToOne(() => Execution, (e) => e.nodeExecutions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'executionId' })
  execution: Execution;

  @Column()
  nodeId: string;

  @Column()
  type: string;

  @Column({ type: 'varchar' })
  status: NodeRunStatus;

  @Column({ type: 'simple-json', nullable: true })
  input: Record<string, any> | null;

  @Column({ type: 'simple-json', nullable: true })
  output: Record<string, any> | null;

  @Column({ type: 'varchar', nullable: true })
  error: string | null;

  @Column({ default: 1 })
  attempts: number;

  @Column({ type: 'datetime', nullable: true })
  finishedAt: Date | null;

  constructor(partial?: Partial<NodeExecution>) {
    if (partial) Object.assign(this, partial);
  }
}
