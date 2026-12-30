import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';
import { SESSION_EXPIRATION, SESSION_MAX_AGE } from '../constants/session';

export type SessionDocument = Session & Document & { updatedAt: Date };

@Schema({ timestamps: true })
export class Session extends Document {
  @Prop({ index: { unique: true }, required: true })
  refreshToken: string;

  @Prop({ required: true, type: MongooseSchema.Types.ObjectId })
  userId: Types.ObjectId;

  @Prop({ required: true, type: Date, expires: SESSION_EXPIRATION })
  expiresAt: Date;

  @Prop({ type: Date, immutable: true, expires: SESSION_MAX_AGE })
  createdAt: Date;

  @Prop({ required: true })
  deviceName: string;

  @Prop({ required: true })
  deviceType: string;
}

export const SessionSchema = SchemaFactory.createForClass(Session);
