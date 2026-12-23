import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { SecretService } from "../security/secret.service";
import { CreateModelConfigDto } from "./dto/create-model-config.dto";
import { UpdateModelConfigDto } from "./dto/update-model-config.dto";

@Injectable()
export class ModelsService {
  constructor(private readonly prisma: PrismaService, private readonly secrets: SecretService) {}

  list(ownerId: string) {
    return this.prisma.modelConfig.findMany({
      where: { ownerId },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      select: { id: true, name: true, provider: true, baseUrl: true, model: true, isDefault: true, createdAt: true, updatedAt: true },
    });
  }

  async create(ownerId: string, input: CreateModelConfigDto) {
    if (input.isDefault) await this.prisma.modelConfig.updateMany({ where: { ownerId }, data: { isDefault: false } });
    return this.prisma.modelConfig.create({
      data: { ownerId, name: input.name.trim(), provider: input.provider ?? "openai-compatible", baseUrl: input.baseUrl.replace(/\/$/, ""), model: input.model, encryptedApiKey: this.secrets.encrypt(input.apiKey), isDefault: input.isDefault ?? false },
      select: { id: true, name: true, provider: true, baseUrl: true, model: true, isDefault: true, createdAt: true, updatedAt: true },
    });
  }

  async update(ownerId: string, id: string, input: UpdateModelConfigDto) {
    const existing = await this.prisma.modelConfig.findFirst({ where: { id, ownerId }, select: { id: true } });
    if (!existing) throw new NotFoundException("模型配置不存在");
    if (input.isDefault) await this.prisma.modelConfig.updateMany({ where: { ownerId }, data: { isDefault: false } });
    return this.prisma.modelConfig.update({
      where: { id },
      data: { ...(input.name !== undefined ? { name: input.name.trim() } : {}), ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl.replace(/\/$/, "") } : {}), ...(input.model !== undefined ? { model: input.model } : {}), ...(input.apiKey ? { encryptedApiKey: this.secrets.encrypt(input.apiKey) } : {}), ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}) },
      select: { id: true, name: true, provider: true, baseUrl: true, model: true, isDefault: true, createdAt: true, updatedAt: true },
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
