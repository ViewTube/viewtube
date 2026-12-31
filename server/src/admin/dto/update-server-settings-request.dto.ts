import { PartialType } from '@nestjs/swagger';
import { ServerSettingsDto } from './server-settings.dto';

export class UpdateServerSettingsRequestDto extends PartialType(ServerSettingsDto, {
  skipNullProperties: false
}) {}
