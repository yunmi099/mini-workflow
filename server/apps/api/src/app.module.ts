import { Module } from '@nestjs/common';
import { CoreModule } from '@core';
import { WorkflowController } from './workflow.controller';

@Module({
  imports: [CoreModule],
  controllers: [WorkflowController],
})
export class ApiModule {}
