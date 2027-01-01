import { BadGatewayException, BadRequestException, Injectable, Logger } from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { URL } from 'node:url';
import { isHostAllowed } from 'server/common/proxy-allowlist';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { vtFetch } from 'server/common/vtFetch';
import { StreamLimiter } from 'server/limits/stream-limiter';
import { visitorOf } from 'server/limits/visitor';

@Injectable()
export class VideoplaybackService {
  constructor(
    private readonly logger: Logger,
    private streamLimiter: StreamLimiter
  ) {}

  async proxyStream(request: ViewTubeRequest, reply: FastifyReply): Promise<void> {
    let requestUrl = request.url;

    // URL constructor expects valid url
    if (!requestUrl.startsWith('http')) {
      requestUrl = `https://example.com${requestUrl}`;
    }
    const oldUrl = new URL(requestUrl);
    const urlHost = oldUrl.searchParams.get('__host');

    if (!urlHost) {
      throw new BadRequestException('__host parameter is required');
    }

    let newUrl: URL;
    try {
      newUrl = new URL(`https://${urlHost}/videoplayback`);
    } catch {
      throw new BadRequestException('Invalid __host parameter');
    }

    if (
      newUrl.hostname !== urlHost.toLowerCase() ||
      !isHostAllowed(newUrl.hostname, ['googlevideo.com'])
    ) {
      throw new BadRequestException('Invalid __host parameter');
    }

    try {
      for (const [key, value] of oldUrl.searchParams as any) {
        newUrl.searchParams.append(key, value);
      }

      const rawHeaders = request.raw.headers;
      const isSabrRequest = request.raw.method === 'POST';

      const headers: Record<string, string> = {
        'accept-language': rawHeaders['accept-language'],
        'accept-encoding': rawHeaders['accept-encoding'],
        'user-agent': rawHeaders['user-agent'],
        origin: 'https://www.youtube.com',
        referer: 'https://www.youtube.com/'
      };

      // SABR carries its byte range in the body; a Range header too gets a 206 the UMP
      // parser can't read.
      if (!isSabrRequest) {
        headers.range = rawHeaders.range;
      } else {
        headers['content-type'] = 'application/x-protobuf';
      }

      const fetchResponse = await vtFetch(newUrl.toString(), {
        method: request.raw.method,
        headers,
        body: isSabrRequest ? (request.body as Buffer) : undefined,
        useProxy: true
      });

      // SABR responses have no content-length; forwarding the missing header would make
      // Fastify send an empty one, which browsers reject.
      const forwarded = [
        'content-length',
        'content-type',
        'content-disposition',
        'accept-ranges',
        'content-range'
      ];
      for (const header of forwarded) {
        const value = fetchResponse.headers[header];
        if (value !== undefined) reply.header(header, value);
      }

      if (fetchResponse.headers['location']) {
        const newLocation = new URL(fetchResponse.headers['location'].toString());

        newLocation.searchParams.delete('__host');

        const searchParams = new URLSearchParams();
        for (const [key, value] of newLocation.searchParams) {
          searchParams.append(key, value);
        }
        searchParams.append('__host', newLocation.host);
        reply.header('location', `/api/videoplayback?${searchParams.toString()}`);
      }

      reply
        .status(fetchResponse.statusCode)
        .send(this.streamLimiter.limit(visitorOf(request), fetchResponse.body));
    } catch (error) {
      this.logger.error(`Videoplayback proxy failed for ${urlHost}`, error);
      throw new BadGatewayException({
        message: `Failed to proxy videoplayback from ${urlHost}`,
        description: 'YouTube could not be reached'
      });
    }
  }
}
