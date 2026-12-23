import { Injectable, InternalServerErrorException } from "@nestjs/common";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const AES_GCM_TAG_LENGTH = 16;
const AES_GCM_IV_LENGTH = 12;

@Injectable()
export class SecretService {
  private key(): Buffer {
    const raw = process.env.MODEL_SECRET_ENCRYPTION_KEY;
    if (!raw) throw new InternalServerErrorException("模型密钥加密未配置");
    const key = Buffer.from(raw, "base64");
    if (key.length !== 32) throw new InternalServerErrorException("MODEL_SECRET_ENCRYPTION_KEY 必须是 32 字节 base64 密钥");
    return key;
  }

  encrypt(plainText: string): string {
    const iv = randomBytes(AES_GCM_IV_LENGTH);
    const cipher = createCipheriv("aes-256-gcm", this.key(), iv, { authTagLength: AES_GCM_TAG_LENGTH });
    const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64")).join(".");
  }

  decrypt(payload: string): string {
    const parts = payload.split(".");
    if (parts.length !== 3 || parts.some((part) => !part)) {
      throw new InternalServerErrorException("模型密钥密文格式错误");
    }
    const [ivText, tagText, dataText] = parts;
    const iv = Buffer.from(ivText, "base64");
    const tag = Buffer.from(tagText, "base64");
    if (iv.length !== AES_GCM_IV_LENGTH || tag.length !== AES_GCM_TAG_LENGTH) {
      throw new InternalServerErrorException("模型密钥密文格式错误");
    }
    const decipher = createDecipheriv("aes-256-gcm", this.key(), iv, { authTagLength: AES_GCM_TAG_LENGTH });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(dataText, "base64")), decipher.final()]).toString("utf8");
  }
}
