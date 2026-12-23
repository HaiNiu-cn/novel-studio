import { IsBoolean, IsOptional, IsString, IsUrl, MaxLength, MinLength } from "class-validator";

export class UpdateModelConfigDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  name?: string;

  @IsOptional() @IsUrl({ require_tld: false }) @MaxLength(500)
  baseUrl?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  model?: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(500)
  apiKey?: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}
