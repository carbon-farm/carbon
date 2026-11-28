import { IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export const CROP_STATUSES = ['PLANTED', 'PLANNED'] as const;
export type CropStatus = (typeof CROP_STATUSES)[number];

// What a farmer may say about one crop on a parcel. Everything but the crop name is optional.
export class CropDetailDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  crop!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  variety?: string;

  @IsOptional()
  @IsIn(CROP_STATUSES)
  status?: CropStatus;

  // The day it was planted, or the day the farmer plans to plant it.
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  date?: string;
}
