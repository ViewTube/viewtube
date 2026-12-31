import { IsString } from 'class-validator';

export class ProxyStreamQueryDto {
  /** Absolute url of the stream or manifest to proxy. Only YouTube-owned hosts are allowed. */
  @IsString()
  url: string;
  /** Origin of this instance, used to rewrite the urls inside a proxied hls manifest. */
  @IsString()
  originUrl: string;
}
