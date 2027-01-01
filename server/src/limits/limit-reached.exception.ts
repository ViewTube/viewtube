import { HttpException, HttpStatus } from '@nestjs/common';

export class LimitReachedException extends HttpException {
  constructor(
    message: string,
    public readonly retryAfterSeconds: number
  ) {
    super(message, HttpStatus.TOO_MANY_REQUESTS);
  }
}
