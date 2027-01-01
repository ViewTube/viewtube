import { Body, Controller, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { Public } from '../decorators/public.decorator';
import { RegistrationRequestDto } from './dto/registration-request.dto';
import { RegisterService } from './register.service';

@ApiTags('Auth')
@Controller('auth')
export class RegisterController {
  constructor(private registerService: RegisterService) {}

  @ApiOperation({
    summary: 'Register a new user',
    description: `Request a captcha through the /auth/captcha endpoint,
    solve it, and pass the solution alongside the new user's credentials.`
  })
  @Public()
  @Post('register')
  registerUser(
    @Req() request: ViewTubeRequest,
    @Body() user: RegistrationRequestDto
  ): Promise<any> {
    return this.registerService.registerUser(request, user);
  }
}
