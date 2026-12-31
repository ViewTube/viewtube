import { IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from 'server/common/dto/pagination-query.dto';

export class SubscribedChannelsQueryDto extends PaginationQueryDto {
  /** @example 'author:1,authorVerified:-1' */
  @IsOptional()
  @IsString()
  sort?: string = '';

  /** @example 'linu' */
  @IsOptional()
  @IsString()
  filter?: string = '';
}
