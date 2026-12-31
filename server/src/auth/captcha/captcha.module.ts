import { Module, ModuleMetadata } from '@nestjs/common';
import { CaptchaController } from './captcha.controller';
import { CaptchaService } from './captcha.service';

const moduleMetadata: ModuleMetadata = {
  providers: [CaptchaService],
  controllers: [CaptchaController],
  exports: [CaptchaService]
};
@Module(moduleMetadata)
export class CaptchaModule {}
