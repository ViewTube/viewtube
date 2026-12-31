import { IsNotEmpty, IsString } from 'class-validator';

export class UpdateSessionRequestDto {
  @IsString()
  @IsNotEmpty()
  deviceName: string;

  @IsString()
  @IsNotEmpty()
  deviceType: string;
}
