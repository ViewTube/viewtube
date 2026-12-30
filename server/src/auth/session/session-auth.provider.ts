import {
  AuthenticationRegistry,
  SessionCookieProvider,
  SessionRecord
} from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { User } from 'server/user/schemas/user.schema';

@Injectable()
export class SessionAuth extends SessionCookieProvider<ViewTubeRequest['user']> {
  constructor(
    @InjectModel(User.name)
    private readonly UserModel: Model<User>,
    registry: AuthenticationRegistry
  ) {
    super();
    registry.registerProvider(this);
  }

  /** `null` if the user no longer exists, which ends the session. */
  async validate({ userId }: SessionRecord): Promise<ViewTubeRequest['user'] | null> {
    const user = await this.UserModel.findById(userId).select('username').lean().exec();

    return user && { id: user._id.toString(), username: user.username };
  }
}
