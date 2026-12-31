import { IsString } from 'class-validator';

export class RegistrationRequestDto {
  @IsString()
  username: string;

  @IsString()
  password: string;

  @IsString()
  captchaToken: string;

  @IsString()
  captchaSolution: string;
}
