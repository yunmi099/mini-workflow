import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CoreModule } from '@core';
import { CronRegistrar } from './cron.registrar';

@Module({
  imports: [CoreModule, ScheduleModule.forRoot()],
  providers: [CronRegistrar],
})
export class SchedulerModule {}
