import { IsIn } from "class-validator";

export class CreateCheckoutDto {
  @IsIn(["creator", "studio"])
  planKey!: "creator" | "studio";
}
