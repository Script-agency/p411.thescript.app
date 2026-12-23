import { HttpException, HttpStatus } from '@nestjs/common';

export class RateLimitExceededException extends HttpException {
  constructor(
    readonly retryAfterSeconds: number,
    code = 'RATE_LIMITED',
    detail = 'Too many requests. Try again later.',
  ) {
    super({ code, detail }, HttpStatus.TOO_MANY_REQUESTS);
  }
}
