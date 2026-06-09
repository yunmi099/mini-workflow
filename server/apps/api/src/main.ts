import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(ApiModule);
  app.enableCors(); // 로컬 React 빌더(:5173)에서 호출
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));

  const port = app.get(ConfigService).get<number>('API_PORT', 3001);
  await app.listen(port);
  console.log(`[api] http://localhost:${port}`);
}
bootstrap();
