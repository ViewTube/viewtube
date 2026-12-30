import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { BYPASS_AUTH_KEY } from '../decorators/bypass-auth.decorator';
import { IS_PRIVATE_KEY } from '../decorators/private.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { SessionAuth } from '../session/session-auth.provider';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private sessionAuth: SessionAuth
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);

    let isPrivate = this.reflector.getAllAndOverride<boolean>(IS_PRIVATE_KEY, targets);
    let isBypassAuth = this.reflector.getAllAndOverride<boolean>(BYPASS_AUTH_KEY, targets);

    // If loginRequiredEverywhere is set to true, then all routes are private by default
    if (global.requireLoginEverywhere === true) {
      isPrivate = true;
      isBypassAuth = false;
    }

    if (isBypassAuth) return true;
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<ViewTubeRequest>();
    const result = await this.sessionAuth.authenticate(context);

    if (result) {
      request.user = result.user;
      request.session = result.session;
    }
    if (isPrivate && !request.user) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
