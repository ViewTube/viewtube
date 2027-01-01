import { IsBoolean, IsIn, IsNumber, Matches, Max, Min } from 'class-validator';

export const PLAYBACK_REPORT_KINDS = ['wall', 'error'] as const;

/** How a playback ended when it did not end well. Only logged: anyone can send one. */
export class PlaybackReportRequestDto {
  @Matches(/^[\w-]{12}$/)
  trace: string;

  @Matches(/^[\w-]{11}$/)
  videoId: string;

  /** `wall` when YouTube stopped serving the stream, `error` for any other fatal error. */
  @IsIn(PLAYBACK_REPORT_KINDS)
  kind: (typeof PLAYBACK_REPORT_KINDS)[number];

  /** Seconds into the video. */
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  position: number;

  @IsBoolean()
  hadToken: boolean;
}
