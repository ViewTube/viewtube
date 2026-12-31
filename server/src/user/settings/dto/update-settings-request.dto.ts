import { PartialType } from '@nestjs/swagger';
import { SettingsDto } from './settings.dto';

export class UpdateSettingsRequestDto extends PartialType(SettingsDto) {}
