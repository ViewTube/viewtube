import { LIMIT_LEVELS } from '@viewtube/shared';
import { IsBoolean, IsIn, IsString } from 'class-validator';

export class SetupRequestDto {
  @IsString()
  token: string;

  @IsString()
  username: string;

  @IsString()
  password: string;

  @IsBoolean()
  existingAccount: boolean;

  @IsBoolean()
  registrationEnabled: boolean;

  @IsBoolean()
  requireLoginEverywhere: boolean;

  @IsIn(LIMIT_LEVELS)
  visitorLimit: number;
}
