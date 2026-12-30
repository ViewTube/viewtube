import type { MfaState } from '@nestjs/authentication';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
import { SESSION_IDLE_TTL } from '../constants/session';

/** `SessionRecord` of `@nestjs/authentication`, with `id` as `_id`. */
@Schema({ versionKey: false })
export class Session {
  /** SHA-256 of the session token. The token itself is never stored. */
  @Prop({ required: true, type: String })
  _id: string;

  @Prop({ required: true, index: true })
  userId: string;

  @Prop({ required: true, type: Date })
  createdAt: Date;

  /** Absolute expiry: activity never extends a session past this. */
  @Prop({ required: true, type: Date, expires: 0 })
  expiresAt: Date;

  @Prop({ required: true, type: Date, expires: SESSION_IDLE_TTL / 1000 })
  lastActiveAt: Date;

  @Prop({ type: String })
  mfa?: MfaState;

  @Prop({ type: MongooseSchema.Types.Mixed })
  metadata?: Record<string, unknown>;
}

export const SessionSchema = SchemaFactory.createForClass(Session);
