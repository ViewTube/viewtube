import { Type } from 'class-transformer';
import { Allow, IsArray, ValidateNested } from 'class-validator';

export class ChannelToSubscribeDto {
  @Allow()
  channelId: string;
}

export class SubscribeMultipleRequestDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChannelToSubscribeDto)
  channels: Array<ChannelToSubscribeDto>;
}
