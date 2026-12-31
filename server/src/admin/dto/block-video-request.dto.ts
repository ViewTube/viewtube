import { IsString } from 'class-validator';

export class BlockVideoRequestDto {
  @IsString()
  videoId: string;
}
