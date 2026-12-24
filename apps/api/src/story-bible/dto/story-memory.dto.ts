import { IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { StoryMemoryStatus, StoryMemoryType } from "@prisma/client";

export class CreateStoryMemoryDto {
  @IsEnum(StoryMemoryType)
  type!: StoryMemoryType;

  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(180)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30000)
  content?: string;

  @IsOptional()
  @IsEnum(StoryMemoryStatus)
  status?: StoryMemoryStatus;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  chapterId?: string | null;
}

export class UpdateStoryMemoryDto {
  @IsOptional()
  @IsEnum(StoryMemoryType)
  type?: StoryMemoryType;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30000)
  content?: string;

  @IsOptional()
  @IsEnum(StoryMemoryStatus)
  status?: StoryMemoryStatus;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  chapterId?: string | null;
}
