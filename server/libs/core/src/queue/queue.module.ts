import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { QueueProducer } from './queue.producer';
import { WORKFLOW_EXEC_QUEUE } from './queue.constants';

/** BullMQ 연결 + workflow-exec 큐 등록 + 프로듀서. */
@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get<string>('REDIS_HOST', '127.0.0.1'),
          port: config.get<number>('REDIS_PORT', 6379),
        },
      }),
    }),
    BullModule.registerQueue({ name: WORKFLOW_EXEC_QUEUE }),
  ],
  providers: [QueueProducer],
  exports: [QueueProducer, BullModule],
})
export class QueueModule {}
