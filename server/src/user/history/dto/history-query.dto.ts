import { IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from 'server/common/dto/pagination-query.dto';

export class HistoryQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  sort?: 'ASC' | 'DESC' = 'ASC';

  @IsOptional()
  @IsString()
  filter?: string = '';
}
