import { LIMITS_HELP_URL } from '@viewtube/shared';

export const limitReachedPage = (message: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <meta name="color-scheme" content="light dark" />
    <title>Too many pages - ViewTube</title>
  </head>
  <body>
    <h1>Too many pages</h1>
    <p>${message} <a href="${LIMITS_HELP_URL}">Learn more</a></p>
  </body>
</html>`;
