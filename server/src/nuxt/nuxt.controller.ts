import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { FastifyReply, FastifyRequest } from 'fastify';
import { Public } from 'server/auth/decorators/public.decorator';
import { Limit } from 'server/limits/limit.decorator';
import { NuxtService } from './nuxt.service';

@Controller()
@Public()
@Limit(null)
@ApiExcludeController()
export class NuxtController {
  constructor(private nuxtService: NuxtService) {}

  @Get('*')
  getPage(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return this.nuxtService.getPage(request, reply);
  }
}
