import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FastifyReply } from 'fastify';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { LIMIT_KEY, LimitOptions } from './limit.decorator';
import { LimitsService } from './limits.service';
import { StreamLimiter } from './stream-limiter';
import { visitorOf } from './visitor';

@Injectable()
export class LimitGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private limitsService: LimitsService,
    private streamLimiter: StreamLimiter
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { kind, item, amount } = this.reflector.getAllAndOverride<LimitOptions>(LIMIT_KEY, [
      context.getHandler(),
      context.getClass()
    ]) ?? { kind: 'other' };

    const request = context.switchToHttp().getRequest<ViewTubeRequest>();

    if (kind === 'streams') {
      await this.streamLimiter.open(
        visitorOf(request),
        context.switchToHttp().getResponse<FastifyReply>()
      );
    } else if (kind) {
      await this.limitsService.take(kind, visitorOf(request), {
        item: item?.(request),
        amount: amount?.(request)
      });
    }
    return true;
  }
}
