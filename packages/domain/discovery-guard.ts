import { normalizeQuery, bundleMismatch } from './search';
import { variantSignature, compareVariants } from './variant-guard';
import { parseQueryIntent } from './query-intent';
import { compareDimensions, extractProductDimensions, stripDimensionTokens } from './dimensions';

// Discovery is a lead, not an offer; explicit identity conflicts still disqualify it.
export function discoveryConflict(title: string, query: string) {
  const intent = parseQueryIntent(query);
  const { residual, dimension } = stripDimensionTokens(query);
  const targetQuery = dimension
    ? residual || intent.text || intent.category || query
    : intent.text || intent.category || query;
  const name = normalizeQuery(title);
  const requested = normalizeQuery(targetQuery);
  const tokens = new Set(name.split(' '));
  if (bundleMismatch(title, query)) return true;
  if (dimension) {
    const candDim = extractProductDimensions({ name: title });
    if (candDim && !compareDimensions(dimension, candDim).exact) return true;
  }
  const dimTokenSet = new Set(dimension?.rawTokens || []);
  if (
    requested
      .split(' ')
      .some((token) => /\d/.test(token) && !dimTokenSet.has(token) && !tokens.has(token))
  )
    return true;
  const accessory =
    /\b(?:case|cover|sleeve|protector|replacement|earpads|adapter|charger|cable|stand|rack cabinet|dvr cabinet|nvr cabinet|cctv rack|wall mount rack|enclosure|table cover|table cloth|table mat)\b/i;
  if (accessory.test(name) && !accessory.test(normalizeQuery(query))) return true;
  if (/\bkobo\b/.test(requested)) {
    const models = ['libra', 'clara', 'sage', 'forma', 'elipsa', 'nia', 'aura', 'glo'];
    const selected = models.filter((model) => requested.split(' ').includes(model));
    if (selected.length && models.some((model) => tokens.has(model) && !selected.includes(model)))
      return true;
  }
  return (
    compareVariants(variantSignature(title), variantSignature(targetQuery)).decision === 'rejected'
  );
}
