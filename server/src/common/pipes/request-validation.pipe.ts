import { ArgumentMetadata, Injectable, Logger, ValidationPipe } from '@nestjs/common';

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

const removedFields = (before: unknown, after: unknown, path = ''): Array<string> => {
  if (!isObject(before) || !isObject(after)) return [];

  return Object.entries(before).flatMap(([key, value]) =>
    Object.hasOwn(after, key)
      ? removedFields(value, after[key], `${path}${key}.`)
      : [`${path}${key}`]
  );
};

/** Validates every request DTO, and removes the fields it has no decorator for. */
@Injectable()
export class RequestValidationPipe extends ValidationPipe {
  private readonly logger = new Logger(RequestValidationPipe.name);

  constructor() {
    super({ whitelist: true });
  }

  async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const validated = await super.transform(value, metadata);

    if (process.env.NODE_ENV !== 'production') {
      const fields = removedFields(value, validated);
      if (fields.length) {
        this.logger.warn(
          `Removed fields without a decorator in ${metadata.metatype.name}: ${fields.join(', ')}`
        );
      }
    }

    return validated;
  }
}
