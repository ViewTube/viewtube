import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { UserService } from 'server/user/user.service';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private userService: UserService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<ViewTubeRequest>();

    if (!user?.username) return false;

    return this.userService.isAdmin(user.username);
  }
}
