import { Type } from 'class-transformer';
import { IsDefined, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';
import { PushSubscription } from 'web-push';
import { NotificationsSubscriptionKeys } from './notifications-subscription-keys.dto';

export class PushSubscriptionRequestDto implements PushSubscription {
  @IsString()
  endpoint: string;

  @IsOptional()
  @IsNumber()
  expirationTime?: number;

  @IsDefined()
  @ValidateNested()
  @Type(() => NotificationsSubscriptionKeys)
  keys: NotificationsSubscriptionKeys;
}
