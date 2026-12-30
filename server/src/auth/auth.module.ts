import { Module, ModuleMetadata } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from 'server/user/schemas/user.schema';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionGuard } from './guards/session.guard';
import { RegisterModule } from './register/register.module';
import { SessionModule } from './session/session.module';

const moduleMetadata: ModuleMetadata = {
  providers: [
    AuthService,
    {
      provide: APP_GUARD,
      useClass: SessionGuard
    }
  ],
  imports: [
    ConfigModule,
    RegisterModule,
    SessionModule,
    MongooseModule.forFeature([
      {
        name: User.name,
        schema: UserSchema,
        collection: 'users'
      }
    ])
  ],
  controllers: [AuthController],
  exports: [AuthService]
};
@Module(moduleMetadata)
export class AuthModule {}
