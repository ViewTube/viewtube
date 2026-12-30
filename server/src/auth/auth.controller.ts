import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { Public } from './decorators/public.decorator';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(204)
  async login(
    @Body('username') username: string,
    @Body('password') password: string,
    @Body('deviceName') deviceName: string,
    @Body('deviceType') deviceType: string
  ): Promise<void> {
    const user = await this.authService.validateUser(username, password);
    if (!user) {
      throw new UnauthorizedException('Invalid username or password');
    }

    await this.authService.login(user.id, deviceName, deviceType);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(): Promise<void> {
    await this.authService.logout();
  }
}
