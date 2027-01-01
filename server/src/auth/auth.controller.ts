import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Limit } from 'server/limits/limit.decorator';
import { AuthService } from './auth.service';
import { Public } from './decorators/public.decorator';
import { LoginRequestDto } from './dto/login-request.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @Limit('passwordChecks')
  @Post('login')
  @HttpCode(204)
  async login(
    @Body() { username, password, deviceName, deviceType }: LoginRequestDto
  ): Promise<void> {
    const user = await this.authService.validateUser(username, password);
    if (!user) {
      throw new UnauthorizedException('Invalid username or password');
    }

    await this.authService.login(user.id, { deviceName, deviceType });
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(): Promise<void> {
    await this.authService.logout();
  }
}
