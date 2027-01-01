const REFUSED = ['Greenwich Mean Time', 'Coordinated Universal Time'];
const HALF_YEAR_MS = 182 * 86_400_000;

export const zoneName = (date: Date): string =>
  new Intl.DateTimeFormat('en-US', { timeZoneName: 'long' })
    .formatToParts(date)
    .find(part => part.type === 'timeZoneName')?.value ?? '';

/**
 * YouTube refuses the tokens of a browser whose clock calls its zone one of these, without any
 * error. London and Dublin only do in winter, so the other half of the year is checked as well.
 */
export const refusedZone = (
  now = new Date(),
  name: (date: Date) => string = zoneName
): string | undefined =>
  [now, new Date(now.getTime() + HALF_YEAR_MS)]
    .map(name)
    .find(zone => REFUSED.some(refused => zone.includes(refused)));
