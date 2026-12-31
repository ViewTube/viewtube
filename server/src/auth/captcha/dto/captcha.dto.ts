export class CaptchaParametersDto {
  algorithm: string;
  nonce: string;
  salt: string;
  cost: number;
  memoryCost: number;
  keyLength: number;
  keyPrefix: string;
  expiresAt: number;
}

export class CaptchaDto {
  parameters: CaptchaParametersDto;
  signature: string;
}
