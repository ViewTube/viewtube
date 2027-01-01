import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LimitGuard } from './limit.guard';
import { LimitsService } from './limits.service';
import { StreamLimiter } from './stream-limiter';

@Global()
@Module({
  providers: [LimitsService, StreamLimiter, { provide: APP_GUARD, useClass: LimitGuard }],
  exports: [LimitsService, StreamLimiter]
})
export class LimitsModule {}
