import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { WorkflowDefinition } from '../engine/node.types';

export type WorkflowStatus = 'active' | 'draft';

/**
 * 워크플로우 정의. definition을 데이터(JSON 그래프)로 들고 있는 게 핵심.
 * version은 immutable 의도(수정 시 새 row) — 토이에선 단순 증가 컬럼으로만 표현.
 */
@Entity('workflows')
export class Workflow {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ default: 1 })
  version: number;

  /** 그래프 정의 — { nodes, edges }. sqlite엔 JSON 문자열로 저장된다. */
  @Column({ type: 'simple-json' })
  definition: WorkflowDefinition;

  @Column({ type: 'varchar', default: 'draft' })
  status: WorkflowStatus;

  @CreateDateColumn()
  createdAt: Date;

  constructor(partial?: Partial<Workflow>) {
    if (partial) Object.assign(this, partial);
  }
}
