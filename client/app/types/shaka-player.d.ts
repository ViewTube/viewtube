/**
 * Shaka's typings are an ambient namespace, so the compiled bundle has no module type.
 *
 * Pinned to Shaka 4: Shaka 5 checks a request's scheme before request filters run and
 * rejects the `sabr://` URLs in SABR manifests.
 */
declare module 'shaka-player/dist/shaka-player.compiled' {
  const shakaPlayer: typeof shaka;
  export default shakaPlayer;
}
