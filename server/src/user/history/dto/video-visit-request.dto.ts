import { IsNumber, IsOptional } from 'class-validator';

/** Both are `null` while the player does not know them, for example the length of a livestream. */
export class VideoVisitRequestDto {
  @IsOptional()
  @IsNumber()
  progressSeconds?: number;

  @IsOptional()
  @IsNumber()
  lengthSeconds?: number;
}
