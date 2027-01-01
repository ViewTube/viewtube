import { HttpException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ServerSettings } from 'server/admin/schemas/server-settings';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { LimitsService } from 'server/limits/limits.service';
import { visitorOf } from 'server/limits/visitor';
import { UserService } from '../../user/user.service';
import { CaptchaService } from '../captcha/captcha.service';
import { RegistrationRequestDto } from './dto/registration-request.dto';

@Injectable()
export class RegisterService {
  constructor(
    private captchaService: CaptchaService,
    private userService: UserService,
    private limitsService: LimitsService,
    @InjectModel(ServerSettings.name)
    private readonly ServerSettingsModel: Model<ServerSettings>
  ) {}

  async registerUser(request: ViewTubeRequest, userRegistration: RegistrationRequestDto) {
    if (!(await this.userService.hasAdmin())) {
      throw new HttpException('This server has not been set up yet', 403);
    }
    const serverSettings = await this.ServerSettingsModel.findOne({ version: 1 }).exec();
    if (serverSettings?.registrationEnabled === false) {
      throw new HttpException('Admin has disabled registration for this server', 403);
    }
    if (userRegistration.website) {
      throw new HttpException('Registration failed, please try again', 403);
    }
    if (!(await this.captchaService.redeemCaptcha(userRegistration.captcha))) {
      throw new HttpException('The captcha is invalid or has expired, please try again', 403);
    }
    await this.limitsService.take('registrations', visitorOf(request));
    return this.userService.create({
      username: userRegistration.username,
      password: userRegistration.password
    });
  }
}
