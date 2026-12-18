import { NormalizedMobile } from '../../../common/mobile';
import { IsEnum } from 'class-validator';
import { OtpPurpose } from '@prisma/client';

export class RequestOtpDto {
  @NormalizedMobile()
  mobileNumber!: string;

  @IsEnum(OtpPurpose)
  purpose!: OtpPurpose;
}
