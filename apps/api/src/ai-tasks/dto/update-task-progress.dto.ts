import { IsInt, IsString, Matches, Max, MaxLength, Min, MinLength } from "class-validator";

export class UpdateTaskProgressDto {
  @IsInt()
  @Min(0)
  @Max(99)
  progress!: number;

  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(120)
  phase!: string;
}
