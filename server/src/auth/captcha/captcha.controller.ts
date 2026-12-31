import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CaptchaService } from './captcha.service';

import { Public } from '../decorators/public.decorator';
import { CaptchaDto } from './dto/captcha.dto';

@ApiTags('Auth')
@Controller('auth')
export class CaptchaController {
  constructor(private captchaService: CaptchaService) {}

  @Get('captcha')
  @Public()
  @ApiOperation({
    summary: 'Get a captcha',
    description: 'An ALTCHA proof-of-work challenge, see https://altcha.org/docs/'
  })
  getCaptcha(): Promise<CaptchaDto> {
    return this.captchaService.getCaptcha();
  }
}
