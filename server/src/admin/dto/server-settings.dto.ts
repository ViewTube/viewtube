import { IsBoolean } from 'class-validator';

export class ServerSettingsDto {
  @IsBoolean()
  registrationEnabled: boolean;

  @IsBoolean()
  requireLoginEverywhere: boolean;
}
