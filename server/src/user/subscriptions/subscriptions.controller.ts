import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Post,
  Put,
  Query,
  Req
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ViewTubeRequest } from 'common/viewtube-request';
import { Private } from 'server/auth/decorators/private.decorator';
import { PaginationQueryDto } from 'server/common/dto/pagination-query.dto';
import { ChannelBasicInfoDto } from 'server/core/channels/dto/channel-basic-info.dto';
import { Common } from 'server/core/common';
import { Limit } from 'server/limits/limit.decorator';
import { SubscribeMultipleRequestDto } from './dto/subscribe-multiple-request.dto';
import { SubscribedChannelsQueryDto } from './dto/subscribed-channels-query.dto';
import { SubscribedChannelsResponseDto } from './dto/subscribed-channels-response.dto';
import { SubscriptionFeedResponseDto } from './dto/subscription-feed-response.dto';
import { SubscriptionStatusDto } from './dto/subscription-status.dto';
import { SubscriptionsService } from './subscriptions.service';

// Runs before the body is validated
const countChannels = (request: ViewTubeRequest): number => {
  const { channels } = (request.body ?? {}) as Partial<SubscribeMultipleRequestDto>;
  return Array.isArray(channels) ? channels.length : 1;
};

@ApiTags('User')
@ApiCookieAuth()
@Private()
@Controller('user/subscriptions')
export class SubscriptionsController {
  constructor(
    private subscriptionsService: SubscriptionsService,
    private readonly logger: Logger
  ) {}

  @Get('channels')
  getSubscribedChannels(
    @Req() request: ViewTubeRequest,
    @Query() { limit, start, sort, filter }: SubscribedChannelsQueryDto
  ): Promise<SubscribedChannelsResponseDto> {
    const sortObj = Common.convertSortParams<ChannelBasicInfoDto>(sort);
    return this.subscriptionsService.getSubscribedChannels(
      request.user.username,
      limit,
      start,
      sortObj,
      filter
    );
  }

  @Get('videos')
  async getSubscriptionVideos(
    @Req() request: ViewTubeRequest,
    @Query() { limit, start }: PaginationQueryDto
  ): Promise<SubscriptionFeedResponseDto> {
    let feed = null;
    try {
      feed = await this.subscriptionsService.getSubscriptionFeed(
        request.user.username,
        limit,
        start
      );
    } catch (error) {
      this.logger.error(error);
    }
    return feed;
  }

  @Get(':channelId')
  getSubscription(
    @Req() request: ViewTubeRequest,
    @Param('channelId') channelId: string
  ): Promise<SubscriptionStatusDto> {
    return this.subscriptionsService.getSubscription(request.user.username, channelId);
  }

  @Limit('subscriptions')
  @Put(':channelId')
  createSubscription(
    @Req() request: ViewTubeRequest,
    @Param('channelId') channelId: string
  ): Promise<SubscriptionStatusDto> {
    return this.subscriptionsService.subscribeToChannel(request.user.username, channelId);
  }

  @Limit('subscriptions', { amount: countChannels })
  @Post('multiple')
  createMultipleSubscriptions(
    @Req() request: ViewTubeRequest,
    @Body() { channels }: SubscribeMultipleRequestDto
  ): Promise<{
    successful: Array<SubscriptionStatusDto>;
    failed: Array<SubscriptionStatusDto>;
    existing: Array<SubscriptionStatusDto>;
  }> {
    return this.subscriptionsService.subscribeToMultipleChannels(request.user.username, channels);
  }

  @Delete(':channelId')
  deleteSubscription(
    @Req() request: ViewTubeRequest,
    @Param('channelId') channelId: string
  ): Promise<SubscriptionStatusDto> {
    return this.subscriptionsService.unsubscribeFromChannel(request.user.username, channelId);
  }
}
