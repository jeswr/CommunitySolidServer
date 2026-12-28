import { joinUrl } from '../../util/PathUtil';

/**
 * Returns the URLs of server-wide LWS services, which are not part of a storage.
 *
 * @param baseUrl - The base URL of the server.
 * @param paths - The paths of the services, relative to the base URL.
 */
export function getServiceUrls(baseUrl?: string, paths: string[] = []): string[] {
  return baseUrl ? paths.map((path): string => joinUrl(baseUrl, path)) : [];
}

/**
 * Returns the URL of the service that the given URL is part of, if there is one.
 * This is also the realm of that service: the audience of the access tokens for it.
 */
export function findServiceUrl(url: string, services: string[]): string | undefined {
  return services.find((service): boolean => url.startsWith(service));
}
