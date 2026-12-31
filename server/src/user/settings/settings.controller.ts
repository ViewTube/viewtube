import { Body, Controller, Get, HttpCode, Put, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Private } from 'server/auth/decorators/private.decorator';
import { SettingsDto } from './dto/settings.dto';
import { UpdateSettingsRequestDto } from './dto/update-settings-request.dto';
import { SettingsService } from './settings.service';

@ApiTags('User')
@ApiCookieAuth()
@Private()
@Controller('user/settings')
export class SettingsController {
  constructor(private settingsService: SettingsService) {}

  @ApiCookieAuth()
  @Put()
  @HttpCode(204)
  setSettings(@Body() settings: UpdateSettingsRequestDto, @Req() request: any): Promise<void> {
    return this.settingsService.setSettings(settings, request.user.username);
  }

  @ApiCookieAuth()
  @Get()
  getSettings(@Req() request: any): Promise<SettingsDto> {
    return this.settingsService.getSettings(request.user.username);
  }
}
