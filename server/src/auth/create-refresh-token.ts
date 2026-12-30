import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';

export const createRefreshToken = async (): Promise<string> => {
  const rawToken = randomBytes(64).toString('hex');
  const hashedRefreshToken = await bcrypt.hash(rawToken, 3);
  return Buffer.from(hashedRefreshToken).toString('base64');
};
