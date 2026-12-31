import { Type } from 'class-transformer';
import {
  IsDefined,
  IsNumber,
  IsOptional,
  IsString,
  ValidateBy,
  ValidateNested
} from 'class-validator';
import { PushSubscription } from 'web-push';
import { isPushServiceEndpoint } from '../push-endpoint';
import { NotificationsSubscriptionKeys } from './notifications-subscription-keys.dto';

export class PushSubscriptionRequestDto implements PushSubscription {
  @IsString()
  @ValidateBy({
    name: 'isPushServiceEndpoint',
    validator: {
      validate: isPushServiceEndpoint,
      defaultMessage: () => 'This push service is not supported'
    }
  })
  endpoint: string;

  @IsOptional()
  @IsNumber()
  expirationTime?: number;

  @IsDefined()
  @ValidateNested()
  @Type(() => NotificationsSubscriptionKeys)
  keys: NotificationsSubscriptionKeys;
}
