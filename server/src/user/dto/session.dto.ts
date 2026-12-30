export class SessionDto {
  id: string;
  deviceName: string;
  deviceType: string;
  lastActiveAt: Date;
  expires: Date;
  current: boolean;
}
