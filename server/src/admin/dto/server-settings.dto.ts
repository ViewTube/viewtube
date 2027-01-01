import { LIMIT_LEVELS } from '@viewtube/shared';
import { IsBoolean, IsIn } from 'class-validator';

export class ServerSettingsDto {
  @IsBoolean()
  registrationEnabled: boolean;

  @IsBoolean()
  requireLoginEverywhere: boolean;

  /** Multiplies `VISITOR_LIMITS`. 0 turns them off. */
  @IsIn(LIMIT_LEVELS)
  visitorLimit: number;
}
