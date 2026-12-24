import { IsIn } from "class-validator";

export class ReorderChapterDto {
  @IsIn(["UP", "DOWN"])
  direction!: "UP" | "DOWN";
}
