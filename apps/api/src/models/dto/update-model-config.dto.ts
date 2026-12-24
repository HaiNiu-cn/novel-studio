import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUrl, Max, MaxLength, Min, MinLength } from "class-validator";

export class UpdateModelConfigDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  name?: string;

  @IsOptional() @IsIn(["openai-compatible", "ollama", "vllm"])
  provider?: string;

  @IsOptional() @IsUrl({ require_tld: false }) @MaxLength(500)
  baseUrl?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  model?: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(500)
  apiKey?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 6 }) @Min(0) @Max(999999.999999)
  inputPricePerMillion?: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 6 }) @Min(0) @Max(999999.999999)
  outputPricePerMillion?: number;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}
