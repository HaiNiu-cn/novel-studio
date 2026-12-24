import { IsOptional, IsString, IsUrl, MaxLength, MinLength } from "class-validator";

export class TestModelConnectionDto {
  @IsOptional() @IsString() @MaxLength(40)
  provider?: string;

  @IsUrl({ require_tld: false }) @MaxLength(500)
  baseUrl!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  model!: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(500)
  apiKey?: string;
}
