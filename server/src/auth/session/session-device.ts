import { BadRequestException } from '@nestjs/common';

/** What a session stores as `metadata`. */
export type SessionDevice = { deviceName: string; deviceType: string };

export const toSessionDevice = (deviceName: unknown, deviceType: unknown): SessionDevice => {
  if (
    typeof deviceName !== 'string' ||
    typeof deviceType !== 'string' ||
    !deviceName ||
    !deviceType
  ) {
    throw new BadRequestException('Device name and type are required');
  }

  return { deviceName, deviceType };
};
