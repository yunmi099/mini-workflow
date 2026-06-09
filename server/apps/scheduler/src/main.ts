import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SchedulerModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(SchedulerModule);
  app.enableShutdownHooks();
  console.log('[scheduler] cron triggers registered');
}
bootstrap();
