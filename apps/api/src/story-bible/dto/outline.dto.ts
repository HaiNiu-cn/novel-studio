import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from "class-validator";

export class CreateOutlineNodeDto {
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(180)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  summary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  parentId?: string | null;
}

export class UpdateOutlineNodeDto {
  @IsOptional()
  @Matches(/\S/)
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  summary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  parentId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class ReorderOutlineNodeDto {
  @IsIn(["UP", "DOWN"])
  direction!: "UP" | "DOWN";
}
