import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BlockedVideo } from 'server/admin/schemas/blocked-video';
import { innertubeClient } from 'server/common/innertube/innertube';
import {
  countryOfExit,
  dropEgressDispatcher,
  isActiveExit,
  pickExit,
  reportExit,
  withTrace
} from 'server/common/playback/egress.client';
import { logEvent, tokenHash } from 'server/common/playback/events';
import { minterConfigured, mintToken } from 'server/common/playback/minter.client';
import { PlaybackStore } from 'server/common/playback/playback.store';
import sharp from 'server/common/sharp';
import { vtFetch } from 'server/common/vtFetch';
import { DislikeDto } from 'server/core/videos/dto/dislike.dto';
import { toVTVideoInfoDto } from 'server/mapper/converter/video-info/vt-video-info.converter';
import { VTSabrDto } from 'server/mapper/dto/vt-sabr.dto';
import { VTVideoInfoDto } from 'server/mapper/dto/vt-video-info.dto';
import type { Innertube } from 'youtubei.js';
import { version } from '../../../../package.json';
import { DislikesRateLimiter } from './dislikes-rate-limiter';
import { SponsorBlockSegmentsDto } from './dto/sponsorblock/sponsorblock-segments.dto';
import { VideoBasicInfoDto } from './dto/video-basic-info.dto';
import { buildSabrBlock } from './sabr.builder';
import { VideoBasicInfo } from './schemas/video-basic-info.schema';
import { isVideoGone, videoNotFound, videoNotPlayable, videoUpstreamFailed } from './video-errors';

const dislikesRateLimited = (): never => {
  throw new ServiceUnavailableException({
    message: 'Dislike information is temporarily unavailable',
    description: 'This server has reached the request limit of returnyoutubedislike'
  });
};

/**
 * youtubei.js returns an empty `basic_info` instead of throwing when there is no video data.
 * Upcoming premieres have details but no stream, so the id decides, not the status.
 */
const VIDEO_CACHE_SECONDS = 300;
/** Short, so that videos get their token soon after the minter is back. */
const VIDEO_CACHE_SECONDS_WITHOUT_TOKEN = 30;

type VideoInfo = Awaited<ReturnType<Innertube['getInfo']>>;

/** What an exit can be blamed for when a video does not open on it. */
const refusalOf = (videoInfo: VideoInfo): 'login-required' | 'unplayable' | undefined => {
  if (videoInfo.basic_info?.id) return undefined;
  const { status, reason } = videoInfo.playability_status ?? {};
  // LOGIN_REQUIRED also covers private and age-restricted videos; the reason says which.
  if (status === 'LOGIN_REQUIRED' && (!reason || /\bbot\b/i.test(reason))) return 'login-required';
  if (status === 'UNPLAYABLE' && /\bcountry\b/i.test(reason ?? '')) return 'unplayable';
  return undefined;
};

const assertPlayable = (videoInfo: {
  basic_info?: { id?: string };
  playability_status?: { status?: string; reason?: string };
}) => {
  if (videoInfo.basic_info?.id) return;
  videoNotPlayable(videoInfo.playability_status?.status, videoInfo.playability_status?.reason);
};

@Injectable()
export class VideosService {
  constructor(
    @InjectModel(BlockedVideo.name)
    private readonly blockedVideoModel: Model<BlockedVideo>,
    @InjectModel(VideoBasicInfo.name)
    private readonly VideoBasicInfoModel: Model<VideoBasicInfo>,
    private readonly configService: ConfigService,
    private readonly dislikesRateLimiter: DislikesRateLimiter,
    private readonly playbackStore: PlaybackStore
  ) {}

  private readonly externalApiHeaders = { 'user-agent': `ViewTube/${version}` };

  private getExternalApiUrl(
    key: 'VIEWTUBE_SPONSORBLOCK_URL' | 'VIEWTUBE_RETURNYOUTUBEDISLIKE_URL'
  ): string {
    return this.configService.get<string>(key).replace(/\/+$/, '');
  }

  async getDash(id: string): Promise<string> {
    const isVideoBlocked = await this.blockedVideoModel.findOne({ videoId: id });
    if (isVideoBlocked) {
      throw new ForbiddenException('This video has been blocked for copyright reasons.');
    }

    let videoInfo: Awaited<ReturnType<Innertube['getBasicInfo']>>;

    // Outside the try, so assertPlayable's error isn't reported as a manifest failure.
    try {
      const client = await innertubeClient();
      videoInfo = await client.getBasicInfo(id);
    } catch (error) {
      if (isVideoGone(error)) videoNotFound();
      videoUpstreamFailed('information', error);
    }

    assertPlayable(videoInfo);

    try {
      return await videoInfo.toDash({
        url_transformer: (url: URL) => {
          url.searchParams.append('__host', url.host);
          return url;
        }
      });
    } catch (error) {
      if (isVideoGone(error)) videoNotFound();
      videoUpstreamFailed('dash manifest', error);
    }
  }

  async getById(id: string): Promise<VTVideoInfoDto> {
    const isVideoBlocked = await this.blockedVideoModel.findOne({ videoId: id });
    if (isVideoBlocked) {
      throw new ForbiddenException('This video has been blocked for copyright reasons.');
    }

    const cached = await this.playbackStore.cachedVideo(id);
    if (cached && (await this.isStillUsable(cached))) {
      logEvent('video.served', { trace: cached.sabr?.trace, videoId: id, cached: true });
      return cached;
    }

    const video = await this.playbackStore.openOnce(id, () => this.open(id));
    logEvent('video.served', { trace: video.sabr?.trace, videoId: id, cached: false });
    return video;
  }

  /** A video is bound to the exit it was opened on, so its response is only good while that is. */
  private async isStillUsable(video: VTVideoInfoDto): Promise<boolean> {
    const exit = video.sabr?.egress;
    if (!exit) return true;
    return (await isActiveExit(exit)) && !(await this.playbackStore.suspectExits()).includes(exit);
  }

  /**
   * Opens the video on an exit, under a new trace and with a token if there is a minter. An exit
   * that YouTube refuses is reported, and the video is tried once more on another one.
   */
  private async openOnExit(
    id: string,
    trace: string,
    poToken?: string
  ): Promise<{ videoInfo: VideoInfo; client: Innertube; exit?: string }> {
    const avoid = { exits: await this.playbackStore.suspectExits(), country: undefined as string };

    for (let attempt = 1; ; attempt++) {
      const exit = await pickExit(avoid);
      const client = await innertubeClient(exit);
      const lastAttempt = !exit || attempt === 2;

      let refusal: 'login-required' | 'unplayable' | 'failed';
      try {
        const videoInfo = await withTrace(trace, () =>
          client.getInfo(id, poToken ? { po_token: poToken } : undefined)
        );
        refusal = refusalOf(videoInfo);
        if (!refusal || lastAttempt) return { videoInfo, client, exit };
      } catch (error) {
        // YouTube also refuses an exit with a 403 for the player request.
        if (isVideoGone(error) || lastAttempt) throw error;
        refusal = 'failed';
      }

      reportExit(exit, refusal, id, trace);
      if (refusal === 'unplayable') {
        avoid.country = await countryOfExit(exit);
      } else {
        // YouTube keeps refusing a connection it has refused once.
        dropEgressDispatcher(exit, trace);
        await this.playbackStore.suspectExit(exit);
      }
      avoid.exits.push(exit);
      logEvent('video.failover', { trace, videoId: id, from: exit, reason: refusal });
    }
  }

  private async open(id: string): Promise<VTVideoInfoDto> {
    const startedAt = performance.now();
    const trace = randomBytes(9).toString('base64url');
    const minted = await mintToken(id, trace);

    let videoInfo: VideoInfo;
    let client: Innertube;
    let exit: string | undefined;

    try {
      ({ videoInfo, client, exit } = await this.openOnExit(id, trace, minted.token));
    } catch (error) {
      logEvent(
        'video.open',
        { trace, videoId: id, error: String(error?.message ?? error) },
        'warn'
      );
      if (isVideoGone(error)) videoNotFound();
      videoUpstreamFailed('information', error);
    }

    logEvent('video.open', {
      trace,
      videoId: id,
      exit,
      ...(minted.token ? { tokenHash: tokenHash(minted.token) } : { noToken: minted.why }),
      mintMs: minted.ms,
      status: videoInfo.playability_status?.status,
      ms: Math.round(performance.now() - startedAt),
      movedFrom: await this.playbackStore.movedFrom(id)
    });

    assertPlayable(videoInfo);

    let dashManifest: string | null = null;
    let sabr: VTSabrDto | null = null;

    // Live has neither a manifest nor usable formats, so it never gets a SABR block.
    if (!videoInfo.basic_info.is_live) {
      try {
        sabr = await buildSabrBlock(videoInfo, client, {
          poToken: minted.token,
          egress: exit,
          trace
        });
      } catch {
        // Fall through to the legacy DASH path below.
      }

      if (!sabr) {
        try {
          dashManifest = await videoInfo.toDash({
            url_transformer: (url: URL) => {
              url.searchParams.append('__host', url.host);
              return url;
            }
          });
        } catch {
          // Ignore silently
        }
      }
    }

    let video: VTVideoInfoDto;

    try {
      video = toVTVideoInfoDto(videoInfo as unknown, { dashManifest, sabr });
    } catch (error) {
      videoUpstreamFailed('information', error);
    }

    const videoBasicInfo: VideoBasicInfoDto = {
      author: video.author.name,
      authorId: video.author.id,
      authorThumbnails: video.author.thumbnails,
      authorThumbnailUrl: video.author.thumbnails?.[0].url,
      authorVerified: video.author.isVerified,
      description: video.description,
      likeCount: isNaN(video.likeCount) ? 0 : video.likeCount,
      lengthSeconds: video.duration.seconds,
      lengthString: video.duration.text,
      publishedText: video.published.text,
      published: video.published.date.getTime(),
      title: video.title,
      videoId: video.id,
      videoThumbnails: video.thumbnails,
      viewCount: video.viewCount,
      live: video.live
    };
    await this.VideoBasicInfoModel.findOneAndUpdate({ videoId: id }, videoBasicInfo, {
      upsert: true
    }).exec();

    await this.playbackStore.rememberTrace(trace, {
      videoId: id,
      exit,
      openedAt: Date.now(),
      hadToken: !!minted.token
    });
    await this.playbackStore.cacheVideo(
      video,
      minterConfigured() && !minted.token ? VIDEO_CACHE_SECONDS_WITHOUT_TOKEN : VIDEO_CACHE_SECONDS
    );

    return video;
  }

  async getDislikes(id: string): Promise<DislikeDto> {
    if (!(await this.dislikesRateLimiter.tryAcquire())) dislikesRateLimited();

    const { body, statusCode, headers } = await vtFetch<DislikeDto & { status?: number }>(
      `${this.getExternalApiUrl('VIEWTUBE_RETURNYOUTUBEDISLIKE_URL')}/Votes`,
      {
        headers: this.externalApiHeaders,
        query: { videoId: id }
      }
    );

    if (statusCode === 429) {
      await body.dump();
      await this.dislikesRateLimiter.block(parseInt(headers['retry-after'] as string) || 60);
      dislikesRateLimited();
    }

    if (!body) {
      throw new BadGatewayException({
        message: 'Error fetching dislike information',
        description: 'returnyoutubedislike did not answer'
      });
    }

    const responseObject = await body.json();

    if (!isNaN(responseObject.dislikes)) {
      return responseObject;
    }

    throw new BadGatewayException({
      message: 'Error fetching dislike information',
      description: responseObject.status
        ? `returnyoutubedislike answered with ${responseObject.status}`
        : 'returnyoutubedislike answered with something unreadable'
    });
  }

  async getSkipSegments(id: string): Promise<SponsorBlockSegmentsDto> {
    if (!id) {
      throw new BadRequestException('No video id provided');
    }

    const idHash = createHash('sha256').update(id).digest('hex').substring(0, 4);

    const categories = [
      'sponsor',
      'selfpromo',
      'interaction',
      'intro',
      'outro',
      'preview',
      'music_offtopic',
      'filler',
      'poi_highlight'
    ];

    const { body } = await vtFetch<SponsorBlockSegmentsDto[]>(
      `${this.getExternalApiUrl('VIEWTUBE_SPONSORBLOCK_URL')}/api/skipSegments/${idHash}`,
      {
        headers: this.externalApiHeaders,
        query: {
          categories: `["${categories.join('","')}"]`
        }
      }
    );

    if (!body) {
      throw new BadGatewayException({
        message: 'Error fetching skip segments',
        description: 'SponsorBlock did not answer'
      });
    }

    const skipSectionsArray = await body.json();

    if (!Array.isArray(skipSectionsArray)) {
      throw new BadGatewayException({
        message: 'Error fetching skip segments',
        description: 'SponsorBlock answered with something unreadable'
      });
    }

    const skipSections = skipSectionsArray?.find(el => el.videoID === id);

    if (skipSections) {
      return skipSections;
    }

    return {
      videoID: id,
      hash: idHash,
      segments: []
    };
  }

  async saveAuthorImage(imgUrl: string, channelId: string) {
    const arrBufferResponse = await vtFetch(imgUrl, { useProxy: true });
    const arrBuffer = await arrBufferResponse.body.arrayBuffer();

    if (!arrBuffer) {
      return;
    }
    try {
      const imgPath = path.join(global.__basedir, `channels/${channelId}.webp`);

      const imgBuffer = Buffer.from(arrBuffer);

      let success = true;

      const webpImage = await sharp(imgBuffer)
        .resize(36)
        .webp()
        .toBuffer()
        .catch(() => {
          success = false;
        });

      if (success && webpImage) {
        await fs.appendFile(imgPath, webpImage);
        return `channels/${channelId}/thumbnail/tiny.webp`;
      }
    } catch {
      // Ignore silently
    }
    return null;
  }
}
