import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from 'server/auth/decorators/public.decorator';
import { SetupInfoDto } from './dto/setup-info.dto';
import { SetupTokenDto } from './dto/setup-token.dto';
import { SetupDto } from './dto/setup.dto';
import { SetupService } from './setup.service';

@ApiTags('Setup')
@Public()
@Controller('setup')
export class SetupController {
  constructor(private setupService: SetupService) {}

  @ApiOperation({ summary: 'Check the setup token from the server log' })
  @Post('token')
  @HttpCode(200)
  checkToken(@Body() body: SetupTokenDto): Promise<SetupInfoDto> {
    return this.setupService.checkToken(body?.token);
  }

  @ApiOperation({ summary: 'Set the admin account and the server settings' })
  @Post()
  @HttpCode(204)
  completeSetup(@Body() setup: SetupDto): Promise<void> {
    return this.setupService.completeSetup(setup);
  }
}
