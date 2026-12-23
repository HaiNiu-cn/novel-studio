import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  if (process.env.NODE_ENV === "production") {
    const required = ["JWT_ACCESS_SECRET", "MODEL_SECRET_ENCRYPTION_KEY", "AI_WORKER_SHARED_SECRET"];
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length) throw new Error(`Missing required production secrets: ${missing.join(", ")}`);
  }

  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix("api");
  app.enableCors({ origin: process.env.WEB_ORIGIN?.split(",") ?? ["http://localhost:3000"], credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, "0.0.0.0");
  console.log(`Novel Studio API listening on :${port}`);
}

void bootstrap();
