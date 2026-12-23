import { Controller, Get } from "@nestjs/common";

@Controller("health")
export class HealthController {
  @Get()
  check() {
    return {
      status: "ok",
      service: "novel-studio-api",
      timestamp: new Date().toISOString(),
    };
  }
}
