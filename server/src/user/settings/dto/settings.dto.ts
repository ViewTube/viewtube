import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsString } from 'class-validator';

export type segmentOption = 'none' | 'ask' | 'skip';

export class SettingsDto {
  @IsBoolean()
  chapters: boolean;

  @IsString()
  theme: string;

  @IsBoolean()
  sponsorblockEnabled: boolean;

  @IsIn(['none', 'ask', 'skip'])
  sponsorblockSegmentSponsor: segmentOption;

  @IsIn(['none', 'ask', 'skip'])
  sponsorblockSegmentIntro: segmentOption;

  @IsIn(['none', 'ask', 'skip'])
  sponsorblockSegmentOutro: segmentOption;

  @IsIn(['none', 'ask', 'skip'])
  sponsorblockSegmentInteraction: segmentOption;

  @IsIn(['none', 'ask', 'skip'])
  sponsorblockSegmentSelfpromo: segmentOption;

  @IsIn(['none', 'ask', 'skip'])
  sponsorblockSegmentMusicOfftopic: segmentOption;

  @IsIn(['none', 'ask', 'skip'])
  sponsorblockSegmentPreview: segmentOption;

  @IsIn(['none', 'ask', 'skip'])
  sponsorblockSegmentFiller: segmentOption;

  @IsBoolean()
  autoplay: boolean;

  @IsBoolean()
  saveVideoHistory: boolean;

  @IsBoolean()
  showHomeSubscriptions: boolean;

  @IsBoolean()
  showHomePopularVideos: boolean;

  @IsBoolean()
  showRecommendedVideos: boolean;

  @IsBoolean()
  alwaysLoopVideo: boolean;

  @IsBoolean()
  hideComments: boolean;

  @IsBoolean()
  videoSpeedAsList: boolean;

  @IsBoolean()
  autoplayNextVideo: boolean;

  @IsBoolean()
  audioModeDefault: boolean;

  // The speed list of the client sends text
  @Type(() => Number)
  @IsNumber()
  defaultVideoSpeed: number;

  @IsString()
  maxVideoQuality: string;

  @IsString()
  defaultAudioQuality: string;

  @IsBoolean()
  autoAdjustAudioQuality: boolean;

  @IsBoolean()
  autoAdjustVideoQuality: boolean;

  @IsBoolean()
  rewriteYouTubeURLs: boolean;

  @IsBoolean()
  hideShortsFromSearch: boolean;
}
