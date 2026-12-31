import { IsString } from 'class-validator';

export class NotificationsSubscriptionKeys {
  @IsString()
  p256dh: string;

  @IsString()
  auth: string;
}
