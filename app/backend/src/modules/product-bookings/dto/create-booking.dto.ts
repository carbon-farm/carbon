import { BookingMode } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';

// Option 1 (EXISTING_CROP): the crop name, its age, variety and extent are needed.
// Option 2 (PLANNING): no crop yet — only an optional note.
export class CreateBookingDto {
  @IsUUID()
  productId!: string;

  @IsEnum(BookingMode)
  mode!: BookingMode;

  @ValidateIf((o: CreateBookingDto) => o.mode === BookingMode.EXISTING_CROP)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  cropName?: string;

  @ValidateIf((o: CreateBookingDto) => o.mode === BookingMode.EXISTING_CROP)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  cropAge?: string;

  @ValidateIf((o: CreateBookingDto) => o.mode === BookingMode.EXISTING_CROP)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  variety?: string;

  @ValidateIf((o: CreateBookingDto) => o.mode === BookingMode.EXISTING_CROP)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  extent?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
