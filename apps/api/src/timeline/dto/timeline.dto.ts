import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from "class-validator";

export class CreateTimelineEventDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(180)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  storyDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  summary?: string;
}

export class UpdateTimelineEventDto {
  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  storyDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  summary?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class ReorderTimelineEventDto {
  @IsIn(["UP", "DOWN"])
  direction!: "UP" | "DOWN";
}
