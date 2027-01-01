import { BadRequestException, Injectable } from '@nestjs/common';
import { innertubeClient } from 'server/common/innertube/innertube';
import {
  SearchFilter,
  SearchFilter_Filters_Duration,
  SearchFilter_Filters_SearchType,
  SearchFilter_Filters_UploadDate,
  SearchFilter_SortBy
} from 'server/common/proto/params';
import { u8ToBase64 } from 'server/common/u8ToBase64';
import { LimitsService } from 'server/limits/limits.service';
import { toVTSearchResultDto } from 'server/mapper/converter/search/vt-search-result.converter';
import { VTSearchDto } from 'server/mapper/dto/search/vt-search.dto';
import { Parser, YTNodes } from 'youtubei.js';
import { SearchFiltersDto } from './dto/search-filters.dto';
import { SearchQueryDto } from './dto/search-query.dto';

// YouTube refuses all searches from an address for a while after too many at once
const SEARCH_PACE = { interval: 2000, burst: 3, longestWait: 20_000 };

@Injectable()
export class SearchService {
  constructor(private limitsService: LimitsService) {}

  async getSearch(searchQuery: SearchQueryDto): Promise<VTSearchDto> {
    if (!searchQuery) {
      throw new BadRequestException(`Search query is required`);
    }

    if (searchQuery.filters) {
      try {
        searchQuery.filters = JSON.parse(searchQuery.filters.toString());
      } catch {
        throw new BadRequestException('Invalid filters parameter');
      }
    }

    if (searchQuery.filters?.features) {
      searchQuery.filters.features = searchQuery.filters.features
        .toString()
        .split(',') as SearchFiltersDto['features'];
    }

    const innertube = await innertubeClient();

    let searchFilters;
    if (searchQuery.filters) {
      const filters = searchQuery.filters;
      const search_filter: SearchFilter = {};

      search_filter.filters = {};

      if (filters.sort_by) {
        search_filter.sortBy =
          SearchFilter_SortBy[filters.sort_by.toUpperCase() as keyof typeof SearchFilter_SortBy];
      }

      if (filters.upload_date) {
        search_filter.filters.uploadDate =
          SearchFilter_Filters_UploadDate[
            filters.upload_date.toUpperCase() as keyof typeof SearchFilter_Filters_UploadDate
          ];
      }

      if (filters.type) {
        search_filter.filters.type =
          SearchFilter_Filters_SearchType[
            filters.type.toUpperCase() as keyof typeof SearchFilter_Filters_SearchType
          ];
      }

      if (filters.duration) {
        search_filter.filters.duration =
          SearchFilter_Filters_Duration[
            filters.duration.toUpperCase() as keyof typeof SearchFilter_Filters_Duration
          ];
      }

      if (filters.features) {
        for (const feature of filters.features) {
          switch (feature) {
            case '360':
              search_filter.filters.features360 = true;
              break;
            case '3d':
              search_filter.filters.features3d = true;
              break;
            case '4k':
              search_filter.filters.features4k = true;
              break;
            case 'creative_commons':
              search_filter.filters.featuresCreativeCommons = true;
              break;
            case 'hd':
              search_filter.filters.featuresHd = true;
              break;
            case 'hdr':
              search_filter.filters.featuresHdr = true;
              break;
            case 'live':
              search_filter.filters.featuresLive = true;
              break;
            case 'location':
              search_filter.filters.featuresLocation = true;
              break;
            case 'purchased':
              search_filter.filters.featuresPurchased = true;
              break;
            case 'subtitles':
              search_filter.filters.featuresSubtitles = true;
              break;
            case 'vr180':
              search_filter.filters.featuresVr180 = true;
              break;
            default:
              break;
          }
        }
      }

      searchFilters = encodeURIComponent(u8ToBase64(SearchFilter.encode(search_filter).finish()));
    }

    const searchEndpoint = new YTNodes.NavigationEndpoint({
      searchEndpoint: {
        query: searchQuery.q,
        params: searchFilters
      }
    });

    await this.limitsService.waitForTurn('search', SEARCH_PACE);

    const rawResults = await searchEndpoint.call(innertube.session.actions, {
      continuation: searchQuery.continuationString
    });

    const parsedResults = Parser.parseResponse(rawResults.data);

    const contents =
      parsedResults.contents_memo?.getType(YTNodes.SectionList).first().contents ||
      parsedResults.on_response_received_commands?.first().as(YTNodes.AppendContinuationItemsAction)
        .contents;

    const results = contents
      .find(
        content =>
          content.is(YTNodes.ItemSection) && content.contents && content.contents.length > 0
      )
      ?.as(YTNodes.ItemSection).contents;

    const continuationItems = [
      parsedResults.contents_memo?.getType(YTNodes.ContinuationItem),
      parsedResults.continuation_contents_memo?.getType(YTNodes.ContinuationItem),
      parsedResults.on_response_received_commands_memo?.getType(YTNodes.ContinuationItem),
      parsedResults.on_response_received_endpoints_memo?.getType(YTNodes.ContinuationItem),
      parsedResults.on_response_received_actions_memo?.getType(YTNodes.ContinuationItem),
      parsedResults.sidebar_memo?.getType(YTNodes.ContinuationItem),
      parsedResults.header_memo?.getType(YTNodes.ContinuationItem)
    ]
      .flat()
      .filter(Boolean);

    const continuationToken = continuationItems?.find(
      el =>
        el.type === 'ContinuationItem' &&
        el.endpoint?.payload?.request === 'CONTINUATION_REQUEST_TYPE_SEARCH'
    )?.endpoint?.payload?.token;

    const searchResults = {
      results,
      estimated_results: parsedResults.estimated_results,
      refinements: parsedResults.refinements,
      continuation: continuationToken
    };

    return toVTSearchResultDto(searchResults);
  }
}
