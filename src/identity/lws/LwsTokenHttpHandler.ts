/* eslint-disable @typescript-eslint/naming-convention */
import { getLoggerFor } from 'global-logger-factory';
import type { StorageLocationStrategy } from '../../server/description/StorageLocationStrategy';
import type { HttpHandlerInput } from '../../server/HttpHandler';
import { HttpHandler } from '../../server/HttpHandler';
import type { HttpResponse } from '../../server/HttpResponse';
import type { ResourceSet } from '../../storage/ResourceSet';
import { APPLICATION_JSON, APPLICATION_X_WWW_FORM_URLENCODED } from '../../util/ContentTypes';
import { createErrorMessage } from '../../util/errors/ErrorUtil';
import { NotImplementedHttpError } from '../../util/errors/NotImplementedHttpError';
import { parseContentType } from '../../util/HeaderUtil';
import { joinUrl } from '../../util/PathUtil';
import { readableToString } from '../../util/StreamUtil';
import { verifyDpopProof } from './DpopUtil';
import type { LwsAccessTokenIssuer } from './LwsAccessTokenIssuer';
import { findServiceUrl, getServiceUrls } from './LwsServiceUtil';
import type { SubjectTokenVerifier } from './SubjectTokenVerifier';

/**
 * The grant type of OAuth 2.0 Token Exchange.
 */
export const GRANT_TYPE_TOKEN_EXCHANGE = 'urn:ietf:params:oauth:grant-type:token-exchange';

/**
 * An OAuth 2.0 error, as described in Section 5.2 of RFC 6749.
 */
class OAuthError extends Error {
  public readonly error: string;

  public constructor(error: string, description: string) {
    super(description);
    this.error = error;
  }
}

/**
 * Arguments for the {@link LwsTokenHttpHandler}.
 */
export interface LwsTokenHttpHandlerArgs {
  /**
   * Issues the access tokens.
   */
  issuer: LwsAccessTokenIssuer;
  /**
   * Validates the subject tokens. Usually a combination of one verifier per supported authentication suite.
   */
  verifier: SubjectTokenVerifier;
  /**
   * Used to find the storage that contains the requested resource.
   */
  storageStrategy: StorageLocationStrategy;
  /**
   * Used to verify that the requested storage exists.
   */
  resourceSet: ResourceSet;
  /**
   * The path of the token endpoint, relative to the authorization server identifier.
   * Used to verify the `htu` claim of DPoP proofs. Defaults to `.well-known/lws/token`.
   */
  tokenPath?: string;
  /**
   * Paths, relative to the authorization server identifier, of server-wide LWS services
   * that are not part of a storage, such as the subscription endpoint of the notification service.
   * Every such service is its own realm.
   */
  servicePaths?: string[];
}

/**
 * The token endpoint of the LWS authorization server.
 *
 * Supports the OAuth 2.0 Token Exchange grant type (RFC 8693) as described in LWS, §Token Exchange:
 * a client presents a subject token, such as an authentication credential,
 * and receives an access token for the realm of the resource identified by the `resource` parameter.
 * The realm of a resource is the storage that contains it.
 *
 * Only resources in storages hosted by this server are accepted:
 * "The authorization server MUST reject any request in which the resource parameter identifies a resource
 * that does not belong to a realm for which it issues access tokens, using the invalid_target error code".
 *
 * Errors are returned as described in Section 5.2 of RFC 6749.
 *
 * In case the request contains a DPoP proof (RFC 9449), the proof is verified,
 * and the thumbprint of its key is passed to the verifier,
 * so sender-constrained subject tokens can only be exchanged by the client holding their key.
 * The issued access token is still a bearer token, as LWS requires.
 */
export class LwsTokenHttpHandler extends HttpHandler {
  protected readonly logger = getLoggerFor(this);

  private readonly issuer: LwsAccessTokenIssuer;
  private readonly verifier: SubjectTokenVerifier;
  private readonly storageStrategy: StorageLocationStrategy;
  private readonly resourceSet: ResourceSet;
  private readonly tokenEndpoint: string;
  private readonly serviceUrls: string[];

  public constructor(args: LwsTokenHttpHandlerArgs) {
    super();
    this.issuer = args.issuer;
    this.verifier = args.verifier;
    this.storageStrategy = args.storageStrategy;
    this.resourceSet = args.resourceSet;
    this.tokenEndpoint = joinUrl(this.issuer.issuer, args.tokenPath ?? '.well-known/lws/token');
    this.serviceUrls = getServiceUrls(this.issuer.issuer, args.servicePaths);
  }

  public async handle({ request, response }: HttpHandlerInput): Promise<void> {
    try {
      const contentType = request.headers['content-type'];
      if (!contentType || parseContentType(contentType).value !== APPLICATION_X_WWW_FORM_URLENCODED) {
        throw new OAuthError('invalid_request', `Token requests need to use ${APPLICATION_X_WWW_FORM_URLENCODED}.`);
      }
      const proofKeyThumbprint = await this.verifyProof(request);
      const params = new URLSearchParams(await readableToString(request));
      const body = await this.exchange(params, proofKeyThumbprint);
      this.writeJson(response, 200, body);
    } catch (error: unknown) {
      if (error instanceof OAuthError) {
        this.logger.warn(`Rejected token request: ${error.message}`);
        this.writeJson(response, 400, { error: error.error, error_description: error.message });
      } else {
        throw error;
      }
    }
  }

  /**
   * Validates the token request and issues an access token.
   */
  protected async exchange(params: URLSearchParams, proofKeyThumbprint?: string): Promise<Record<string, unknown>> {
    const grantType = this.getParameter(params, 'grant_type');
    if (grantType !== GRANT_TYPE_TOKEN_EXCHANGE) {
      throw new OAuthError('unsupported_grant_type', `Only the ${GRANT_TYPE_TOKEN_EXCHANGE} grant type is supported.`);
    }
    const resource = this.getParameter(params, 'resource');
    const token = this.getParameter(params, 'subject_token');
    const tokenType = this.getParameter(params, 'subject_token_type');
    const realm = await this.findRealm(resource);

    let subject: Awaited<ReturnType<SubjectTokenVerifier['handle']>>;
    try {
      subject = await this.verifier.handleSafe({ token, tokenType, audience: this.issuer.issuer, proofKeyThumbprint });
    } catch (error: unknown) {
      if (NotImplementedHttpError.isInstance(error)) {
        throw new OAuthError('invalid_request', `Unsupported subject token: ${error.message}`);
      }
      throw new OAuthError('invalid_request', `Invalid subject token: ${createErrorMessage(error)}`);
    }

    const accessToken = await this.issuer.issue(subject.subject, subject.client, realm);
    this.logger.info(`Issued an access token for ${realm} to ${subject.subject} using client ${subject.client}`);
    return {
      access_token: accessToken,
      issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      token_type: 'Bearer',
      expires_in: this.issuer.lifetime,
    };
  }

  /**
   * Verifies the DPoP proof of the request, if there is one, and returns the thumbprint of its key.
   */
  private async verifyProof(request: HttpHandlerInput['request']): Promise<string | undefined> {
    const proof = request.headers.dpop;
    if (proof === undefined) {
      return;
    }
    if (typeof proof !== 'string') {
      throw new OAuthError('invalid_dpop_proof', 'Only a single DPoP header is allowed.');
    }
    try {
      return await verifyDpopProof(proof, 'POST', this.tokenEndpoint);
    } catch (error: unknown) {
      throw new OAuthError('invalid_dpop_proof', createErrorMessage(error));
    }
  }

  /**
   * Returns the single value of a required parameter.
   */
  private getParameter(params: URLSearchParams, name: string): string {
    const values = params.getAll(name);
    if (values.length !== 1 || values[0].length === 0) {
      throw new OAuthError('invalid_request', `The ${name} parameter is required and must have a single value.`);
    }
    return values[0];
  }

  /**
   * Finds the realm of the given resource, which is the audience of its access tokens.
   * The resource itself does not need to exist, as clients also need a token to create it.
   */
  private async findRealm(resource: string): Promise<string> {
    const service = findServiceUrl(resource, this.serviceUrls);
    if (service) {
      return service;
    }
    try {
      const storage = await this.storageStrategy.getStorageIdentifier({ path: resource });
      if (resource.startsWith(storage.path) && await this.resourceSet.hasResource(storage)) {
        return storage.path;
      }
    } catch {
      // Not a resource on this server
    }
    const message = `${resource} is not part of a storage known to this authorization server.`;
    throw new OAuthError('invalid_target', message);
  }

  private writeJson(response: HttpResponse, status: number, body: Record<string, unknown>): void {
    response.writeHead(status, {
      'content-type': APPLICATION_JSON,
      'cache-control': 'no-store',
      pragma: 'no-cache',
    });
    response.end(JSON.stringify(body));
  }
}
