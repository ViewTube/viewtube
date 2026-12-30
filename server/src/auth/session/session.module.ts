import { AuthenticationModule } from '@nestjs/authentication';
import { Module, ModuleMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from 'server/user/schemas/user.schema';
import { Session, SessionSchema } from '../schemas/session.schema';
import { MongoSessionStore } from './mongo-session.store';
import { SessionAuth } from './session-auth.provider';
import { getAuthenticationOptions } from './session-options';

const moduleMetadata: ModuleMetadata = {
  imports: [
    AuthenticationModule.forRootAsync({
      // Its guard has no equivalent of login being required everywhere, see SessionGuard
      globalGuard: false,
      inject: [ConfigService],
      useFactory: getAuthenticationOptions
    }),
    MongooseModule.forFeature([
      {
        name: User.name,
        schema: UserSchema,
        collection: 'users'
      },
      {
        name: Session.name,
        schema: SessionSchema,
        collection: 'user-sessions'
      }
    ])
  ],
  providers: [MongoSessionStore, SessionAuth],
  exports: [MongoSessionStore, SessionAuth]
};
@Module(moduleMetadata)
export class SessionModule {}
