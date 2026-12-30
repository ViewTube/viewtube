import { getSecondsFromTimestamp } from '@viewtube/shared';

export type TextPart = { text: string; url?: string; seconds?: number };

// eslint-disable-next-line no-useless-escape
const urlRegex = /\b(https?|ftp|file):\/\/[-A-Z0-9+&@#\/%?=~_|!:,.;]*[-A-Z0-9+&@#\/%=~_|]/gi;
const timestampRegex = /(?:\d:)?(?:\d{1,3}:)?(?:[0-5]?\d):(?:[0-5]\d)/gi;
const youTubeHosts = ['youtu.be', 'www.youtu.be', 'youtube.com', 'www.youtube.com'];

const splitByRegex = (
  text: string,
  regex: RegExp,
  toMatchPart: (match: string) => TextPart
): TextPart[] => {
  const parts: TextPart[] = [];
  let position = 0;

  for (const { 0: match, index } of text.matchAll(regex)) {
    if (index > position) parts.push({ text: text.slice(position, index) });
    parts.push(toMatchPart(match));
    position = index + match.length;
  }

  if (position < text.length) parts.push({ text: text.slice(position) });
  return parts;
};

const rewriteYouTubeUrl = (url: string): string => {
  if (!URL.canParse(url)) return url;

  const { hostname, pathname, search } = new URL(url);
  if (!youTubeHosts.includes(hostname)) return url;

  return `${pathname.replace(/^\/+/, '/')}${search}`;
};

/** Splits plain text into text, links and, if requested, video timestamps. */
export const getTextParts = (
  text: string,
  options: { timestamps?: boolean; rewriteYouTubeURLs?: boolean } = {}
): TextPart[] => {
  if (!text) return [];

  const parts = splitByRegex(text, urlRegex, match => ({
    text: match,
    url: options.rewriteYouTubeURLs ? rewriteYouTubeUrl(match) : match
  }));

  if (!options.timestamps) return parts;

  return parts.flatMap(part =>
    part.url
      ? part
      : splitByRegex(part.text, timestampRegex, match => ({
          text: match,
          seconds: getSecondsFromTimestamp(match)
        }))
  );
};
