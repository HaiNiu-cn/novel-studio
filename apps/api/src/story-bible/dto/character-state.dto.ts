import { IsOptional, IsString, MaxLength, MinLength, Matches } from "class-validator";

export class CreateCharacterStateDto {
  @IsString()
  @MinLength(1)
  @Matches(/\\S/)
  @MaxLength(120)
  label!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  chapterId?: string | null;
}

export class UpdateCharacterStateDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @Matches(/\\S/)
  @MaxLength(120)
  label?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  chapterId?: string | null;
}
