import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { isHttps, MIN_PASSWORD_LENGTH } from '@viewtube/shared';
import { ZipArchive } from 'archiver';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { FastifyReply } from 'fastify';
import fs from 'fs';
import humanizeDuration from 'humanize-duration';
import { Model } from 'mongoose';
import path from 'path';
import { SESSION_EXPIRATION, SESSION_MAX_AGE } from 'server/auth/constants/session';
import { createRefreshToken } from 'server/auth/create-refresh-token';
import { Session, SessionDocument } from 'server/auth/schemas/session.schema';
import { setAuthCookies } from 'server/auth/set-auth-cookies';
import sharp from 'server/common/sharp';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { ChannelBasicInfoDto } from 'server/core/channels/dto/channel-basic-info.dto';
import { Common } from 'server/core/common';
import { UserprofileDto } from 'server/user/dto/userprofile.dto';
import { Readable } from 'stream';
import { SessionDto } from './dto/session.dto';
import { UserprofileDetailsDto } from './dto/userprofile-details.dto';
import { HistoryService } from './history/history.service';
import { NotificationsService } from './notifications/notifications.service';
import { profileImage } from './profile-image';
import { User } from './schemas/user.schema';
import { SettingsService } from './settings/settings.service';
import { SubscriptionsService } from './subscriptions/subscriptions.service';
import { UserDto } from './user.dto';

const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

const getSessionExpiry = ({ expiresAt, createdAt }: SessionDocument): Date =>
  new Date(
    Math.min(
      expiresAt.getTime() + SESSION_EXPIRATION * 1000,
      createdAt.getTime() + SESSION_MAX_AGE * 1000
    )
  );

@Injectable()
export class UserService {
  constructor(
    @InjectModel(User.name)
    private readonly UserModel: Model<User>,
    @InjectModel(Session.name)
    private readonly SessionModel: Model<SessionDocument>,
    private settingsService: SettingsService,
    private historyService: HistoryService,
    private subscriptionsService: SubscriptionsService,
    private notificationsService: NotificationsService,
    private configService: ConfigService
  ) {}

  static getDateString(): string {
    const date = new Date();

    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}_${date.getHours()}-${date.getMinutes()}-${date.getSeconds()}`;
  }

  async hasUsers(): Promise<boolean> {
    return !!(await this.UserModel.exists({}));
  }

  async hasAdmin(): Promise<boolean> {
    return !!(await this.UserModel.exists({ admin: true }));
  }

  async isAdmin(username: string): Promise<boolean> {
    return !!(await this.UserModel.exists({ username, admin: true }));
  }

  async grantAdmin(username: string): Promise<void> {
    await this.UserModel.updateOne({ username }, { admin: true }).exec();
  }

  async getProfile(username: string): Promise<UserprofileDto> {
    if (username) {
      const userSettings = await this.settingsService.getSettings(username);
      const user = await this.UserModel.findOne({ username }).exec();

      if (!user) {
        throw new NotFoundException({
          message: 'User not found'
        });
      }

      return {
        username,
        profileImage: user.profileImage ? `/api/user/profile/image/${username}` : null,
        settings: userSettings,
        admin: user.admin
      };
    }
  }

  async getProfileDetails(username: string): Promise<UserprofileDetailsDto> {
    if (username) {
      const user = await this.UserModel.findOne({ username }).exec();
      const videoHistory = await this.historyService.getHistory(username, 10, 0, 'DESC');

      const subscribedChannelsCount =
        await this.subscriptionsService.getSubscribedChannelsCount(username);

      const videoStats = await this.historyService.getHistoryStats(username);

      return {
        username,
        profileImage: user.profileImage ? `/api/user/profile/image/${username}` : null,
        videoHistory: videoHistory.videos,
        registeredAt: (user as any).createdAt,
        totalVideosCount: videoStats.totalVideoCount,
        totalTimeString: humanizeDuration(videoStats.totalSeconds * 1000),
        subscribedChannelsCount,
        admin: user.admin
      };
    }
  }

  async getSessions(request: ViewTubeRequest): Promise<Array<SessionDto>> {
    const sessions = await this.SessionModel.find({ userId: request.user.id }).exec();

    return sessions.map(session => ({
      id: session._id?.toString(),
      deviceName: session.deviceName,
      deviceType: session.deviceType,
      updatedAt: session.updatedAt,
      current: session.refreshToken === request.cookies?.RefreshToken,
      expires: getSessionExpiry(session)
    }));
  }

  async getCurrentSession(request: ViewTubeRequest): Promise<SessionDto> {
    const refreshToken = request.cookies.RefreshToken;
    const session = await this.SessionModel.findOne({ refreshToken }).exec();

    return {
      id: session._id?.toString(),
      deviceName: session.deviceName,
      deviceType: session.deviceType,
      updatedAt: session.updatedAt,
      expires: getSessionExpiry(session),
      current: true
    };
  }

  async renameSession(
    request: ViewTubeRequest,
    sessionId: string,
    deviceName: string,
    deviceType: string
  ) {
    const session = await this.SessionModel.findOneAndUpdate(
      {
        _id: sessionId,
        userId: request.user.id
      },
      {
        deviceName,
        deviceType
      }
    ).exec();

    return {
      id: session._id,
      deviceName: session.deviceName,
      deviceType: session.deviceType,
      updatedAt: session.updatedAt
    };
  }

  async deleteSession(request: ViewTubeRequest, sessionId: string) {
    await this.SessionModel.findOneAndDelete({
      _id: sessionId,
      userId: request.user.id
    }).exec();
  }

  async saveProfileImage(request: ViewTubeRequest) {
    const username = request.user.username;
    if (username) {
      let fileTooLarge = false;
      const file = await request.file({
        limits: {
          fieldNameSize: 100,
          fileSize: 4000000,
          files: 1
        }
      });

      file.file.on('limit', () => {
        fileTooLarge = true;
      });
      const fileBuffer = await file.toBuffer();

      if (fileTooLarge) {
        throw new BadRequestException('The file is too large');
      }

      const webpImage = await sharp(fileBuffer)
        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .webp()
        .toBuffer()
        .catch((): null => null);

      if (webpImage) {
        const fileName = `${crypto.randomUUID()}.webp`;
        const imgPath = this.getProfileImagePath(fileName);

        await fs.promises.mkdir(path.dirname(imgPath), { recursive: true });
        await fs.promises.writeFile(imgPath, webpImage);

        await this.UserModel.findOneAndUpdate({ username }, { profileImage: fileName }).exec();

        return {
          path: `/api/user/profile/image/${username}`
        };
      }
    }
    throw new BadRequestException('Uploaded file is not valid');
  }

  private getProfileImagePath(fileName: string): string {
    return path.join(global.__basedir, 'profiles', fileName);
  }

  async getProfileImage(username: string, reply: FastifyReply) {
    if (username) {
      const user = await this.UserModel.findOne({ username }).exec();
      const webpImage = user?.profileImage
        ? await sharp(this.getProfileImagePath(user.profileImage))
            .resize(128)
            .webp()
            .toBuffer()
            .catch((): null => null)
        : null;

      if (webpImage) {
        reply.type('image/webp').send(webpImage);
      } else {
        const img = Buffer.from(profileImage, 'base64');
        reply
          .code(200)
          .headers({
            'Content-Type': 'image/png',
            'Content-Length': img.length
          })
          .send(img);
      }
    } else {
      throw new NotFoundException({
        message: 'User not found'
      });
    }
  }

  async deleteProfileImage(username: string) {
    if (username) {
      const user = await this.UserModel.findOne({ username });
      if (user && user.profileImage) {
        user.profileImage = null;
        await user.save();
      } else {
        throw new NotFoundException({
          message: 'Profile image not found'
        });
      }
    } else {
      throw new NotFoundException({
        message: 'User not found'
      });
    }
  }

  async create(user: UserDto): Promise<UserprofileDto> {
    if (!user.username || !user.password) {
      throw new HttpException('Username and password are required', 400);
    }

    if (typeof user.username !== 'string' || !USERNAME_PATTERN.test(user.username)) {
      throw new HttpException(
        'Username must start with a letter or number and can only contain letters, numbers, underscores and dashes',
        400
      );
    }

    this.assertValidPassword(user.password);

    const existingUser: null | User = await this.UserModel.findOne({
      username: { $regex: `^${user.username}$`, $options: 'i' }
    }).exec();

    if (existingUser !== null) {
      throw new HttpException(`Username ${existingUser.username} is already in use`, 400);
    } else if (user.username?.length > 16) {
      throw new HttpException('Username cannot be longer than 16 characters', 400);
    } else if (user.username?.length < 2) {
      throw new HttpException('Username must be longer than 2 characters', 400);
    } else {
      const saltRounds = 10;
      let hash: string;
      try {
        hash = await bcrypt.hash(user.password, saltRounds);
      } catch {
        throw new HttpException('Error registering user', 403);
      }

      const createdUser = await new this.UserModel({
        username: user.username,
        password: hash
      }).save();

      return {
        username: createdUser.username,
        profileImage: null,
        settings: null
      };
    }
  }

  async deleteUserAndData({ id, username }: ViewTubeRequest['user']) {
    if (username) {
      if (await this.isAdmin(username)) {
        throw new BadRequestException('The admin account cannot be deleted');
      }

      await this.notificationsService.deleteAllNotifications(username);
      await this.SessionModel.deleteMany({ userId: id }).exec();
      const subscriptions = await this.subscriptionsService.deleteAllSubscribedChannels(username);
      const history = await this.historyService.deleteCompleteHistory(username);
      const settings = await this.settingsService.deleteSettings(username);
      let userSuccess = true;
      await this.UserModel.deleteOne({ _id: id })
        .exec()
        .catch(_ => {
          userSuccess = false;
        });

      return {
        subscriptions: subscriptions.success,
        history: history.success,
        settings: settings.success,
        user: userSuccess
      };
    }
  }

  async createDataExport(username: string): Promise<Readable> {
    if (username) {
      const userData = { username, subscriptions: {}, history: {}, settings: {} };

      const userSubscriptions = await this.subscriptionsService.getSubscribedChannels(
        username,
        0,
        0,
        Common.convertSortParams<ChannelBasicInfoDto>(''),
        ''
      );

      if (userSubscriptions) {
        userData.subscriptions = userSubscriptions;
      }

      const userHistory = await this.historyService.getHistory(username, null, 0, 'ASC');

      if (userHistory) {
        userData.history = userHistory;
      }

      const userSettings = await this.settingsService.getSettings(username);

      if (userSettings) {
        userData.settings = userSettings;
      }
      const exportUserData = JSON.stringify(userData, null, 2);

      const user = await this.UserModel.findOne({ username });

      try {
        const archive = new ZipArchive({
          zlib: { level: 9 }
        });

        archive.append(exportUserData, { name: 'user.json' });

        const imgPath = user.profileImage && this.getProfileImagePath(user.profileImage);
        if (imgPath && fs.existsSync(imgPath)) {
          archive.append(fs.createReadStream(imgPath), {
            name: `profiles/${user.profileImage}`
          });
        }

        archive.on('error', error => {
          throw new InternalServerErrorException(error);
        });

        archive.finalize();

        return archive;
      } catch (error) {
        throw new InternalServerErrorException(error);
      }
    }
  }

  private assertValidPassword(password: string) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      throw new HttpException(
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`,
        400
      );
    }
  }

  async changePassword(
    request: ViewTubeRequest,
    reply: FastifyReply,
    oldPassword: string,
    newPassword: string
  ) {
    this.assertValidPassword(newPassword);

    const userData = await this.UserModel.findById(request.user.id);
    if (userData) {
      const isValid = await bcrypt.compare(oldPassword, userData.password);
      if (isValid) {
        const saltRounds = 10;
        let hash: string;
        try {
          hash = await bcrypt.hash(newPassword, saltRounds);
        } catch {
          throw new HttpException('Error changing password', 500);
        }
        userData.password = hash;
        await userData.save();
        await this.revokeSessions(request, reply);
      } else {
        throw new HttpException('Old password is not correct', 403);
      }
    } else {
      throw new HttpException('User not found', 404);
    }
  }

  // The current session gets a new token, because the old one may be the reason for the password change
  private async revokeSessions(request: ViewTubeRequest, reply: FastifyReply) {
    const userId = request.user.id;
    const refreshToken = await createRefreshToken();

    const currentSession = await this.SessionModel.findOneAndUpdate(
      { userId, refreshToken: request.cookies.RefreshToken },
      { refreshToken, expiresAt: Date.now() }
    ).exec();
    await this.SessionModel.deleteMany({ userId, refreshToken: { $ne: refreshToken } }).exec();

    if (currentSession) {
      const secure = this.configService.get('NODE_ENV') === 'production' && isHttps();
      setAuthCookies({ reply, refreshToken, secure });
    }
  }
}
