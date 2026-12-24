import { IsInt, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

export class UpdateTaskProgressDto {
  @IsInt()
  @Min(0)
  @Max(99)
  progress!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  phase!: string;
}
