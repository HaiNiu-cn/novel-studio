import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

export class UpdateChapterDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500000)
  content?: string;

  @IsOptional()
  @IsIn(["DRAFT", "IN_PROGRESS", "COMPLETED"])
  status?: "DRAFT" | "IN_PROGRESS" | "COMPLETED";
}
