import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Request, Response } from "express";
import { AppModule } from "./app.module";
import { validateProductionEnvironment } from "./config/validate-environment";

async function bootstrap() {
  validateProductionEnvironment();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  app.useBodyParser("json", {
    limit: "10mb",
    verify: (request: Request, _response: Response, buffer: Buffer) => {
      (request as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
    },
  });
  app.setGlobalPrefix("api");
  const trustedProxies = process.env.TRUSTED_PROXY_CIDRS?.split(",").map((value) => value.trim()).filter(Boolean);
  if (trustedProxies?.length) app.getHttpAdapter().getInstance().set("trust proxy", trustedProxies);
  const origins = process.env.WEB_ORIGIN?.split(",").map((origin) => origin.trim()).filter(Boolean)
    ?? ["http://localhost:3000"];
  app.enableCors({ origin: origins, credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));

  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, "0.0.0.0");
  console.log(`Novel Studio API listening on :${port}`);
}

void bootstrap();
