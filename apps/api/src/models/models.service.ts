import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { isIP } from "node:net";
import { PrismaService } from "../prisma/prisma.service";
import { SecretService } from "../security/secret.service";
import { CreateModelConfigDto } from "./dto/create-model-config.dto";
import { UpdateModelConfigDto } from "./dto/update-model-config.dto";

@Injectable()
export class ModelsService {
  constructor(private readonly prisma: PrismaService, private readonly secrets: SecretService) {}

  private validateBaseUrl(raw: string) {
    let url: URL;
    try { url = new URL(raw); } catch { throw new BadRequestException("模型服务地址格式无效"); }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new BadRequestException("模型服务地址必须是有效的 HTTP(S) URL，且不能包含凭据、查询参数或片段");
    }
    const host = url.hostname.toLowerCase();
    const ipVersion = isIP(host);
    const privateIp = ipVersion === 4 && (
      host.startsWith("10.") || host.startsWith("127.") || host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.startsWith("169.254.")
    );
    if (process.env.NODE_ENV === "production" && (url.protocol !== "https:" || host === "localhost" || host.endsWith(".local") || privateIp || host === "169.254.169.254" || host === "::1")) {
      throw new BadRequestException("生产环境仅允许公网 HTTPS 模型服务地址；本地模型请使用 Local Bridge");
    }
    return url.toString().replace(/\/$/, "");
  }

  list(ownerId: string) {
    return this.prisma.modelConfig.findMany({
      where: { ownerId },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      select: { id: true, name: true, provider: true, baseUrl: true, model: true, isDefault: true, createdAt: true, updatedAt: true },
    });
  }

  async create(ownerId: string, input: CreateModelConfigDto) {
    const baseUrl = this.validateBaseUrl(input.baseUrl);
    return this.prisma.$transaction(async (tx) => {
      if (input.isDefault) await tx.modelConfig.updateMany({ where: { ownerId }, data: { isDefault: false } });
      return tx.modelConfig.create({
        data: { ownerId, name: input.name.trim(), provider: input.provider ?? "openai-compatible", baseUrl, model: input.model, encryptedApiKey: this.secrets.encrypt(input.apiKey), isDefault: input.isDefault ?? false },
        select: { id: true, name: true, provider: true, baseUrl: true, model: true, isDefault: true, createdAt: true, updatedAt: true },
      });
    });
  }

  async update(ownerId: string, id: string, input: UpdateModelConfigDto) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.modelConfig.findFirst({ where: { id, ownerId }, select: { id: true } });
      if (!existing) throw new NotFoundException("模型配置不存在");
      if (input.isDefault) await tx.modelConfig.updateMany({ where: { ownerId }, data: { isDefault: false } });
      return tx.modelConfig.update({
        where: { id },
        data: { ...(input.name !== undefined ? { name: input.name.trim() } : {}), ...(input.baseUrl !== undefined ? { baseUrl: this.validateBaseUrl(input.baseUrl) } : {}), ...(input.model !== undefined ? { model: input.model } : {}), ...(input.apiKey ? { encryptedApiKey: this.secrets.encrypt(input.apiKey) } : {}), ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}) },
        select: { id: true, name: true, provider: true, baseUrl: true, model: true, isDefault: true, createdAt: true, updatedAt: true },
      });
    });
  }

  async remove(ownerId: string, id: string) {
    const result = await this.prisma.modelConfig.deleteMany({ where: { id, ownerId } });
    if (!result.count) throw new NotFoundException("模型配置不存在");
    return { success: true };
  }

  async getForTask(ownerId: string, id?: string) {
    const config = id
      ? await this.prisma.modelConfig.findFirst({ where: { id, ownerId } })
      : await this.prisma.modelConfig.findFirst({ where: { ownerId, isDefault: true } });
    if (!config) throw new NotFoundException("请先配置模型并设置默认模型");
    return { id: config.id, baseUrl: config.baseUrl, model: config.model, apiKey: this.secrets.decrypt(config.encryptedApiKey) };
  }
}
