import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule, configure } from './app.module.js';
import { checkEnv } from './config.js';

async function bootstrap() {
  checkEnv();
  const app = configure(await NestFactory.create(AppModule));
  await app.init();
  // Not awaited: Vercel takes over listen and never says it is done, so waiting here hangs every request.
  void app.listen(process.env.PORT ?? 4000);
}
await bootstrap();
