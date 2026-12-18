import { NormalizedMobile } from '../../../common/mobile';
import { IsString } from 'class-validator';

export class LoginDto {
  @NormalizedMobile()
  mobileNumber!: string;

  @IsString()
  password!: string;
}
