import { getLoggerFor } from 'global-logger-factory';
import { PAGINATION_RELATIONS } from '../../../storage/conversion/ContainerToLwsJsonConverter';
import type { StorageLocationStrategy } from '../../../server/description/StorageLocationStrategy';
import type { HttpResponse } from '../../../server/HttpResponse';
import { APPLICATION_CID, APPLICATION_LINKSET_JSON, APPLICATION_LWS_CID } from '../../../util/ContentTypes';
import { addHeader } from '../../../util/HeaderUtil';
import type { IdentifierStrategy } from '../../../util/identifiers/IdentifierStrategy';
import { isServerManagedRelation, quadToLink } from '../../../util/LinksetUtil';
import { isContainerIdentifier } from '../../../util/PathUtil';
import { LDP, LWS, RDF, SOLID_ERROR, SOLID_HTTP } from '../../../util/Vocabularies';
import type { AuxiliaryStrategy } from '../../auxiliary/AuxiliaryStrategy';
import type { RepresentationMetadata } from '../../representation/RepresentationMetadata';
import type { ResourceIdentifier } from '../../representation/ResourceIdentifier';
import { MetadataWriter } from './MetadataWriter';

/**
 * Adds the `Link` headers required by the Linked Web Storage protocol.
 *
 * For successful responses to read requests, and for 201 responses after creating a resource, this adds:
 *  * `rel="https://www.w3.org/ns/lws#storage"`, pointing to the storage the resource is part of.
 *  * `rel="up"`, pointing to the parent container, unless the resource is a storage root.
 *  * `rel="type"`, with value `lws:Container` or `lws:DataResource`.
 *  * `rel="linkset"`, pointing to the linkset resource of the resource.
 *  * All links that were added to the linkset of the resource by clients.
 *  * `rel="first"`, `rel="last"`, `rel="prev"`, and `rel="next"` for paginated container listings.
 *
 * Auxiliary resources only receive the storage link as they are not part of the containment hierarchy.
 * The storage description, and error responses which have a target, such as 401 responses,
 * also receive the storage link so clients can discover the storage without hardcoding its location.
 * If such an error names an authorization target, the storage link points to the storage of that resource instead.
 */
export class LwsLinkMetadataWriter extends MetadataWriter {
  protected readonly logger = getLoggerFor(this);

  private readonly storageStrategy: StorageLocationStrategy;
  private readonly identifierStrategy: IdentifierStrategy;
  private readonly auxiliaryStrategy: AuxiliaryStrategy;
  private readonly linksetStrategy: AuxiliaryStrategy;
  private readonly maxLinkLength: number;

  /**
   * @param storageStrategy - Used to find the storage a resource belongs to.
   * @param identifierStrategy - Used to find the parent container of a resource.
   * @param auxiliaryStrategy - Used to determine if a resource is an auxiliary resource.
   * @param linksetStrategy - Used to determine the identifier of the linkset resource.
   * @param maxLinkLength - The maximum combined length of the headers for links added by clients.
   *                        HTTP clients reject responses with too many headers, so additional links are only
   *                        available in the linkset. Defaults to 8192.
   */
  public constructor(
    storageStrategy: StorageLocationStrategy,
    identifierStrategy: IdentifierStrategy,
    auxiliaryStrategy: AuxiliaryStrategy,
    linksetStrategy: AuxiliaryStrategy,
    maxLinkLength = 8192,
  ) {
    super();
    this.storageStrategy = storageStrategy;
    this.identifierStrategy = identifierStrategy;
    this.auxiliaryStrategy = auxiliaryStrategy;
    this.linksetStrategy = linksetStrategy;
    this.maxLinkLength = maxLinkLength;
  }

  public async handle({ response, metadata }: { response: HttpResponse; metadata: RepresentationMetadata }):
  Promise<void> {
    let identifier: ResourceIdentifier | undefined;
    let fullLinks = true;
    if (metadata.contentType === APPLICATION_CID || metadata.contentType === APPLICATION_LWS_CID) {
      // The storage description only needs the storage link
      identifier = { path: metadata.identifier.value };
      fullLinks = false;
    } else if (metadata.has(RDF.terms.type, LDP.terms.Resource)) {
      identifier = { path: metadata.identifier.value };
    } else {
      const location = metadata.get(SOLID_HTTP.terms.location);
      if (location) {
        identifier = { path: location.value };
      } else {
        // A server-wide service outside every storage can name the resource whose storage
        // the client needs an access token for, such as the topic of an LWS subscription
        const target = metadata.get(SOLID_ERROR.terms.authorizationTarget) ?? metadata.get(SOLID_ERROR.terms.target);
        if (target) {
          identifier = { path: target.value };
          fullLinks = false;
        }
      }
    }

    if (!identifier) {
      return;
    }

    const storage = await this.findStorage(identifier);
    if (storage) {
      addHeader(response, 'Link', `<${storage.path}>; rel="${LWS.storage}"`);
    }

    if (!fullLinks || this.auxiliaryStrategy.isAuxiliaryIdentifier(identifier)) {
      return;
    }

    // LWS, §Containment: "Servers MUST include a Link header with rel="up" pointing to the parent container
    // in responses to GET and HEAD requests on any non-root resource."
    if (storage?.path !== identifier.path && !this.identifierStrategy.isRootContainer(identifier)) {
      const parent = this.identifierStrategy.getParentContainer(identifier);
      addHeader(response, 'Link', `<${parent.path}>; rel="up"`);
    }

    const type = isContainerIdentifier(identifier) ? LWS.Container : LWS.DataResource;
    if (!metadata.has(RDF.terms.type, type)) {
      addHeader(response, 'Link', `<${type}>; rel="type"`);
    }

    const linkset = this.linksetStrategy.getAuxiliaryIdentifier(identifier);
    addHeader(response, 'Link', `<${linkset.path}>; rel="linkset"; type="${APPLICATION_LINKSET_JSON}"`);

    this.addClientLinks(response, identifier, metadata);

    // Pagination links of paginated container listings
    for (const [ rel, predicate ] of Object.entries(PAGINATION_RELATIONS)) {
      for (const page of metadata.getAll(predicate)) {
        addHeader(response, 'Link', `<${page.value}>; rel="${rel}"`);
      }
    }
  }

  /**
   * Adds the links that clients added to the linkset of the resource.
   * LWS, §Read Resource: "All responses MUST include all the links described in the associated linkset resource,
   * as HTTP Link headers."
   */
  private addClientLinks(response: HttpResponse, identifier: ResourceIdentifier, metadata: RepresentationMetadata):
  void {
    const pagination = new Set(Object.values(PAGINATION_RELATIONS).map((term): string => term.value));
    let length = 0;
    for (const quad of metadata.quads(identifier.path)) {
      const link = quadToLink(quad);
      // The inbox has its own metadata writer, and quads in a named graph only describe this response
      if (!link || quad.graph.termType !== 'DefaultGraph' || pagination.has(quad.predicate.value) ||
        link.rel === LDP.inbox || isServerManagedRelation(link.rel)) {
        continue;
      }
      const header = `<${link.href}>; rel="${link.rel}"`;
      length += header.length;
      if (length > this.maxLinkLength) {
        this.logger.warn(`Not all links of ${identifier.path} fit in the response headers.`);
        return;
      }
      addHeader(response, 'Link', header);
    }
  }

  private async findStorage(identifier: ResourceIdentifier): Promise<ResourceIdentifier | undefined> {
    try {
      return await this.storageStrategy.getStorageIdentifier(identifier);
    } catch {
      this.logger.debug(`No storage found for ${identifier.path}`);
    }
  }
}
