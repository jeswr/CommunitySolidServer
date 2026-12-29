import { getLoggerFor } from 'global-logger-factory';
import { findServiceUrl, getServiceUrls } from '../../../identity/lws/LwsServiceUtil';
import { getProtectedResourceMetadataUrl } from '../../../server/description/LwsProtectedResourceMetadataHttpHandler';
import type { StorageLocationStrategy } from '../../../server/description/StorageLocationStrategy';
import type { HttpResponse } from '../../../server/HttpResponse';
import { addHeader } from '../../../util/HeaderUtil';
import { HTTP, SOLID_ERROR } from '../../../util/Vocabularies';
import type { RepresentationMetadata } from '../../representation/RepresentationMetadata';
import { MetadataWriter } from './MetadataWriter';

/**
 * Adds a `WWW-Authenticate` header to 401 responses that conforms to LWS, §Authorization Server Discovery.
 *
 * "A storage server generating a 401 (Unauthorized) response MUST send a WWW-Authenticate header field
 * containing at least one conforming challenge. A conforming challenge MUST include the `resource_metadata`
 * parameter defined in Section 5.1 of [RFC9728], whose value is the URL of the protected resource metadata document
 * for the requested resource."
 * The other required parameter is `realm`, "whose value MUST be an absolute URI that identifies the protection space
 * to which the requested resource belongs". This is the storage that contains the target resource,
 * or the service itself for server-wide services such as the subscription endpoint.
 * The challenge also contains an `error` parameter in case an invalid token was presented,
 * and an `as_uri` parameter, identifying the authorization server, for clients of earlier drafts.
 *
 * Additional parameters can be added to the challenge,
 * such as `scope="openid webid"`, which is expected by some Solid clients.
 */
export class LwsWwwAuthMetadataWriter extends MetadataWriter {
  protected readonly logger = getLoggerFor(this);

  private readonly asUri: string;
  private readonly storageStrategy: StorageLocationStrategy;
  private readonly extraParameters: string;
  private readonly baseUrl?: string;
  private readonly metadataPath?: string;
  private readonly serviceUrls: string[];

  /**
   * @param asUri - The identifier of the authorization server.
   * @param storageStrategy - Used to find the storage containing the target resource.
   * @param extraParameters - Additional auth-params to append to the challenge, such as `scope="openid webid"`.
   * @param baseUrl - The base URL of the server. Needed to add the `resource_metadata` parameter.
   * @param metadataPath - The path of the protected resource metadata documents, relative to the base URL.
   * @param servicePaths - Paths of the server-wide services that are not part of a storage, relative to the base URL.
   */
  public constructor(
    asUri: string,
    storageStrategy: StorageLocationStrategy,
    extraParameters = '',
    baseUrl?: string,
    metadataPath?: string,
    servicePaths?: string[],
  ) {
    super();
    this.asUri = asUri;
    this.storageStrategy = storageStrategy;
    this.extraParameters = extraParameters;
    this.baseUrl = baseUrl;
    this.metadataPath = metadataPath;
    this.serviceUrls = getServiceUrls(baseUrl, servicePaths);
  }

  public async handle({ response, metadata }: { response: HttpResponse; metadata: RepresentationMetadata }):
  Promise<void> {
    if (metadata.get(HTTP.terms.statusCodeNumber)?.value !== '401') {
      return;
    }
    const params: string[] = [];
    const target = metadata.get(SOLID_ERROR.terms.target)?.value;
    if (target && this.baseUrl) {
      params.push(`resource_metadata="${getProtectedResourceMetadataUrl(this.baseUrl, target, this.metadataPath)}"`);
    }
    params.push(`as_uri="${this.asUri}"`);
    const realm = target && await this.findRealm(target);
    if (realm) {
      params.push(`realm="${realm}"`);
    }
    const error = metadata.get(SOLID_ERROR.terms.bearerError)?.value;
    if (error) {
      params.push(`error="${error}"`);
    }
    if (this.extraParameters.length > 0) {
      params.push(this.extraParameters);
    }
    addHeader(response, 'WWW-Authenticate', `Bearer ${params.join(', ')}`);
  }

  private async findRealm(target: string): Promise<string | undefined> {
    const service = findServiceUrl(target, this.serviceUrls);
    if (service) {
      return service;
    }
    try {
      return (await this.storageStrategy.getStorageIdentifier({ path: target })).path;
    } catch {
      this.logger.debug(`No storage found for ${target}`);
    }
  }
}
