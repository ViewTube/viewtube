import {
  applyDecorators,
  Controller,
  Get,
  Header,
  Query,
  Req,
  Res,
  StreamableFile
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { FastifyReply } from 'fastify';
import { BypassAuth } from 'server/auth/decorators/bypass-auth.decorator';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { Limit } from 'server/limits/limit.decorator';
import { ProxyImageQueryDto } from './dto/proxy-image-query.dto';
import { ProxyStreamQueryDto } from './dto/proxy-stream-query.dto';
import { ProxyTextQueryDto } from './dto/proxy-text-query.dto';
import { ProxyService } from './proxy.service';

const UntrustedContent = () =>
  applyDecorators(
    Header('X-Content-Type-Options', 'nosniff'),
    Header('Content-Security-Policy', 'sandbox')
  );

@ApiTags('Core')
@BypassAuth()
@Controller('proxy')
export class ProxyController {
  constructor(private proxyService: ProxyService) {}

  @Limit('images')
  @Get('image')
  @UntrustedContent()
  @ApiOkResponse({
    description: 'The proxied image, streamed from YouTube.',
    content: { 'image/*': { schema: { type: 'string', format: 'binary' } } }
  })
  @Header('Cache-Control', 'public, max-age=14400')
  async proxyImage(@Query() query: ProxyImageQueryDto): Promise<StreamableFile> {
    return this.proxyService.proxyImage(query.url);
  }

  @Get('text')
  @UntrustedContent()
  @ApiOkResponse({
    description: 'The proxied timedtext document, streamed from YouTube.',
    content: { 'text/xml': { schema: { type: 'string', format: 'binary' } } }
  })
  @Header('Cache-Control', 'public, max-age=86400')
  async proxyText(@Query() query: ProxyTextQueryDto): Promise<StreamableFile> {
    return this.proxyService.proxyText(query.url);
  }

  @Limit('streams')
  @Get('stream')
  @UntrustedContent()
  @ApiOkResponse({
    description: 'The proxied stream, or an hls manifest rewritten to point back at this endpoint.',
    content: {
      'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
      'application/vnd.apple.mpegurl': { schema: { type: 'string' } }
    }
  })
  async proxyStream(
    @Req() request: ViewTubeRequest,
    @Query() query: ProxyStreamQueryDto,
    @Res({ passthrough: true }) reply: FastifyReply
  ): Promise<StreamableFile | string> {
    return this.proxyService.proxyStream(request, query, reply);
  }
}
