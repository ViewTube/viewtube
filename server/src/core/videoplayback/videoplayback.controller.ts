import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { FastifyReply } from 'fastify';
import { logEvent } from 'server/common/playback/events';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { Limit } from 'server/limits/limit.decorator';
import { PlaybackReportRequestDto } from './dto/playback-report.request.dto';
import { VideoplaybackService } from './videoplayback.service';

@ApiTags('Core')
@Limit('streams')
@Controller('videoplayback')
export class VideoplaybackController {
  constructor(private videoplaybackService: VideoplaybackService) {}

  @Get()
  async getVideoplayback(@Res() reply: FastifyReply, @Req() request: ViewTubeRequest) {
    await this.videoplaybackService.proxyStream(request, reply);
  }

  /** SABR segment requests: a protobuf body in, a UMP stream back. */
  @Post()
  async postVideoplayback(@Res() reply: FastifyReply, @Req() request: ViewTubeRequest) {
    await this.videoplaybackService.proxyStream(request, reply);
  }

  /** Without this no log shows how a playback ended. Nothing acts on it. */
  @Limit('other')
  @HttpCode(204)
  @Post('report')
  async reportPlayback(@Body() report: PlaybackReportRequestDto): Promise<void> {
    const { trace, videoId, kind, position, hadToken } = report;
    logEvent('playback.report', { trace, videoId, kind, position, hadToken });
  }
}
