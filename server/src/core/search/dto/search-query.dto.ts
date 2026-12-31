import { IsOptional, IsString } from 'class-validator';
import { SearchFiltersDto } from './search-filters.dto';

export class SearchQueryDto {
  @IsString()
  q: string;

  @IsOptional()
  @IsString()
  filters?: SearchFiltersDto;

  @IsOptional()
  @IsString()
  continuationString?: string;
}
