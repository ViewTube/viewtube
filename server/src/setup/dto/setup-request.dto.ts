import { IsBoolean, IsString } from 'class-validator';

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
}
