import type { PermissionMap } from '@solidlab/policy-engine';
import { PERMISSIONS } from '@solidlab/policy-engine';
import { getLoggerFor } from 'global-logger-factory';
import type { Credentials } from '../../authentication/Credentials';
import type { Operation } from '../../http/Operation';
import type { RepresentationMetadata } from '../../http/representation/RepresentationMetadata';
import type { ResourceIdentifier } from '../../http/representation/ResourceIdentifier';
import type { StorageLocationStrategy } from '../../server/description/StorageLocationStrategy';
import type { ResourceStore } from '../../storage/ResourceStore';
import type { IdentifierStrategy } from '../../util/identifiers/IdentifierStrategy';
import { IdentifierMap } from '../../util/map/IdentifierMap';
import { isContainerPath, joinUrl } from '../../util/PathUtil';
import { readableToString } from '../../util/StreamUtil';
import { LDP, LWS, RDF } from '../../util/Vocabularies';
import type { PermissionReaderInput } from '../PermissionReader';
import { PermissionReader } from '../PermissionReader';
import type { MultiPermissionMap } from '../permissions/Permissions';
import type { AccessGrantIndex } from './AccessGrantIndex';
import { parseAccessDocument, PUBLIC_ASSIGNEE } from './AccessGrantUtil';
import type { AccessRule, AccessRuleTarget, ConstraintContext } from './AccessRuleUtil';
import { areConstraintsSatisfied, coversResource } from './AccessRuleUtil';

interface ResourceInfo {
  format?: string;
  types: string[];
}

/**
 * The resource for which permissions are being determined, and the request this is done for.
 */
interface AccessTarget {
  identifier: ResourceIdentifier;
  modes: ReadonlySet<string>;
  storage: ResourceIdentifier;
  credentials: Credentials;
  operation?: Operation;
  now: Date;
}

/**
 * Determines permissions based on the LWS access grants of the storage containing the requested resources.
 *
 * A rule of a grant applies to a resource if
 *  * its assignee is the WebID of the agent, or `foaf:Agent`, which grants access to everyone,
 *  * all its constraints are satisfied,
 *  * and one of its targets covers the resource, and the resource satisfies all refinements of that target.
 *    A target is either a single resource, or a container and everything in it.
 *
 * The actions correspond to the following permissions:
 *  * `read` to `Read`.
 *  * `modify` to `Modify` and `Append`.
 *    On a container, `Append` is only granted for PATCH requests, as it also allows creating resources with POST.
 *  * `delete` to `Delete`.
 *  * `create` on a container to `Append` on that container,
 *    and to `Create` and `Append` on new resources directly in it.
 *    The refinements are evaluated against the new resource, using the metadata of the request.
 *
 * The container with the access grants and access requests is never covered by a grant,
 * as agents could otherwise extend their own access.
 * Grants also never apply to URLs with empty path segments.
 *
 * Additionally, authenticated agents can create access requests in the access request container of every storage,
 * as they need to be able to request access to resources they can not access yet.
 * The assignees of an access request can read and delete it.
 *
 * This reader only grants permissions, so it should be combined with the other permission readers,
 * for example through a {@link UnionPermissionReader}.
 */
export class AccessGrantReader extends PermissionReader {
  protected readonly logger = getLoggerFor(this);

  private readonly index: AccessGrantIndex;
  private readonly storageStrategy: StorageLocationStrategy;
  private readonly identifierStrategy: IdentifierStrategy;
  private readonly store: ResourceStore;
  private readonly requestPath?: string;
  private readonly reservedPath: string;

  /**
   * @param index - Contains the access grants.
   * @param storageStrategy - Determines the storage of a resource.
   * @param identifierStrategy - Determines the parent container of a resource.
   * @param store - Used to determine the media type and types of resources when evaluating constraints,
   *                and to read access requests.
   * @param requestPath - Path of the access request container, relative to the storage.
   *                      Authenticated agents can create resources in that container.
   *                      It needs to be in the container at `reservedPath`.
   * @param reservedPath - Path of the container that contains the access grants and requests,
   *                       relative to the storage. Access grants do not apply to it. Defaults to `.lws/`.
   */
  public constructor(
    index: AccessGrantIndex,
    storageStrategy: StorageLocationStrategy,
    identifierStrategy: IdentifierStrategy,
    store: ResourceStore,
    requestPath?: string,
    reservedPath = '.lws/',
  ) {
    super();
    this.index = index;
    this.storageStrategy = storageStrategy;
    this.identifierStrategy = identifierStrategy;
    this.store = store;
    this.requestPath = requestPath;
    this.reservedPath = reservedPath;
  }

  public async handle({ credentials, requestedModes, operation }: PermissionReaderInput): Promise<MultiPermissionMap> {
    const result: MultiPermissionMap = new IdentifierMap();
    const now = new Date();
    for (const [ identifier, modes ] of requestedModes.entrySets()) {
      // Backends can ignore empty path segments, so such a URL can be an alias of a resource
      // that is not covered by a grant, or that is in the reserved container.
      if (new URL(identifier.path).pathname.includes('//')) {
        continue;
      }
      let storage: ResourceIdentifier;
      try {
        storage = await this.storageStrategy.getStorageIdentifier(identifier);
      } catch {
        continue;
      }
      const target: AccessTarget = { identifier, modes, storage, credentials, operation, now };
      const permissions = this.isReserved(identifier, storage) ?
          await this.getRequestPermissions(target) :
          await this.getGrantPermissions(target);
      if (Object.keys(permissions).length > 0) {
        result.set(identifier, permissions);
      }
    }
    return result;
  }

  /**
   * Checks if the resource is in the container for access grants and access requests.
   * This ignores case, as the file system of the server might do so too.
   */
  private isReserved(identifier: ResourceIdentifier, storage: ResourceIdentifier): boolean {
    const reserved = joinUrl(storage.path, this.reservedPath);
    return identifier.path.toLowerCase().startsWith(reserved.toLowerCase());
  }

  /**
   * Determines the permissions authenticated agents have on the access request container and the requests in it.
   */
  private async getRequestPermissions(target: AccessTarget): Promise<PermissionMap> {
    const { identifier, modes, storage, credentials } = target;
    const webId = credentials.agent?.webId;
    if (!this.requestPath || !webId) {
      return {};
    }
    const container = joinUrl(storage.path, this.requestPath);
    if (identifier.path === container) {
      return { [PERMISSIONS.Append]: true };
    }
    if (this.identifierStrategy.getParentContainer(identifier).path !== container) {
      return {};
    }
    if (modes.has(PERMISSIONS.Create)) {
      return { [PERMISSIONS.Create]: true };
    }
    if (await this.isRequestAssignee(identifier, storage, webId)) {
      return { [PERMISSIONS.Read]: true, [PERMISSIONS.Delete]: true };
    }
    return {};
  }

  /**
   * Checks if the agent is an assignee of the given access request.
   */
  private async isRequestAssignee(identifier: ResourceIdentifier, storage: ResourceIdentifier, webId: string):
  Promise<boolean> {
    try {
      const { data } = await this.store.getRepresentation(identifier, {});
      const json = JSON.parse(await readableToString(data)) as unknown;
      const { rules } = parseAccessDocument(json, 'AccessRequest', storage.path);
      return rules.some((rule): boolean => rule.assignee === webId);
    } catch {
      this.logger.debug(`Unable to determine the assignees of ${identifier.path}`);
      return false;
    }
  }

  /**
   * Determines the permissions based on the access grants.
   */
  private async getGrantPermissions(target: AccessTarget): Promise<PermissionMap> {
    const permissions: PermissionMap = {};
    const { identifier, storage, credentials, now } = target;
    const webId = credentials.agent?.webId;
    const grants = await this.index.getGrants(storage);
    const rules = grants.flatMap((grant): AccessRule[] => grant.rules)
      .filter((rule): boolean => rule.assignee === PUBLIC_ASSIGNEE || rule.assignee === webId);

    let info: Promise<ResourceInfo> | undefined;
    const context = this.createContext(credentials, now, async(): Promise<ResourceInfo> => {
      info ??= this.getResourceInfo(identifier);
      return info;
    });
    for (const rule of rules) {
      // Prevents unnecessary constraint checks
      const targets = rule.targets.filter((ruleTarget): boolean =>
        coversResource(ruleTarget, identifier.path) || this.coversParent(ruleTarget, identifier));
      if (targets.length === 0 || !await areConstraintsSatisfied(rule.constraints, context)) {
        continue;
      }
      for (const ruleTarget of targets) {
        if (coversResource(ruleTarget, identifier.path) &&
          await areConstraintsSatisfied(ruleTarget.refinements, context)) {
          this.addActionPermissions(rule, target, permissions);
        }
        if (rule.actions.includes('create')) {
          await this.addCreatePermissions(ruleTarget, target, permissions);
        }
      }
    }
    return permissions;
  }

  private coversParent(ruleTarget: AccessRuleTarget, identifier: ResourceIdentifier): boolean {
    return !this.identifierStrategy.isRootContainer(identifier) &&
      coversResource(ruleTarget, this.identifierStrategy.getParentContainer(identifier).path);
  }

  /**
   * Adds the permissions for the actions on existing resources.
   */
  private addActionPermissions(rule: AccessRule, target: AccessTarget, permissions: PermissionMap): void {
    if (rule.actions.includes('read')) {
      permissions[PERMISSIONS.Read] = true;
    }
    if (rule.actions.includes('modify')) {
      permissions[PERMISSIONS.Modify] = true;
      if (!isContainerPath(target.identifier.path) || target.operation?.method === 'PATCH') {
        permissions[PERMISSIONS.Append] = true;
      }
    }
    if (rule.actions.includes('delete')) {
      permissions[PERMISSIONS.Delete] = true;
    }
  }

  /**
   * Adds the permissions for the `create` action.
   */
  private async addCreatePermissions(ruleTarget: AccessRuleTarget, target: AccessTarget, permissions: PermissionMap):
  Promise<void> {
    const { identifier, modes, credentials, operation, now } = target;
    // For POST requests, the URL of the new resource is not known yet, so permissions are requested on the container
    const isParent = isContainerPath(identifier.path) && operation?.method !== 'PATCH' &&
      coversResource(ruleTarget, identifier.path);
    const isNew = modes.has(PERMISSIONS.Create) && this.coversParent(ruleTarget, identifier);
    if (!isParent && !isNew) {
      return;
    }
    if (ruleTarget.refinements.length > 0) {
      const info = this.getNewResourceInfo(identifier, operation);
      if (!info || !await areConstraintsSatisfied(
        ruleTarget.refinements,
        this.createContext(credentials, now, async(): Promise<ResourceInfo> => info),
      )) {
        return;
      }
    }
    permissions[PERMISSIONS.Append] = true;
    if (isNew) {
      permissions[PERMISSIONS.Create] = true;
    }
  }

  private createContext(credentials: Credentials, now: Date, getInfo: () => Promise<ResourceInfo>): ConstraintContext {
    return {
      client: credentials.client?.clientId,
      now,
      getFormat: async(): Promise<string | undefined> => (await getInfo()).format,
      getTypes: async(): Promise<string[]> => (await getInfo()).types,
    };
  }

  /**
   * Determines the media type and the types of the resource the operation would create.
   * The result is undefined if these are not known.
   */
  private getNewResourceInfo(identifier: ResourceIdentifier, operation?: Operation): ResourceInfo | undefined {
    if (!operation) {
      return;
    }
    const { method, target, body } = operation;
    if (target.path !== identifier.path) {
      // An intermediate container that would be created together with the target resource
      return { types: [ LWS.Container ]};
    }
    if (method === 'PUT') {
      return this.toResourceInfo(body.metadata, isContainerPath(identifier.path));
    }
    if (method === 'POST') {
      const types = new Set(body.metadata.getAll(RDF.terms.type).map((term): string => term.value));
      return this.toResourceInfo(body.metadata, types.has(LDP.Container) || types.has(LDP.BasicContainer));
    }
  }

  /**
   * Determines the media type and the types of the given existing resource.
   */
  private async getResourceInfo(identifier: ResourceIdentifier): Promise<ResourceInfo> {
    const isContainer = isContainerPath(identifier.path);
    try {
      const { data, metadata } = await this.store.getRepresentation(identifier, {});
      data.destroy();
      return this.toResourceInfo(metadata, isContainer);
    } catch {
      this.logger.debug(`Unable to determine the metadata of ${identifier.path}`);
      return { types: [ isContainer ? LWS.Container : LWS.DataResource ]};
    }
  }

  private toResourceInfo(metadata: RepresentationMetadata, isContainer: boolean): ResourceInfo {
    // The LWS type depends on the resource itself, and not on what clients claim it to be
    const types = metadata.getAll(RDF.terms.type).map((term): string => term.value)
      .filter((type): boolean => type !== LWS.Container && type !== LWS.DataResource);
    types.push(isContainer ? LWS.Container : LWS.DataResource);
    // Containers have no media type, as they are generated by the server
    return { format: isContainer ? undefined : metadata.contentType, types };
  }
}
