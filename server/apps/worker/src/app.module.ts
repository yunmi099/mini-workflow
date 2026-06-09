import { Module } from '@nestjs/common';
import { CoreModule } from '@core';
import { WorkflowProcessor } from './workflow.processor';

@Module({
  imports: [CoreModule],
  providers: [WorkflowProcessor],
})
export class WorkerModule {}
