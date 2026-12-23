import { IsBoolean, IsOptional, IsString, IsUrl, MaxLength, MinLength } from "class-validator";

export class CreateModelConfigDto {
  @IsString() @MinLength(1) @MaxLength(80)
  name!: string;

  @IsOptional() @IsString() @MaxLength(40)
  provider?: string;

  @IsUrl({ require_tld: false }) @MaxLength(500)
  baseUrl!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  model!: string;

  @IsString() @MinLength(8) @MaxLength(500)
  apiKey!: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}
