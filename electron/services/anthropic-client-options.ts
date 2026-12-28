/**
 * How the Anthropic SDK client is configured. Split from `anthropic.ts` so the
 * rule can be tested without the SDK.
 */

/** The only host an installed build ever sends the attorney's API key to. */
export const ANTHROPIC_API_URL = 'https://api.anthropic.com';

/**
 * Every connection setting is spelled out, because the SDK fills whatever is
 * left undefined from the environment (`ANTHROPIC_BASE_URL`,
 * `ANTHROPIC_AUTH_TOKEN`): a variable set on the attorney's computer must not
 * be able to send the key, or the document, to another host. `ANTHROPIC_LOG`
 * is the same door for the SDK's own logging: at `debug` it prints every
 * request, so the level is fixed here.
 */
export function anthropicClientOptions(
  apiKey: string,
  devBaseUrl: string | undefined
): { apiKey: string; baseURL: string; authToken: null; logLevel: 'warn' } {
  return { apiKey, baseURL: devBaseUrl ?? ANTHROPIC_API_URL, authToken: null, logLevel: 'warn' };
}
