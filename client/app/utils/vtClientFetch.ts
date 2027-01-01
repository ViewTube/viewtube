import { ofetch } from 'ofetch';

/**
 * ofetch's defaults without 429 (limit reached) and 502 (refused by YouTube), because an immediate
 * retry gets the same answer again.
 */
export const vtClientFetch = ofetch.create({
  retryStatusCodes: [408, 409, 425, 500, 503, 504]
});
