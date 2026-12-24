import { IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { StoryEntityType } from "@prisma/client";

export class CreateStoryEntityDto {
  @IsEnum(StoryEntityType)
  type!: StoryEntityType;

  @IsString()
  @MinLength(1)
  @Matches(/\\S/)
  @MaxLength(180)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50000)
  details?: string;
}

export class UpdateStoryEntityDto {
  @IsOptional()
  @IsEnum(StoryEntityType)
  type?: StoryEntityType;

  @IsOptional()
  @Matches(/\\S/)
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50000)
  details?: string;
}
