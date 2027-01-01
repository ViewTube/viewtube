import { BadRequestException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { DEFAULT_LIMIT_LEVEL } from '@viewtube/shared';
import { createReadStream, existsSync } from 'fs';
import { readdir, stat } from 'fs/promises';
import { Model } from 'mongoose';
import { basename, join, resolve } from 'path';
import { AppClusterService } from 'server/app-cluster.service';
import { proxyEnabled } from 'server/common/proxyAgent';
import { vtFetch } from 'server/common/vtFetch';
import { LimitsService } from 'server/limits/limits.service';
import { CreateUserRequestDto } from '../user/dto/create-user-request.dto';
import { UserprofileDto } from '../user/dto/userprofile.dto';
import { UserService } from '../user/user.service';
import { InfoDto } from './dto/info.dto';
import { LogsDto } from './dto/logs.dto';
import { ServerSettingsDto } from './dto/server-settings.dto';
import { BlockedVideo } from './schemas/blocked-video';
import { ServerSettings } from './schemas/server-settings';

export const INSTANCE_STATE_CHANGED = 'instance-state-changed';

@Injectable()
export class AdminService {
  constructor(
    private configService: ConfigService,
    @InjectModel(BlockedVideo.name)
    private readonly BlockedVideoModel: Model<BlockedVideo>,
    @InjectModel(ServerSettings.name)
    private readonly ServerSettingsModel: Model<ServerSettings>,
    private userService: UserService,
    private limitsService: LimitsService
  ) {}

  async getInfo(): Promise<InfoDto> {
    const serverIpV4Response: any = await vtFetch('https://api.ipify.org?format=json').then(res =>
      res.body.json()
    );

    const serverIpV6Response: any = await vtFetch('https://api64.ipify.org?format=json').then(res =>
      res.body.json()
    );

    let proxyIpV4Response: any = { ip: null };
    let proxyIpV6Response: any = { ip: null };

    if (proxyEnabled()) {
      proxyIpV4Response = await vtFetch('https://api.ipify.org?format=json', {
        useProxy: true
      }).then(res => res.body.json());

      proxyIpV6Response = await vtFetch('https://api64.ipify.org?format=json', {
        useProxy: true
      }).then(res => res.body.json());
    }

    return {
      serverIpV4: serverIpV4Response.ip,
      serverIpV6: serverIpV6Response.ip,
      proxyIpV4: proxyIpV4Response.ip ?? 'No proxy configuration detected',
      proxyIpV6: proxyIpV6Response.ip ?? 'No proxy configuration detected'
    };
  }

  async getLogs(): Promise<LogsDto> {
    let logFolder = resolve(__dirname, '../logs');
    if (this.configService.get('VIEWTUBE_BASE_DIR')) {
      logFolder = resolve(this.configService.get('VIEWTUBE_BASE_DIR'), 'logs');
    }

    const logFiles = await readdir(logFolder);

    const logPromises = logFiles
      .filter(file => !file.endsWith('.gz'))
      .map(async file => {
        const fileInfo = await stat(resolve(logFolder, file));
        return {
          name: file,
          size: fileInfo.size,
          created: fileInfo.birthtimeMs,
          lastModified: fileInfo.mtimeMs
        };
      });

    const resolvedLogs = await Promise.allSettled(logPromises);

    const logs = resolvedLogs
      .map(logResult => {
        if (logResult.status === 'fulfilled') {
          return logResult.value;
        }
        return null;
      })
      .filter(log => log !== null)
      .sort((a, b) => b.name.localeCompare(a.name));

    return {
      logFiles: logs,
      location: logFolder
    };
  }

  async createUser(user: CreateUserRequestDto): Promise<UserprofileDto> {
    const createdUser = await this.userService.create(user);
    return createdUser;
  }

  defaultSettings: ServerSettingsDto = {
    registrationEnabled: true,
    requireLoginEverywhere: false,
    visitorLimit: DEFAULT_LIMIT_LEVEL
  };

  async getServerSettings(): Promise<ServerSettingsDto> {
    const serverSettings = await this.ServerSettingsModel.findOne({ version: 1 }).exec();
    if (!serverSettings) {
      return this.defaultSettings;
    }
    return { ...this.defaultSettings, ...serverSettings.toObject() };
  }

  async updateServerSettings(
    newServerSettings: Partial<ServerSettingsDto>
  ): Promise<ServerSettingsDto> {
    const settings = await this.saveServerSettings(newServerSettings);
    await this.publishInstanceState();
    return settings;
  }

  async applyInstanceState(): Promise<void> {
    const { registrationEnabled, requireLoginEverywhere, visitorLimit } =
      await this.getServerSettings();
    const setupRequired = !(await this.userService.hasAdmin());

    global.requireLoginEverywhere = requireLoginEverywhere;
    this.limitsService.level = visitorLimit;
    process.env.NUXT_PUBLIC_REGISTRATION_ENABLED = String(registrationEnabled);
    process.env.NUXT_PUBLIC_REQUIRE_LOGIN_EVERYWHERE = String(requireLoginEverywhere);
    process.env.NUXT_PUBLIC_SETUP_REQUIRED = String(setupRequired);
  }

  async publishInstanceState(): Promise<void> {
    await this.applyInstanceState();
    AppClusterService.broadcast(INSTANCE_STATE_CHANGED);
  }

  async saveServerSettings(
    newServerSettings: Partial<ServerSettingsDto>
  ): Promise<ServerSettingsDto> {
    const previousSettings = await this.getServerSettings();

    const settingsToSet: ServerSettingsDto = {
      ...previousSettings,
      ...newServerSettings
    };

    const newSettings = await this.ServerSettingsModel.findOneAndUpdate(
      { version: 1 },
      { version: 1, ...settingsToSet },
      {
        new: true,
        upsert: true
      }
    ).exec();

    return newSettings;
  }

  async dowloadLogFile(logFile: string): Promise<StreamableFile> {
    let logFolder = resolve(__dirname, '../logs');
    if (this.configService.get('VIEWTUBE_BASE_DIR')) {
      logFolder = resolve(this.configService.get('VIEWTUBE_BASE_DIR'), 'logs');
    }

    const sanitizedLogFile = basename(logFile);
    const logFilePath = join(logFolder, sanitizedLogFile);

    if (!existsSync(logFilePath)) {
      throw new NotFoundException('Log file not found');
    }

    const logFileStream = createReadStream(logFilePath);

    return new StreamableFile(logFileStream, {
      disposition: 'attachment'
    });
  }

  async getAllBlockedVideoIds(): Promise<string[]> {
    const blockedVideos = await this.BlockedVideoModel.find().exec();
    return blockedVideos.map(video => video.videoId);
  }

  async isVideoBlocked(videoId: string): Promise<boolean> {
    const blockedVideo = await this.BlockedVideoModel.findOne({ videoId }).exec();
    return !!blockedVideo;
  }

  async blockVideoId(videoId: string): Promise<string> {
    const videoIdToBlock = videoId.trim();
    if (!videoIdToBlock) {
      throw new BadRequestException();
    }
    const blockedVideo = await this.BlockedVideoModel.findOneAndUpdate(
      { videoId },
      { videoId },
      { new: true, upsert: true }
    );
    return blockedVideo.videoId;
  }

  async unblockVideoId(videoId: string): Promise<void> {
    await this.BlockedVideoModel.findOneAndDelete({ videoId });
  }
}
