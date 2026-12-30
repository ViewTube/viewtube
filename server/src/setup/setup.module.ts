import { Module, ModuleMetadata } from '@nestjs/common';
import { AdminModule } from 'server/admin/admin.module';
import { AuthModule } from 'server/auth/auth.module';
import { UserModule } from 'server/user/user.module';
import { SetupController } from './setup.controller';
import { SetupService } from './setup.service';

const moduleMetadata: ModuleMetadata = {
  imports: [AdminModule, AuthModule, UserModule],
  controllers: [SetupController],
  providers: [SetupService]
};
@Module(moduleMetadata)
export class SetupModule {}
