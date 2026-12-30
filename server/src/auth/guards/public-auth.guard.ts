import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { isHttps } from '@viewtube/shared';
import { FastifyReply } from 'fastify';
import { Model, Types } from 'mongoose';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { User } from 'server/user/schemas/user.schema';
import { BYPASS_AUTH_KEY } from '../decorators/bypass-auth.decorator';
import { IS_PRIVATE_KEY } from '../decorators/private.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { Session } from '../schemas/session.schema';
import { setAuthCookies } from '../set-auth-cookies';

@Injectable()
export class PublicAuthGuard implements CanActivate {
  constructor(
    private jwtService: JwtService,
    private configService: ConfigService,
    private reflector: Reflector,
    @InjectModel(Session.name)
    private readonly SessionModel: Model<Session>,
    @InjectModel(User.name)
    private readonly UserModel: Model<User>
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
    const reply = context.switchToHttp().getResponse<FastifyReply>();
    const accessToken = this.extractAccessTokenFromCookie(request);
    const refreshToken = this.extractRefreshTokenFromCookie(request);

    if (refreshToken) {
      const user =
        (await this.findUser(await this.getTokenUserId(accessToken))) ??
        (await this.refreshSession(refreshToken, reply));

      if (user) request.user = user;
    }
    if (isPrivate && !request.user) {
      throw new UnauthorizedException();
    }
    return true;
  }

  private async getTokenUserId(token: string): Promise<string | null> {
    if (!token) return null;
    try {
      const payload = await this.jwtService.verifyAsync(token, {
        secret: this.configService.get('VIEWTUBE_JWT_SECRET')
      });
      return payload.sub;
    } catch {
      return null;
    }
  }

  private async findUser(userId: string | Types.ObjectId): Promise<ViewTubeRequest['user'] | null> {
    if (!userId) return null;

    const user = await this.UserModel.findById(userId).select('username').lean().exec();
    return user && { id: user._id.toString(), username: user.username };
  }

  private async refreshSession(
    refreshToken: string,
    reply: FastifyReply
  ): Promise<ViewTubeRequest['user'] | null> {
    const session = await this.SessionModel.findOne({ refreshToken }).exec();
    const user = await this.findUser(session?.userId);
    if (!user) return null;

    const accessToken = await this.jwtService.signAsync(
      { sub: user.id },
      {
        secret: this.configService.get('VIEWTUBE_JWT_SECRET')
      }
    );

    await this.SessionModel.findOneAndUpdate(
      { refreshToken },
      {
        expiresAt: Date.now()
      }
    ).exec();

    const secure = this.configService.get('NODE_ENV') === 'production' && isHttps();
    setAuthCookies({ reply, accessToken, refreshToken, secure });

    return user;
  }

  private extractAccessTokenFromCookie(request: ViewTubeRequest): string | undefined {
    return request.cookies ? request.cookies.AccessToken : undefined;
  }

  private extractRefreshTokenFromCookie(request: ViewTubeRequest): string | undefined {
    return request.cookies ? request.cookies.RefreshToken : undefined;
  }
}
