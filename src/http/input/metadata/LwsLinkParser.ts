import { getLoggerFor } from 'global-logger-factory';
import { DataFactory } from 'n3';
import type { HttpRequest } from '../../../server/HttpRequest';
import { parseLinkHeader } from '../../../util/HeaderUtil';
import { isServerManagedRelation, relationToPredicate } from '../../../util/LinksetUtil';
import { SOLID_META } from '../../../util/Vocabularies';
import type { AuxiliaryIdentifierStrategy } from '../../auxiliary/AuxiliaryIdentifierStrategy';
import type { RepresentationMetadata } from '../../representation/RepresentationMetadata';
import { MetadataParser } from './MetadataParser';

/**
 * Handles the `Link` headers of requests that create or replace a resource, as described by LWS.
 *
 * LWS, §Create Resource: "Clients MAY provide initial user-managed metadata for the new resource
 * by including one or more Link headers in the POST request".
 * Those links are added to the metadata of the new resource, and are part of its linkset.
 * Links that are managed by the server, and links with an `anchor`, are ignored.
 *
 * LWS, §Update Resource: "LWS servers MUST handle PUT and PATCH requests on resource URIs as modifications
 * to the resource content only, with no default impact on the associated linkset resource".
 * The existing metadata is therefore always preserved for PUT requests, and their links are ignored.
 */
export class LwsLinkParser extends MetadataParser {
  protected readonly logger = getLoggerFor(this);

  private readonly metadataStrategy: AuxiliaryIdentifierStrategy;

  public constructor(metadataStrategy: AuxiliaryIdentifierStrategy) {
    super();
    this.metadataStrategy = metadataStrategy;
  }

  public async handle({ request, metadata }: { request: HttpRequest; metadata: RepresentationMetadata }):
  Promise<void> {
    if (request.method === 'PUT') {
      const { path } = this.metadataStrategy.getAuxiliaryIdentifier({ path: metadata.identifier.value });
      metadata.add(SOLID_META.terms.preserve, DataFactory.namedNode(path), SOLID_META.terms.ResponseMetadata);
      return;
    }
    if (request.method !== 'POST') {
      return;
    }
    for (const { target, parameters } of parseLinkHeader(request.headers.link)) {
      const relations = parameters.rel.split(/\s+/u)
        .filter((rel): boolean => rel.length > 0 && !isServerManagedRelation(rel));
      if (parameters.anchor !== undefined || relations.length === 0) {
        continue;
      }
      if (!URL.canParse(target, metadata.identifier.value)) {
        this.logger.warn(`Ignoring Link header with invalid target ${target}`);
        continue;
      }
      const { href } = new URL(target, metadata.identifier.value);
      for (const rel of relations) {
        metadata.add(DataFactory.namedNode(relationToPredicate(rel)), DataFactory.namedNode(href));
      }
    }
  }
}
