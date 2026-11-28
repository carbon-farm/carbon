import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsLatitude, IsLongitude, IsNumber, IsOptional, IsPositive, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { CropDetailDto } from './crop-detail.dto';

export class CreateFarmLandDto {
  @IsString()
  @MinLength(2)
  label!: string;

  @IsString()
  @MinLength(5)
  address!: string;

  @IsNumber()
  @IsPositive()
  landSizeAcres!: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  primaryCrops!: string[];

  // Variety and planting details, for any of the crops above.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CropDetailDto)
  cropDetails?: CropDetailDto[];

  // Optional GPS pin from the browser's Geolocation API — either both are
  // present or neither is; there's no case for one without the other.
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @IsOptional()
  @IsLongitude()
  longitude?: number;
}
