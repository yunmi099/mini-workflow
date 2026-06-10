import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Workflow } from './entities/workflow.entity';
import { Execution } from './entities/execution.entity';
import { NodeExecution } from './entities/node-execution.entity';
import { NodesModule } from './nodes/nodes.module';
import { QueueModule } from './queue/queue.module';
import { McpModule } from './mcp/mcp.module';
import { WorkflowService } from './services/workflow.service';
import { ExecutionService } from './services/execution.service';

const ENTITIES = [Workflow, Execution, NodeExecution];

/**
 * 공유 코어. api/scheduler/worker 세 앱이 모두 import 한다.
 *   - SQLite 단일 파일을 3개 앱이 공유 (synchronize로 스키마 자동 생성)
 *   - 노드 레지스트리 + 엔진 (NodesModule)
 *   - 실행 큐 (QueueModule)
 *   - 도메인 서비스 (Workflow/Execution)
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'better-sqlite3',
        database: config.get<string>('DB_PATH', './mini-workflow.sqlite'),
        entities: ENTITIES,
        synchronize: true, // 토이: 스키마 자동 동기화
      }),
    }),
    TypeOrmModule.forFeature(ENTITIES),
    NodesModule,
    QueueModule,
    McpModule, // MCP 서버 tool을 동적 노드로 등록 (NodesModule 다음에 초기화됨)
  ],
  providers: [WorkflowService, ExecutionService],
  exports: [WorkflowService, ExecutionService, NodesModule, QueueModule, TypeOrmModule],
})
export class CoreModule {}
