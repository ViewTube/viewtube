import { CacheModule } from '@nestjs/cache-manager';
import { Logger, Module, ModuleMetadata } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { SessionModule } from 'server/auth/session/session.module';
import { CacheConfigService } from 'server/cache-config.service';
import { HistoryModule } from './history/history.module';
import { NotificationsModule } from './notifications/notifications.module';
import { User, UserSchema } from './schemas/user.schema';
import { SettingsModule } from './settings/settings.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { UserController } from './user.controller';
import { UserService } from './user.service';

const moduleMetadata: ModuleMetadata = {
  imports: [
    MongooseModule.forFeature([
      {
        name: User.name,
        schema: UserSchema,
        collection: 'users'
      }
    ]),
    CacheModule.registerAsync({
      useClass: CacheConfigService
    }),
    SessionModule,
    SubscriptionsModule,
    NotificationsModule,
    SettingsModule,
    HistoryModule
  ],
  providers: [UserService, Logger],
  controllers: [UserController],
  exports: [UserService]
};
@Module(moduleMetadata)
export class UserModule {}
