import { IsString } from 'class-validator';

export class SetupTokenRequestDto {
  @IsString()
  token: string;
}
