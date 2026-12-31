import { scrypt } from '@noble/hashes/scrypt.js';
import { handler } from 'altcha-lib/workers/shared';

handler({
  deriveKey: async ({ cost, memoryCost, keyLength }, salt, password) => ({
    derivedKey: scrypt(password, salt, { N: cost, r: memoryCost, p: 1, dkLen: keyLength })
  })
});
