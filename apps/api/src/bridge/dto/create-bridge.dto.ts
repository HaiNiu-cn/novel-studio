import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateBridgeDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  name?: string;
}
