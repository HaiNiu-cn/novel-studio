import { IsString, IsUrl, MaxLength, MinLength } from "class-validator";

export class TestModelConnectionDto {
  @IsUrl({ require_tld: false }) @MaxLength(500)
  baseUrl!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  model!: string;

  @IsString() @MinLength(8) @MaxLength(500)
  apiKey!: string;
}
