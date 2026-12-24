import { ExternalError } from '#errors';

/**
 * asserts that an address received from a server is safe to use
 *
 * a server could otherwise have secrets sent in the clear, or have the user
 * open something that is no web page at all.
 * @param url address received from a server, if it sent any
 * @param purpose what the address is for, named when it is refused
 * @throws {ExternalError} when the address is not an HTTPS one
 */
export function assertSecureUrl(
  url: string | undefined,
  purpose: string,
): void {
  if (!url || !URL.canParse(url) || new URL(url).protocol !== 'https:') {
    throw new ExternalError(
      `HTTPS required for ${purpose}: ${url ?? 'none given'}`,
    );
  }
}
