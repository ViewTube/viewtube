import { IsString } from 'class-validator';

export class DeleteUserRequestDto {
  /** Has to match the user that is logged in. */
  @IsString()
  username: string;
}
