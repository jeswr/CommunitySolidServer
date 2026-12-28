import type { Quad } from '@rdfjs/types';
import { getLoggerFor } from 'global-logger-factory';
import type { AuxiliaryIdentifierStrategy } from '../../http/auxiliary/AuxiliaryIdentifierStrategy';
import { BasicRepresentation } from '../../http/representation/BasicRepresentation';
import type { Representation } from '../../http/representation/Representation';
import { INTERNAL_QUADS } from '../../util/ContentTypes';
import { ConflictHttpError } from '../../util/errors/ConflictHttpError';
import { InternalServerError } from '../../util/errors/InternalServerError';
import { NotImplementedHttpError } from '../../util/errors/NotImplementedHttpError';
import { applyJsonPatchDocument } from '../../util/JsonPatch';
import type { Link } from '../../util/LinksetUtil';
import { isServerManagedRelation, linksetToLinks, linksToLinkset } from '../../util/LinksetUtil';
import { isContainerPath } from '../../util/PathUtil';
import { arrayifyStream } from '../../util/StreamUtil';
import { LWS } from '../../util/Vocabularies';
import type { LinksetMapper } from '../conversion/LinksetMapper';
import { READ_ONLY_RELATIONS } from '../conversion/LinksetMapper';
import { assertJsonPatchType, readJsonPatchDocument } from './JsonPatcher';
import type { RepresentationPatcherInput } from './RepresentationPatcher';
import { RepresentationPatcher } from './RepresentationPatcher';

/**
 * Returns the sorted targets of the links with the given relation type, as a single string.
 */
function getTargets(links: Link[], rel: string): string {
  return links.filter((link): boolean => link.rel === rel).map((link): string => link.href).sort().join(' ');
}

/**
 * Applies JSON Patch and JSON Merge Patch documents to LWS linkset resources.
 *
 * LWS, §Metadata: "Servers MUST support PATCH using `application/json-patch+json`."
 * JSON Merge Patch is also supported, as earlier drafts required it.
 *
 * The patch is applied to the linkset document as it is presented to clients,
 * after which the resulting links are converted back to RDF metadata.
 * LWS, §Read-only server-managed links: "Any attempt by a client to modify them is an error
 * and MUST be rejected as such by the server." This includes removing them.
 * The LWS type of the resource can not be removed either.
 * Changing the `up` link would move the resource, which is not supported, so such patches are rejected:
 * LWS, §Moving Resources: "A server that does not allow it MUST reject the request with an appropriate 4xx status
 * code, such as 409 Conflict".
 * Links with an anchor other than the described resource are rejected.
 */
export class LinksetPatcher extends RepresentationPatcher<Representation> {
  protected readonly logger = getLoggerFor(this);

  private readonly metadataStrategy: AuxiliaryIdentifierStrategy;
  private readonly mapper: LinksetMapper;

  public constructor(metadataStrategy: AuxiliaryIdentifierStrategy, mapper: LinksetMapper) {
    super();
    this.metadataStrategy = metadataStrategy;
    this.mapper = mapper;
  }

  public async canHandle({ identifier, patch }: RepresentationPatcherInput<Representation>): Promise<void> {
    assertJsonPatchType(patch);
    if (!this.metadataStrategy.isAuxiliaryIdentifier(identifier)) {
      throw new NotImplementedHttpError('Only linkset resources are supported.');
    }
  }

  public async handle({ identifier, patch, representation }: RepresentationPatcherInput<Representation>):
  Promise<Representation> {
    if (!representation) {
      throw new ConflictHttpError('Linkset resources can not be created directly.');
    }
    if (representation.metadata.contentType !== INTERNAL_QUADS) {
      throw new InternalServerError('Quad stream was expected for patching a linkset.');
    }

    const patchDocument = await readJsonPatchDocument(patch);
    const subject = this.mapper.getSubject(identifier).path;
    const original = await arrayifyStream<Quad>(representation.data);

    const currentLinks = await this.mapper.toLinks(identifier, original);
    const current = linksToLinkset(currentLinks, subject);
    const patched = applyJsonPatchDocument(current, patchDocument, patch.metadata.contentType);
    const links = linksetToLinks(patched, identifier.path, subject);

    const foreign = links.find((link): boolean => link.anchor !== subject);
    if (foreign) {
      throw new ConflictHttpError(`This linkset can only contain links with anchor ${subject}.`);
    }

    for (const rel of READ_ONLY_RELATIONS) {
      if (getTargets(links, rel) !== getTargets(currentLinks, rel)) {
        throw new ConflictHttpError(`The ${rel} link of a linkset can not be modified.`);
      }
    }
    if (getTargets(links, 'up') !== getTargets(currentLinks, 'up')) {
      throw new ConflictHttpError('Moving resources by changing their up link is not supported.');
    }
    const type = isContainerPath(subject) ? LWS.Container : LWS.DataResource;
    if (!links.some((link): boolean => link.rel === 'type' && link.href === type)) {
      throw new ConflictHttpError(`The type link to ${type} can not be removed.`);
    }
    const allowed = new Set([ ...READ_ONLY_RELATIONS, 'type', 'up' ]);
    const managed = links.find((link): boolean => !allowed.has(link.rel) && isServerManagedRelation(link.rel));
    if (managed) {
      throw new ConflictHttpError(`Links with relation type ${managed.rel} are managed by the server.`);
    }

    this.logger.debug(`Applying ${patch.metadata.contentType} to linkset ${identifier.path}`);
    const quads = this.mapper.toQuads(identifier, links, original);
    return new BasicRepresentation(quads, representation.metadata, INTERNAL_QUADS);
  }
}
