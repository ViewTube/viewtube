import { Body, Controller, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Private } from 'server/auth/decorators/private.decorator';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import * as webPush from 'web-push';
import { PushSubscriptionRequestDto } from './dto/push-subscription-request.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('User')
@ApiCookieAuth()
@Private()
@Controller('user/notifications')
export class NotificationsController {
  constructor(
    private configService: ConfigService,
    private notificationsService: NotificationsService
  ) {}

  @ApiCookieAuth()
  @Post('subscribe')
  async subscribeToNotifications(
    @Body() subscription: PushSubscriptionRequestDto,
    @Req() request: ViewTubeRequest
  ): Promise<void> {
    const storedSubscription = await this.notificationsService.createNotificationsSubscription(
      subscription,
      request.user.username
    );

    const payload = JSON.stringify({
      title: 'Notifications enabled',
      body: 'ViewTube subscription notifications enabled'
    });

    webPush
      .sendNotification(storedSubscription, payload)
      .then()
      .catch(() => {
        // Ignore silently
      });
  }
}
