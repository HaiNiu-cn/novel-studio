import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateChapterDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500000)
  content?: string;
}
