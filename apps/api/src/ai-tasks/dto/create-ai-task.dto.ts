import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class CreateAiTaskDto {
  @IsIn(["CONTINUE", "EXPAND", "REWRITE", "POLISH", "OUTLINE", "CHARACTER", "WORLD_BUILD", "CONSISTENCY_CHECK"])
  type!: "CONTINUE" | "EXPAND" | "REWRITE" | "POLISH" | "OUTLINE" | "CHARACTER" | "WORLD_BUILD" | "CONSISTENCY_CHECK";

  @IsString() @MinLength(1) @MaxLength(30000)
  prompt!: string;

  @IsOptional() @IsString() @MaxLength(30000)
  context?: string;

  @IsOptional() @IsString() @MaxLength(120)
  projectId?: string;

  @IsOptional() @IsString() @MaxLength(120)
  chapterId?: string;

  @IsOptional() @IsString() @MaxLength(120)
  modelConfigId?: string;

  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{16,128}$/)
  idempotencyKey?: string;
}
