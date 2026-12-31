import { IsString } from 'class-validator';

export class ProxyTextQueryDto {
  /** Absolute url of the text document to proxy. Only YouTube's timedtext api is allowed. */
  @IsString()
  url: string;
}
