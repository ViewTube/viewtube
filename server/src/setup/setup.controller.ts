import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from 'server/auth/decorators/public.decorator';
import { SetupInfoDto } from './dto/setup-info.dto';
import { SetupRequestDto } from './dto/setup-request.dto';
import { SetupTokenRequestDto } from './dto/setup-token-request.dto';
import { SetupService } from './setup.service';

@ApiTags('Setup')
@Public()
@Controller('setup')
export class SetupController {
  constructor(private setupService: SetupService) {}

  @ApiOperation({ summary: 'Check the setup token from the server log' })
  @Post('token')
  @HttpCode(200)
  checkToken(@Body() body: SetupTokenRequestDto): Promise<SetupInfoDto> {
    return this.setupService.checkToken(body.token);
  }

  @ApiOperation({ summary: 'Set the admin account and the server settings' })
  @Post()
  @HttpCode(204)
  completeSetup(@Body() setup: SetupRequestDto): Promise<void> {
    return this.setupService.completeSetup(setup);
  }
}
