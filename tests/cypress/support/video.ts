/**
 * YouTube bot-checks the addresses of CI runners, so without the egress it serves them no video.
 * The CI job sets `E2E_NO_VIDEO` then, and the tests that need a video are skipped.
 */
const noVideo = Boolean(Cypress.expose('noVideo'));

export const itWithVideo = noVideo ? it.skip : it;
export const describeWithVideo = noVideo ? describe.skip : describe;
