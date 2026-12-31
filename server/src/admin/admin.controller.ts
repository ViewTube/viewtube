import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  StreamableFile,
  UseGuards
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Private } from 'server/auth/decorators/private.decorator';
import { AdminGuard } from 'server/auth/guards/admin.guard';
import { CreateUserRequestDto } from 'server/user/dto/create-user-request.dto';
import { UserprofileDto } from 'server/user/dto/userprofile.dto';
import { AdminService } from './admin.service';
import { BlockVideoRequestDto } from './dto/block-video-request.dto';
import { InfoDto } from './dto/info.dto';
import { LogsDto } from './dto/logs.dto';
import { ServerSettingsDto } from './dto/server-settings.dto';
import { UpdateServerSettingsRequestDto } from './dto/update-server-settings-request.dto';

@ApiTags('Admin')
@UseGuards(AdminGuard)
@Private()
@ApiCookieAuth()
@Controller('admin')
export class AdminController {
  constructor(private adminService: AdminService) {}

  @Get('info')
  getInfo(): Promise<InfoDto> {
    return this.adminService.getInfo();
  }

  @Get('server-settings')
  getServerSettings(): Promise<ServerSettingsDto> {
    return this.adminService.getServerSettings();
  }

  @Post('server-settings')
  updateServerSettings(
    @Body() serverSettings: UpdateServerSettingsRequestDto
  ): Promise<ServerSettingsDto> {
    return this.adminService.updateServerSettings(serverSettings);
  }

  @Get('logs')
  getLogs(): Promise<LogsDto> {
    return this.adminService.getLogs();
  }

  @Get('logs/:logFile')
  downloadLogFile(@Param('logFile') logFile: string): Promise<StreamableFile> {
    return this.adminService.dowloadLogFile(logFile);
  }

  @Get('blocked-videos')
  async findAll(): Promise<string[]> {
    return this.adminService.getAllBlockedVideoIds();
  }

  @Get('blocked-videos/:id')
  async isVideoBlocked(@Param('id') id: string): Promise<boolean> {
    return this.adminService.isVideoBlocked(id);
  }

  @Post('blocked-videos')
  async create(@Body() { videoId }: BlockVideoRequestDto): Promise<string> {
    return this.adminService.blockVideoId(videoId);
  }

  @Delete('blocked-videos/:id')
  async delete(@Param('id') id: string): Promise<void> {
    return this.adminService.unblockVideoId(id);
  }

  @Post('users')
  async createUser(@Body() user: CreateUserRequestDto): Promise<UserprofileDto> {
    return this.adminService.createUser(user);
  }
}
