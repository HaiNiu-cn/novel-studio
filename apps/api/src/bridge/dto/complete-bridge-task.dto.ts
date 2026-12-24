import { IsObject, IsOptional, IsString, MaxLength } from "class-validator";

export class CompleteBridgeTaskDto {
  @IsOptional() @IsObject()
  output?: Record<string, unknown>;

  @IsOptional() @IsString() @MaxLength(1000)
  error?: string;
}
