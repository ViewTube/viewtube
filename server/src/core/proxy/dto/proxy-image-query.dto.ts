import { IsString } from 'class-validator';

export class ProxyImageQueryDto {
  /** Absolute url of the image to proxy. Only YouTube-owned hosts are allowed. */
  @IsString()
  url: string;
}
