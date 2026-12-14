import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

// The farmer says they have done what the expert advised.
export class PracticeDoneDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  note!: string;

  // How many new photos they added with it (the photos themselves go through the evidence upload).
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  photos?: number;
}
