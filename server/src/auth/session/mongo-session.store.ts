import { AuthenticationStorage, SessionRecord, SessionStore } from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Session } from '../schemas/session.schema';

const toRecord = ({ _id, ...session }: Session): SessionRecord => ({ id: _id, ...session });

@Injectable()
export class MongoSessionStore implements SessionStore {
  constructor(
    @InjectModel(Session.name)
    private readonly SessionModel: Model<Session>,
    storage: AuthenticationStorage
  ) {
    storage.registerSource({ sessions: this });
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const session = await this.SessionModel.findById(id).lean<Session>().exec();

    return session ? toRecord(session) : undefined;
  }

  async createSession({ id, ...session }: SessionRecord): Promise<void> {
    await this.SessionModel.create({ _id: id, ...session });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    await this.SessionModel.updateOne(
      { _id: id, lastActiveAt: { $lt: lastActiveAt } },
      { lastActiveAt }
    ).exec();
  }

  async deleteSession(id: string): Promise<boolean> {
    const { deletedCount } = await this.SessionModel.deleteOne({ _id: id }).exec();

    return deletedCount > 0;
  }

  async listUserSessions(userId: string): Promise<Array<SessionRecord>> {
    const sessions = await this.SessionModel.find({ userId }).lean<Array<Session>>().exec();

    return sessions.map(toRecord);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.SessionModel.deleteMany({ userId }).exec();
  }

  /** `undefined` if the user has no such session. */
  async updateMetadata(
    id: string,
    userId: string,
    metadata: Record<string, unknown>
  ): Promise<SessionRecord | undefined> {
    const session = await this.SessionModel.findOneAndUpdate(
      { _id: id, userId },
      { metadata },
      { returnDocument: 'after' }
    )
      .lean<Session>()
      .exec();

    return session ? toRecord(session) : undefined;
  }
}
