import { IsString, IsUrl, MaxLength, MinLength } from "class-validator";

export class TestModelConnectionDto {\n  @IsString() @MaxLength(40)\n  provider?: string;
  @IsUrl({ require_tld: false }) @MaxLength(500)
  baseUrl!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  model!: string;

  @IsString() @MaxLength(500)
  apiKey!: string;
}
