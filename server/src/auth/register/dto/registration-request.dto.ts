import { IsOptional, IsString } from 'class-validator';

export class RegistrationRequestDto {
  @IsString()
  username: string;

  @IsString()
  password: string;

  /** Base64 encoded JSON object with the `challenge` and its `solution` */
  @IsString()
  captcha: string;

  /** Honeypot: people can't see this field, so only bots fill it in */
  @IsOptional()
  @IsString()
  website?: string;
}
