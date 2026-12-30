/**
 * Our own address for a redirect after signing in. Behind a host the request only knows the
 * address inside the machine (https://0.0.0.0:3000), and on a laptop it may say localhost while
 * the visitor and his cookies are on 127.0.0.1.
 */
export function ownAddress(path: string, requestOrigin: string) {
  return new URL(path, process.env.APP_ORIGIN || requestOrigin);
}
