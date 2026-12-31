import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cache } from 'cache-manager';
import { FastifyReply } from 'fastify';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { VTVideoDto } from 'server/mapper/dto/vt-video.dto';
import { HistoryService } from 'server/user/history/history.service';
import {
  COOLDOWN_TTL_MS,
  DAY_MS,
  DEGRADED_TTL_MS,
  HOME_FEED_CACHE_KEY,
  HOME_FEED_COOLDOWN_KEY
} from './category-feed/category-feed.constants';
import { CategoryFeedService } from './category-feed/category-feed.service';
import { HomeFeedDto } from './dto/home-feed.dto';

@Injectable()
export class HomepageService {
  private readonly logger = new Logger(HomepageService.name);

  constructor(
    private historyService: HistoryService,
    private categoryFeedService: CategoryFeedService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache
  ) {}

  async getHomeFeed(request: ViewTubeRequest, reply: FastifyReply): Promise<HomeFeedDto> {
    const username = request?.user?.username;
    let videos = await this.cacheManager.get<Array<VTVideoDto>>(HOME_FEED_CACHE_KEY);

    if (!videos?.length) {
      videos = await this.buildAndCacheHomeFeed();
    }

    if (username) {
      reply.header('Cache-Control', 'private, no-store');

      if (videos.length) {
        return {
          videos: await this.historyService.enhanceVideoListWithHistory(username, videos)
        };
      }
    } else {
      reply.header(
        'Cache-Control',
        videos.length ? `public, max-age=${DAY_MS / 1000}` : 'no-store'
      );
    }

    return { videos };
  }

  private async buildAndCacheHomeFeed(): Promise<Array<VTVideoDto>> {
    // YouTube can fail on all sources at once, don't hammer it on every request while it does
    const coolingDown = await this.cacheManager.get(HOME_FEED_COOLDOWN_KEY);
    if (coolingDown) return [];

    const { videos, degraded } = await this.categoryFeedService.getMixedFeed();

    if (videos.length) {
      await this.cacheManager.set(HOME_FEED_CACHE_KEY, videos, degraded ? DEGRADED_TTL_MS : DAY_MS);
    } else {
      await this.cacheManager.set(HOME_FEED_COOLDOWN_KEY, true, COOLDOWN_TTL_MS);
      this.logger.warn('Home feed is empty, all sources failed');
    }

    return videos;
  }
}
