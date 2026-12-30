import { SignInService } from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import bcrypt from 'bcryptjs';
import { Model } from 'mongoose';
import { User } from 'server/user/schemas/user.schema';
import { toSessionDevice } from './session/session-device';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name)
    private readonly UserModel: Model<User>,
    private signInService: SignInService
  ) {}

  async validateUser(username: string, pw: string) {
    const user = await this.UserModel.findOne({ username }).exec();

    if (!user) return null;

    try {
      const comparison = await bcrypt.compare(pw, user.password);
      if (comparison === true) {
        return { id: user._id.toString(), username: user.username };
      }
    } catch (_) {
      return null;
    }
  }

  async login(userId: string, deviceName: string, deviceType: string): Promise<void> {
    await this.signInService.signIn(userId, {
      method: 'password',
      metadata: toSessionDevice(deviceName, deviceType)
    });
  }

  async logout(): Promise<void> {
    await this.signInService.signOut();
  }
}
