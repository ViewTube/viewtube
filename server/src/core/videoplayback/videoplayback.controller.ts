import { Controller, Get, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { FastifyReply } from 'fastify';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { Limit } from 'server/limits/limit.decorator';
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
}
