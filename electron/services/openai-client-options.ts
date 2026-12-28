/**
 * How the OpenAI SDK client is configured. The same rule as
 * `anthropic-client-options.ts`, for the same reason, split out so it can be
 * tested without the SDK.
 */

/** The only host an installed build ever sends an OpenAI key to. */
export const OPENAI_API_URL = 'https://api.openai.com/v1';

/**
 * Every connection setting is spelled out, because the SDK fills whatever is
 * left undefined from the environment (`OPENAI_BASE_URL`, `OPENAI_ORG_ID`,
 * `OPENAI_PROJECT_ID`, `OPENAI_LOG`): a variable set on the attorney's computer
 * must not be able to send the key, or the document, to another host, bill
 * another organization, or print requests to a log.
 */
export function openAiClientOptions(
  apiKey: string,
  devBaseUrl: string | undefined
): {
  apiKey: string;
  baseURL: string;
  organization: null;
  project: null;
  logLevel: 'warn';
} {
  return {
    apiKey,
    baseURL: devBaseUrl ?? OPENAI_API_URL,
    organization: null,
    project: null,
    logLevel: 'warn',
  };
}
