import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import * as http from "node:http";
import * as https from "node:https";
import { PrismaService } from "../prisma/prisma.service";
import { SecretService } from "../security/secret.service";
import { CreateModelConfigDto } from "./dto/create-model-config.dto";
import { UpdateModelConfigDto } from "./dto/update-model-config.dto";
import { TestModelConnectionDto } from "./dto/test-model-connection.dto";

const LOCAL_EMPTY_API_KEY = "__NOVEL_STUDIO_LOCAL_NO_API_KEY__";

function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a, b, c, d] = address.split(".").map(Number);
    if ([a, b, c, d].some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113) ||
      (a === 255 && b === 255 && c === 255 && d === 255)
    );
  }
  if (version !== 6 || address.includes("%") || address.startsWith("::ffff:")) return false;
  const halves = address.toLowerCase().split("::");
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length > 1 && halves[1] ? halves[1].split(":") : [];
  const expanded = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  if (expanded.length !== 8) return false;
  const first = Number.parseInt(expanded[0], 16);
  const second = Number.parseInt(expanded[1], 16);
  return first >= 0x2000 && first <= 0x3fff &&
    !(first === 0x2001 && [0x0000, 0x0010, 0x0020, 0x0db8].includes(second)) &&
    first !== 0x2002 && first !== 0x3fff;
}

@Injectable()
export class ModelsService {
  constructor(private readonly prisma: PrismaService, private readonly secrets: SecretService) {}

  private async validateBaseUrl(raw: string, provider = "openai-compatible"): Promise<string> {
    let url: URL;
    try { url = new URL(raw); } catch { throw new BadRequestException("模型服务地址格式无效"); }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new BadRequestException("模型服务地址必须是有效的 HTTP(S) URL，且不能包含凭据、查询参数或片段");
    }
    if (provider === "ollama" || provider === "vllm") {
      const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      if (url.protocol !== "http:" || !["127.0.0.1", "::1"].includes(host)) {
        throw new BadRequestException("本地模型地址只能使用本机回环地址 HTTP；请勿填写公网或局域网地址");
      }
      return url.toString().replace(/\/$/, "");
    }\n    if (process.env.NODE_ENV === "production") {
      const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      if (url.protocol !== "https:" || host === "localhost" || host.endsWith(".localhost") ||
          host.endsWith(".local") || host.endsWith(".internal")) {
        throw new BadRequestException("生产环境仅允许公网 HTTPS 模型服务地址；本地模型请使用 Local Bridge");
      }
      try {
        const addresses = isIP(host)
          ? [{ address: host }]
          : await lookup(host, { all: true, verbatim: true });
        if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
          throw new Error("non-public address");
        }
      } catch {
        throw new BadRequestException("模型服务地址无法解析为安全的公网 IP");
      }
    }
    return url.toString().replace(/\/$/, "");
  }

  async testConnection(input: TestModelConnectionDto) {
    if (input.provider === "ollama" || input.provider === "vllm") {
      await this.validateBaseUrl(input.baseUrl, input.provider);
      return { success: false, message: "本地模型连接由 Local Bridge 客户端检测，云端 API 不会访问你的本机地址" };
    }
    if (!input.apiKey || input.apiKey.length < 8) throw new BadRequestException("请填写模型服务 API Key");
    const baseUrl = await this.validateBaseUrl(input.baseUrl, input.provider);
    const url = new URL(baseUrl);
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true, verbatim: true });
    if (!addresses.length || (process.env.NODE_ENV === "production" && addresses.some(({ address }) => !isPublicAddress(address)))) {
      throw new BadRequestException("模型服务地址无法解析为安全的公网 IP");
    }
    const selectedAddress = addresses[0].address;
    const pinnedLookup = ((_host: string, _options: unknown, callback: (error: NodeJS.ErrnoException | null, address: string, family: number) => void) => {
      callback(null, selectedAddress, isIP(selectedAddress));
    }) as unknown as LookupFunction;
    const basePath = url.pathname.replace(/\/$/, "");
    const requestPath = basePath.endsWith("/models") ? basePath : `${basePath}/models`;
    const requestOptions = {
      hostname,
      port: url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
      path: requestPath,
      method: "GET",
      headers: { Authorization: `Bearer ${input.apiKey}`, Accept: "application/json" },
      lookup: pinnedLookup,
    };
    const result = await new Promise<{ statusCode: number; modelCount?: number }>((resolve) => {
      const handleResponse = (response: http.IncomingMessage) => {
        let body = "";
        response.on("data", (chunk: Buffer | string) => {
          if (body.length < 16_384) body += chunk.toString().slice(0, 16_384 - body.length);
        });
        response.on("end", () => {
          const statusCode = response.statusCode ?? 0;
          try {
            const data = JSON.parse(body) as { data?: unknown[] };
            resolve({ statusCode, ...(Array.isArray(data.data) ? { modelCount: data.data.length } : {}) });
          } catch { resolve({ statusCode }); }
        });
      };
      const request = url.protocol === "https:"
        ? https.request({ ...requestOptions, servername: isIP(hostname) ? undefined : hostname }, handleResponse)
        : http.request(requestOptions, handleResponse);
      request.setTimeout(8_000, () => request.destroy(new Error("timeout")));
      request.on("error", () => resolve({ statusCode: 0 }));
      request.end();
    });
    if (result.statusCode >= 200 && result.statusCode < 300) return { success: true, message: "模型服务连接成功", ...result };
    return { success: false, message: result.statusCode ? `模型服务返回 HTTP ${result.statusCode}` : "模型服务连接超时或网络不可达", ...result };
  }
  private async lockOwnerForDefaultChange(tx: Prisma.TransactionClient, ownerId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "User" WHERE "id" = ${ownerId} FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException("用户不存在");
  }

  list(ownerId: string) {
    return this.prisma.modelConfig.findMany({
      where: { ownerId },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      select: { id: true, name: true, provider: true, baseUrl: true, model: true, inputPricePerMillion: true, outputPricePerMillion: true, isDefault: true, createdAt: true, updatedAt: true },
    });
  }

  async create(ownerId: string, input: CreateModelConfigDto) {
    const provider = input.provider ?? "openai-compatible";
    if (provider === "openai-compatible" && !input.apiKey) throw new BadRequestException("云端模型必须配置 API Key");
    const baseUrl = await this.validateBaseUrl(input.baseUrl, provider);
    return this.prisma.$transaction(async (tx) => {
      if (input.isDefault) {
        await this.lockOwnerForDefaultChange(tx, ownerId);
        await tx.modelConfig.updateMany({ where: { ownerId }, data: { isDefault: false } });
      }
      return tx.modelConfig.create({
        data: { ownerId, name: input.name.trim(), provider, baseUrl, model: input.model, inputPricePerMillion: input.inputPricePerMillion, outputPricePerMillion: input.outputPricePerMillion, encryptedApiKey: this.secrets.encrypt(input.apiKey ?? LOCAL_EMPTY_API_KEY), isDefault: input.isDefault ?? false },
        select: { id: true, name: true, provider: true, baseUrl: true, model: true, inputPricePerMillion: true, outputPricePerMillion: true, isDefault: true, createdAt: true, updatedAt: true },
      });
    });
  }

  async update(ownerId: string, id: string, input: UpdateModelConfigDto) {
    // Check ownership before resolving any caller-supplied hostname.
    const owned = await this.prisma.modelConfig.findFirst({ where: { id, ownerId }, select: { id: true, provider: true, baseUrl: true } });
    if (!owned) throw new NotFoundException("模型配置不存在");
    const provider = input.provider ?? owned.provider;
    if (provider === "openai-compatible" && owned.provider !== "openai-compatible" && !input.apiKey) {
      throw new BadRequestException("切换到云端模型时必须重新填写 API Key");
    }
    const baseUrl = input.baseUrl !== undefined || input.provider !== undefined
      ? await this.validateBaseUrl(input.baseUrl ?? owned.baseUrl, provider)
      : undefined;
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.modelConfig.findFirst({ where: { id, ownerId }, select: { id: true } });
      if (!existing) throw new NotFoundException("模型配置不存在");
      if (input.isDefault) {
        await this.lockOwnerForDefaultChange(tx, ownerId);
        await tx.modelConfig.updateMany({ where: { ownerId }, data: { isDefault: false } });
      }
      return tx.modelConfig.update({
        where: { id },
        data: { ...(input.name !== undefined ? { name: input.name.trim() } : {}), ...(input.provider !== undefined ? { provider } : {}), ...(baseUrl !== undefined ? { baseUrl } : {}), ...(input.model !== undefined ? { model: input.model } : {}), ...(input.inputPricePerMillion !== undefined ? { inputPricePerMillion: input.inputPricePerMillion } : {}), ...(input.outputPricePerMillion !== undefined ? { outputPricePerMillion: input.outputPricePerMillion } : {}), ...(input.provider === "ollama" || input.provider === "vllm" ? { encryptedApiKey: this.secrets.encrypt(input.apiKey ?? LOCAL_EMPTY_API_KEY) } : {}), ...(input.apiKey ? { encryptedApiKey: this.secrets.encrypt(input.apiKey) } : {}), ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}) },
        select: { id: true, name: true, provider: true, baseUrl: true, model: true, inputPricePerMillion: true, outputPricePerMillion: true, isDefault: true, createdAt: true, updatedAt: true },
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
    const decryptedApiKey = this.secrets.decrypt(config.encryptedApiKey);
    return { id: config.id, provider: config.provider, baseUrl: config.baseUrl, model: config.model, inputPricePerMillion: config.inputPricePerMillion, outputPricePerMillion: config.outputPricePerMillion, apiKey: decryptedApiKey === LOCAL_EMPTY_API_KEY ? "" : decryptedApiKey };
  }
}
