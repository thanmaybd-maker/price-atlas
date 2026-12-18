// Optional affiliate attribution helper (strictly no-op unless explicit env IDs exist).
import type { Store } from '../../domain/index';

/**
 * Append configured affiliate query parameters when env credentials are provided.
 * Leaves destination URLs completely untouched when no affiliate ID is configured.
 */
export function applyAffiliateTag(
  store: Store | undefined,
  rawUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (!store || !rawUrl) return rawUrl;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }

  if (store === 'Amazon' && env.AMAZON_AFFILIATE_TAG) {
    if (!parsed.searchParams.has('tag')) parsed.searchParams.set('tag', env.AMAZON_AFFILIATE_TAG);
    return parsed.href;
  }
  if (store === 'Flipkart' && env.FLIPKART_AFFILIATE_ID) {
    if (!parsed.searchParams.has('affid'))
      parsed.searchParams.set('affid', env.FLIPKART_AFFILIATE_ID);
    return parsed.href;
  }
  if (
    (store === 'Croma' || store === 'Vijay Sales') &&
    env.CUELINKS_PUB_ID &&
    !parsed.searchParams.has('pub_id')
  ) {
    parsed.searchParams.set('pub_id', env.CUELINKS_PUB_ID);
    return parsed.href;
  }
  if (
    (store === 'Reliance Digital' || store === 'Tata CLiQ') &&
    env.EARNKARO_ID &&
    !parsed.searchParams.has('ekid')
  ) {
    parsed.searchParams.set('ekid', env.EARNKARO_ID);
    return parsed.href;
  }
  return rawUrl;
}
