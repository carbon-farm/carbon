import { NormalizedMobile } from '../../../common/mobile';
import { IsEnum, IsString, Length } from 'class-validator';
import { OtpPurpose } from '@prisma/client';

export class VerifyOtpDto {
  @NormalizedMobile()
  mobileNumber!: string;

  @IsString()
  @Length(6, 6)
  code!: string;

  @IsEnum(OtpPurpose)
  purpose!: OtpPurpose;
}
