import { PERMISSIONS } from '@solidlab/policy-engine';
import type { Credentials } from '../../../../src/authentication/Credentials';
import type { AccessGrantIndex, StoredAccessGrant } from '../../../../src/authorization/lws/AccessGrantIndex';
import { AccessGrantReader } from '../../../../src/authorization/lws/AccessGrantReader';
import type { AccessConstraint, AccessRule } from '../../../../src/authorization/lws/AccessRuleUtil';
import type { AccessMap } from '../../../../src/authorization/permissions/Permissions';
import type { Operation } from '../../../../src/http/Operation';
import { BasicRepresentation } from '../../../../src/http/representation/BasicRepresentation';
import { RepresentationMetadata } from '../../../../src/http/representation/RepresentationMetadata';
import type { ResourceIdentifier } from '../../../../src/http/representation/ResourceIdentifier';
import type { StorageLocationStrategy } from '../../../../src/server/description/StorageLocationStrategy';
import type { ResourceStore } from '../../../../src/storage/ResourceStore';
import { NotFoundHttpError } from '../../../../src/util/errors/NotFoundHttpError';
import { SingleRootIdentifierStrategy } from '../../../../src/util/identifiers/SingleRootIdentifierStrategy';
import { IdentifierSetMultiMap } from '../../../../src/util/map/IdentifierMap';
import { FOAF, LDP, LWS, RDF } from '../../../../src/util/Vocabularies';

function constraint(leftOperand: string, operator: string, rightOperand: unknown): AccessConstraint {
  return { leftOperand, operator, rightOperand };
}

function createOperation(method: string, target: ResourceIdentifier, contentType?: string, ...types: string[]):
Operation {
  const metadata = new RepresentationMetadata(contentType);
  metadata.add(RDF.terms.type, types);
  return { method, target, preferences: {}, body: new BasicRepresentation('', metadata) };
}

describe('An AccessGrantReader', (): void => {
  const baseUrl = 'http://example.com/';
  const storage = { path: `${baseUrl}alice/` };
  const container = { path: `${storage.path}foo/` };
  const document = { path: `${container.path}doc` };
  const nested = { path: `${container.path}sub/doc` };
  const both = [ container, document ];
  const webId = 'http://example.com/bob/profile#me';
  const otherWebId = 'http://example.com/carol/profile#me';
  const clientId = 'http://client.example/';
  const identifierStrategy = new SingleRootIdentifierStrategy(baseUrl);
  let credentials: Credentials;
  let requestedModes: AccessMap;
  let rules: AccessRule[];
  let index: jest.Mocked<AccessGrantIndex>;
  let storageStrategy: jest.Mocked<StorageLocationStrategy>;
  let store: jest.Mocked<ResourceStore>;
  let reader: AccessGrantReader;

  function createRule(
    actions: string[],
    type: string,
    targets: ResourceIdentifier[],
    constraints: AccessConstraint[] = [],
    assignee = webId,
  ): AccessRule {
    return {
      actions,
      assignee,
      targets: targets.map(({ path }): any => ({ path, recursive: false, type, refinements: []})),
      constraints,
    };
  }

  function createCollectionRule(
    actions: string[],
    target: ResourceIdentifier,
    refinements: AccessConstraint[] = [],
  ): AccessRule {
    return { actions, assignee: webId, targets: [{ path: target.path, recursive: true, refinements }], constraints: []};
  }

  function request(identifier: ResourceIdentifier, ...modes: string[]): void {
    requestedModes.set(identifier, new Set(modes));
  }

  beforeEach(async(): Promise<void> => {
    credentials = { agent: { webId }, client: { clientId }};
    requestedModes = new IdentifierSetMultiMap();
    rules = [];

    index = {
      getGrants: jest.fn(async(): Promise<StoredAccessGrant[]> => [{
        id: `${storage.path}.lws/grants/grant`,
        grant: {} as any,
        rules,
      }]),
    } as any;

    storageStrategy = {
      getStorageIdentifier: jest.fn().mockResolvedValue(storage),
    };

    store = {
      getRepresentation: jest.fn(async(identifier: ResourceIdentifier): Promise<BasicRepresentation> => {
        const representation = new BasicRepresentation('data', identifier, 'text/turtle');
        representation.metadata.add(RDF.terms.type, 'http://example.com/Type');
        return representation;
      }),
    } as any;

    reader = new AccessGrantReader(index, storageStrategy, identifierStrategy, store);
  });

  it('grants nothing if there are no grants.', async(): Promise<void> => {
    index.getGrants.mockResolvedValueOnce([]);
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.size).toBe(0);
    expect(index.getGrants).toHaveBeenLastCalledWith(storage);
  });

  it('grants nothing if the storage can not be determined.', async(): Promise<void> => {
    storageStrategy.getStorageIdentifier.mockRejectedValueOnce(new NotFoundHttpError());
    rules.push(createRule([ 'read' ], 'DataResource', [ document ]));
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.size).toBe(0);
    expect(index.getGrants).toHaveBeenCalledTimes(0);
  });

  it('only uses rules of which the agent is the assignee.', async(): Promise<void> => {
    rules.push(createRule([ 'read' ], 'DataResource', [ document ], [], otherWebId));
    request(document, PERMISSIONS.Read);
    expect((await reader.handle({ credentials, requestedModes })).size).toBe(0);

    rules.push(createRule([ 'read' ], 'DataResource', [ document ]));
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(document)).toEqual({ [PERMISSIONS.Read]: true });
  });

  it('grants access to everyone with the foaf:Agent assignee.', async(): Promise<void> => {
    rules.push(createRule([ 'read' ], 'DataResource', [ document ], [], FOAF.Agent));
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials: {}, requestedModes });
    expect(result.get(document)).toEqual({ [PERMISSIONS.Read]: true });
  });

  it('maps the actions to access modes.', async(): Promise<void> => {
    rules.push(createRule([ 'read', 'modify', 'create', 'delete' ], 'DataResource', [ document ]));
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(document)).toEqual({
      [PERMISSIONS.Read]: true,
      [PERMISSIONS.Modify]: true,
      [PERMISSIONS.Append]: true,
      [PERMISSIONS.Delete]: true,
    });
  });

  it('ignores unknown actions.', async(): Promise<void> => {
    rules.push(createRule([ 'unknown' ], 'DataResource', [ document ]));
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.size).toBe(0);
  });

  it('only applies rules to the exact targets.', async(): Promise<void> => {
    rules.push(createRule([ 'read' ], 'Container', [ container ]));
    request(container, PERMISSIONS.Read);
    request(document, PERMISSIONS.Read);
    request(nested, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(container)).toEqual({ [PERMISSIONS.Read]: true });
    expect(result.get(document)).toBeUndefined();
    expect(result.get(nested)).toBeUndefined();
  });

  it('ignores rules without a target.', async(): Promise<void> => {
    rules.push({ actions: [ 'read' ], assignee: webId, targets: [], constraints: []});
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.size).toBe(0);
  });

  it('requires the resource to match the target type.', async(): Promise<void> => {
    rules.push(createRule([ 'read' ], 'Container', [ document ]));
    rules.push(createRule([ 'delete' ], 'DataResource', [ container ]));
    rules.push(createRule([ 'modify' ], 'DataResource', [ document ]));
    request(container, PERMISSIONS.Read);
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(container)).toBeUndefined();
    expect(result.get(document)).toEqual({ [PERMISSIONS.Modify]: true, [PERMISSIONS.Append]: true });
  });

  it('matches both containers and documents with the StorageResource type.', async(): Promise<void> => {
    rules.push(createRule([ 'read' ], 'StorageResource', [ container, document ]));
    request(container, PERMISSIONS.Read);
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(container)).toEqual({ [PERMISSIONS.Read]: true });
    expect(result.get(document)).toEqual({ [PERMISSIONS.Read]: true });
  });

  it('grants create on the direct children of a container with the create action.', async(): Promise<void> => {
    rules.push(createRule([ 'create' ], 'Container', [ container ]));
    request(container, PERMISSIONS.Append);
    request(document, PERMISSIONS.Create);
    request(nested, PERMISSIONS.Create);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(container)).toEqual({ [PERMISSIONS.Append]: true });
    expect(result.get(document)).toEqual({ [PERMISSIONS.Append]: true, [PERMISSIONS.Create]: true });
    expect(result.get(nested)).toBeUndefined();
  });

  it('only grants create on children if the create mode is requested.', async(): Promise<void> => {
    rules.push(createRule([ 'create' ], 'Container', [ container ]));
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(document)).toBeUndefined();
  });

  it('does not grant create on children for other actions.', async(): Promise<void> => {
    rules.push(createRule([ 'read', 'modify' ], 'Container', [ container ]));
    request(document, PERMISSIONS.Create);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(document)).toBeUndefined();
  });

  it('supports the root container.', async(): Promise<void> => {
    const root = { path: baseUrl };
    storageStrategy.getStorageIdentifier.mockResolvedValue(root);
    rules.push(createRule([ 'read', 'create' ], 'StorageResource', [ root ]));
    request(root, PERMISSIONS.Read, PERMISSIONS.Create);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(root)).toEqual({ [PERMISSIONS.Read]: true, [PERMISSIONS.Append]: true });
  });

  it('evaluates client constraints.', async(): Promise<void> => {
    rules.push(createRule([ 'read' ], 'DataResource', [ document ], [ constraint('client', 'eq', clientId) ]));
    request(document, PERMISSIONS.Read);
    expect((await reader.handle({ credentials, requestedModes })).get(document)).toEqual({ [PERMISSIONS.Read]: true });
    credentials.client = { clientId: 'http://other.example/' };
    expect((await reader.handle({ credentials, requestedModes })).size).toBe(0);
    delete credentials.client;
    expect((await reader.handle({ credentials, requestedModes })).size).toBe(0);
  });

  it('evaluates format constraints.', async(): Promise<void> => {
    rules.push(createRule([ 'read' ], 'StorageResource', both, [ constraint('format', 'eq', 'text/turtle') ]));
    rules.push(createRule([ 'delete' ], 'StorageResource', both, [ constraint('format', 'eq', 'text/plain') ]));
    request(container, PERMISSIONS.Read);
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    // Containers have no format
    expect(result.get(container)).toBeUndefined();
    expect(result.get(document)).toEqual({ [PERMISSIONS.Read]: true });
    // The resource info is only requested once per resource
    expect(store.getRepresentation).toHaveBeenCalledTimes(2);
  });

  it('evaluates type constraints.', async(): Promise<void> => {
    const typeConstraint = constraint('type', 'isAnyOf', [ 'http://example.com/Type' ]);
    rules.push(createRule([ 'read' ], 'StorageResource', both, [ typeConstraint ]));
    rules.push(createRule([ 'modify' ], 'StorageResource', both, [ constraint('type', 'eq', LWS.Container) ]));
    rules.push(createRule([ 'delete' ], 'StorageResource', both, [ constraint('type', 'eq', LWS.DataResource) ]));
    request(container, PERMISSIONS.Read);
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(container)).toEqual({
      [PERMISSIONS.Read]: true,
      [PERMISSIONS.Modify]: true,
    });
    expect(result.get(document)).toEqual({ [PERMISSIONS.Read]: true, [PERMISSIONS.Delete]: true });
  });

  it('evaluates the constraints on the new resource when creating it.', async(): Promise<void> => {
    const typeConstraint = constraint('type', 'eq', LWS.DataResource);
    rules.push(createRule([ 'create' ], 'Container', [ container ], [ typeConstraint ]));
    store.getRepresentation.mockRejectedValue(new NotFoundHttpError());
    request(document, PERMISSIONS.Create);
    request({ path: `${container.path}sub/` }, PERMISSIONS.Create);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(document)).toEqual({ [PERMISSIONS.Append]: true, [PERMISSIONS.Create]: true });
    expect(result.get({ path: `${container.path}sub/` })).toBeUndefined();
  });

  it('only uses the default types if the metadata can not be read.', async(): Promise<void> => {
    const typeConstraint = constraint('type', 'eq', 'http://example.com/Type');
    rules.push(createRule([ 'read' ], 'DataResource', [ document ], [ typeConstraint ]));
    const formatConstraint = constraint('format', 'neq', 'text/turtle');
    rules.push(createRule([ 'delete' ], 'DataResource', [ document ], [ formatConstraint ]));
    store.getRepresentation.mockRejectedValue(new NotFoundHttpError());
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(document)).toEqual({ [PERMISSIONS.Delete]: true });
  });

  it('accepts purpose constraints and evaluates dateTime constraints.', async(): Promise<void> => {
    rules.push(createRule([ 'read' ], 'DataResource', [ document ], [
      { leftOperand: 'purpose', operator: 'eq', rightOperand: 'http://example.com/purpose' },
      { leftOperand: 'dateTime', operator: 'lt', rightOperand: new Date(Date.now() + 60_000).toISOString() },
    ]));
    rules.push(createRule([ 'delete' ], 'DataResource', [ document ], [
      { leftOperand: 'dateTime', operator: 'lt', rightOperand: new Date(Date.now() - 60_000).toISOString() },
    ]));
    request(document, PERMISSIONS.Read);
    const result = await reader.handle({ credentials, requestedModes });
    expect(result.get(document)).toEqual({ [PERMISSIONS.Read]: true });
    expect(store.getRepresentation).toHaveBeenCalledTimes(0);
  });

  it('does not allow creating resources with the modify action.', async(): Promise<void> => {
    rules.push(createRule([ 'modify' ], 'StorageResource', both));
    request(container, PERMISSIONS.Append);
    request(document, PERMISSIONS.Append);
    for (const operation of [ undefined, createOperation('POST', container) ]) {
      const result = await reader.handle({ credentials, requestedModes, operation });
      expect(result.get(container)).toEqual({ [PERMISSIONS.Modify]: true });
      expect(result.get(document)).toEqual({ [PERMISSIONS.Modify]: true, [PERMISSIONS.Append]: true });
    }

    // Changes to the metadata of the container can also require append permissions
    const operation = createOperation('PATCH', { path: `${container.path}.meta` });
    const result = await reader.handle({ credentials, requestedModes, operation });
    expect(result.get(container)).toEqual({ [PERMISSIONS.Modify]: true, [PERMISSIONS.Append]: true });
  });

  it('does not allow changing resources with the create action.', async(): Promise<void> => {
    rules.push(createCollectionRule([ 'create' ], container));
    request(container, PERMISSIONS.Append);
    request(document, PERMISSIONS.Append);
    const operation = createOperation('PATCH', { path: `${container.path}.meta` });
    const result = await reader.handle({ credentials, requestedModes, operation });
    expect(result.size).toBe(0);
  });

  describe('with targets that cover everything in a container', (): void => {
    const sub = { path: `${container.path}sub/` };
    const other = { path: `${storage.path}other` };
    const reserved = { path: `${storage.path}.lws/` };
    const isTurtle = constraint('format', 'eq', 'text/turtle');
    const isNoTurtle = constraint('format', 'neq', 'text/turtle');
    const isData = constraint('type', 'eq', LWS.DataResource);
    const isContainer = constraint('type', 'eq', LWS.Container);

    it('grants access to all of them.', async(): Promise<void> => {
      rules.push(createCollectionRule([ 'read' ], container));
      for (const identifier of [ container, document, sub, nested, other ]) {
        request(identifier, PERMISSIONS.Read);
      }
      const result = await reader.handle({ credentials, requestedModes });
      for (const identifier of [ container, document, sub, nested ]) {
        expect(result.get(identifier)).toEqual({ [PERMISSIONS.Read]: true });
      }
      expect(result.get(other)).toBeUndefined();
    });

    it('never grants access to the reserved container.', async(): Promise<void> => {
      rules.push(createCollectionRule([ 'read', 'modify', 'create', 'delete' ], storage));
      const grants = { path: `${reserved.path}grants/` };
      const grant = { path: `${grants.path}grant` };
      for (const identifier of [ reserved, grants, grant ]) {
        request(identifier, PERMISSIONS.Read, PERMISSIONS.Append, PERMISSIONS.Create);
      }
      request(other, PERMISSIONS.Read);
      let result = await reader.handle({ credentials, requestedModes, operation: createOperation('POST', grants) });
      expect(result.size).toBe(1);
      expect(result.get(other)).toBeDefined();

      reader = new AccessGrantReader(index, storageStrategy, identifierStrategy, store, 'sub/requests/', 'sub/');
      result = await reader.handle({ credentials, requestedModes });
      expect(result.get(reserved)).toBeDefined();
    });

    it('never grants access to URLs that can be an alias of a reserved resource.', async(): Promise<void> => {
      rules.push(createCollectionRule([ 'read', 'create' ], storage));
      const aliases = [
        `${storage.path}/.lws/grants/`,
        `${storage.path}/.lws/grants/grant`,
        `${storage.path}.LWS/grants/`,
        `${storage.path}foo//doc`,
      ].map((path): ResourceIdentifier => ({ path }));
      for (const identifier of aliases) {
        request(identifier, PERMISSIONS.Read, PERMISSIONS.Append, PERMISSIONS.Create);
      }
      const result = await reader.handle({ credentials, requestedModes });
      expect(result.size).toBe(0);
    });

    it('only grants access to the resources that satisfy all refinements.', async(): Promise<void> => {
      rules.push(createCollectionRule([ 'read' ], container, [ isTurtle, isData ]));
      rules.push(createCollectionRule([ 'delete' ], container, [ isTurtle, isContainer ]));
      rules.push(createCollectionRule([ 'modify' ], container, [ isContainer ]));
      request(container, PERMISSIONS.Read);
      request(document, PERMISSIONS.Read);
      const result = await reader.handle({ credentials, requestedModes });
      expect(result.get(container)).toEqual({ [PERMISSIONS.Modify]: true });
      expect(result.get(document)).toEqual({ [PERMISSIONS.Read]: true });
    });

    it('does not trust the LWS types in the metadata.', async(): Promise<void> => {
      store.getRepresentation.mockImplementation(async(identifier): Promise<BasicRepresentation> => {
        const representation = new BasicRepresentation('data', identifier, 'text/turtle');
        representation.metadata.add(RDF.terms.type, [ LWS.terms.Container, LWS.terms.DataResource ]);
        return representation;
      });
      rules.push(createCollectionRule([ 'read' ], container, [ isData ]));
      request(container, PERMISSIONS.Read);
      request(document, PERMISSIONS.Read);
      const result = await reader.handle({ credentials, requestedModes });
      expect(result.get(container)).toBeUndefined();
      expect(result.get(document)).toEqual({ [PERMISSIONS.Read]: true });
    });

    it('allows creating resources in all containers.', async(): Promise<void> => {
      rules.push(createCollectionRule([ 'create' ], container));
      request(sub, PERMISSIONS.Append);
      request(nested, PERMISSIONS.Append, PERMISSIONS.Create);
      request(other, PERMISSIONS.Append, PERMISSIONS.Create);
      const result = await reader.handle({ credentials, requestedModes });
      expect(result.get(sub)).toEqual({ [PERMISSIONS.Append]: true });
      expect(result.get(nested)).toEqual({ [PERMISSIONS.Append]: true, [PERMISSIONS.Create]: true });
      expect(result.get(other)).toBeUndefined();
    });

    it('evaluates refinements on the resource a POST request would create.', async(): Promise<void> => {
      async function canCreate(refinement: AccessConstraint, contentType: string, ...types: string[]):
      Promise<boolean> {
        rules.length = 0;
        rules.push(createCollectionRule([ 'create' ], container, [ refinement ]));
        const operation = createOperation('POST', container, contentType, ...types);
        const result = await reader.handle({ credentials, requestedModes, operation });
        return Boolean(result.get(container)?.[PERMISSIONS.Append]);
      }

      request(container, PERMISSIONS.Append);
      await expect(canCreate(isTurtle, 'text/turtle')).resolves.toBe(true);
      await expect(canCreate(isTurtle, 'text/plain')).resolves.toBe(false);
      await expect(canCreate(isTurtle, 'text/turtle', LDP.Container)).resolves.toBe(false);
      await expect(canCreate(isNoTurtle, 'text/plain')).resolves.toBe(true);
      await expect(canCreate(isData, 'text/plain')).resolves.toBe(true);
      await expect(canCreate(isData, 'text/plain', LDP.BasicContainer, LWS.DataResource)).resolves.toBe(false);
      await expect(canCreate(isContainer, 'text/plain', LDP.BasicContainer)).resolves.toBe(true);
      await expect(canCreate(isContainer, 'text/plain', LWS.Container)).resolves.toBe(false);
      const isType = constraint('type', 'eq', 'http://example.com/Type');
      await expect(canCreate(isType, 'text/plain', 'http://example.com/Type')).resolves.toBe(true);
      await expect(canCreate(isType, 'text/plain')).resolves.toBe(false);
    });

    it('evaluates refinements on the resources a PUT request would create.', async(): Promise<void> => {
      store.getRepresentation.mockRejectedValue(new NotFoundHttpError());
      rules.push(createCollectionRule([ 'create' ], container, [ isTurtle ]));
      request(sub, PERMISSIONS.Create);
      request(nested, PERMISSIONS.Append, PERMISSIONS.Create);
      let result = await reader.handle({
        credentials,
        requestedModes,
        operation: createOperation('PUT', nested, 'text/turtle'),
      });
      // The intermediate container does not match the refinement
      expect(result.get(sub)).toBeUndefined();
      expect(result.get(nested)).toEqual({ [PERMISSIONS.Append]: true, [PERMISSIONS.Create]: true });

      result = await reader.handle({
        credentials,
        requestedModes,
        operation: createOperation('PUT', nested, 'text/plain'),
      });
      expect(result.size).toBe(0);

      rules[0].targets[0].refinements = [ isNoTurtle ];
      result = await reader.handle({
        credentials,
        requestedModes,
        operation: createOperation('PUT', nested, 'text/plain'),
      });
      expect(result.get(sub)).toEqual({ [PERMISSIONS.Append]: true, [PERMISSIONS.Create]: true });
      expect(result.get(nested)).toEqual({ [PERMISSIONS.Append]: true, [PERMISSIONS.Create]: true });
    });

    it('does not allow creating a resource if the refinements can not be evaluated.', async(): Promise<void> => {
      store.getRepresentation.mockRejectedValue(new NotFoundHttpError());
      rules.push(createCollectionRule([ 'create' ], container, [ isNoTurtle ]));
      request(document, PERMISSIONS.Append, PERMISSIONS.Create);
      let result = await reader.handle({ credentials, requestedModes });
      expect(result.size).toBe(0);
      // The content type is that of the patch, and not that of the new resource
      const operation = createOperation('PATCH', document, 'application/sparql-update');
      result = await reader.handle({ credentials, requestedModes, operation });
      expect(result.size).toBe(0);
    });
  });

  describe('with an access request container', (): void => {
    const requestContainer = { path: `${storage.path}.lws/requests/` };
    const requestResource = { path: `${requestContainer.path}request` };

    beforeEach(async(): Promise<void> => {
      index.getGrants.mockResolvedValue([]);
      reader = new AccessGrantReader(index, storageStrategy, identifierStrategy, store, '.lws/requests/');
    });

    it('allows authenticated agents to create access requests.', async(): Promise<void> => {
      request(requestContainer, PERMISSIONS.Append);
      request(requestResource, PERMISSIONS.Create);
      request(document, PERMISSIONS.Create);
      const result = await reader.handle({ credentials, requestedModes });
      expect(result.get(requestContainer)).toEqual({ [PERMISSIONS.Append]: true });
      expect(result.get(requestResource)).toEqual({ [PERMISSIONS.Create]: true });
      expect(result.get(document)).toBeUndefined();
    });

    it('allows the assignee of an access request to read and delete it.', async(): Promise<void> => {
      const accessRequest = {
        '@context': 'https://www.w3.org/ns/lws/v1',
        type: 'AccessRequest',
        storage: storage.path,
        access: [{ type: 'AccessPolicy', action: [ 'read' ], assignee: webId }],
      };
      store.getRepresentation.mockImplementation(async(identifier): Promise<BasicRepresentation> =>
        new BasicRepresentation(JSON.stringify(accessRequest), identifier, 'application/ld+json'));
      request(requestResource, PERMISSIONS.Delete);
      request({ path: `${requestContainer.path}nested/request` }, PERMISSIONS.Delete);
      let result = await reader.handle({ credentials, requestedModes });
      expect(result.size).toBe(1);
      expect(result.get(requestResource)).toEqual({ [PERMISSIONS.Read]: true, [PERMISSIONS.Delete]: true });

      result = await reader.handle({ credentials: { agent: { webId: otherWebId }}, requestedModes });
      expect(result.size).toBe(0);
      result = await reader.handle({ credentials: {}, requestedModes });
      expect(result.size).toBe(0);

      store.getRepresentation.mockRejectedValue(new NotFoundHttpError());
      result = await reader.handle({ credentials, requestedModes });
      expect(result.size).toBe(0);
    });

    it('does not allow unauthenticated agents to create access requests.', async(): Promise<void> => {
      request(requestContainer, PERMISSIONS.Append);
      request(requestResource, PERMISSIONS.Create);
      const result = await reader.handle({ credentials: {}, requestedModes });
      expect(result.size).toBe(0);
    });

    it('supports the root container.', async(): Promise<void> => {
      const root = { path: baseUrl };
      storageStrategy.getStorageIdentifier.mockResolvedValue(root);
      request(root, PERMISSIONS.Append);
      request({ path: `${baseUrl}.lws/requests/` }, PERMISSIONS.Append);
      const result = await reader.handle({ credentials, requestedModes });
      expect(result.get(root)).toBeUndefined();
      expect(result.get({ path: `${baseUrl}.lws/requests/` })).toEqual({ [PERMISSIONS.Append]: true });
    });
  });
});
