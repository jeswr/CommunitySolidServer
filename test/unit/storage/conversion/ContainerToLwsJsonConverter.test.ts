import 'jest-rdf';
import { DataFactory as DF, Parser } from 'n3';
import { BasicRepresentation } from '../../../../src/http/representation/BasicRepresentation';
import type { Representation } from '../../../../src/http/representation/Representation';
import type { RepresentationPreferences } from '../../../../src/http/representation/RepresentationPreferences';
import {
  ContainerToLwsJsonConverter,
  LWS_CONTEXT,
  LWS_PROFILE,
  PAGINATION_RELATIONS,
} from '../../../../src/storage/conversion/ContainerToLwsJsonConverter';
import { NotFoundHttpError } from '../../../../src/util/errors/NotFoundHttpError';
import { NotImplementedHttpError } from '../../../../src/util/errors/NotImplementedHttpError';
import { readableToString } from '../../../../src/util/StreamUtil';
import { CONTENT_TYPE_TERM, DC, IANA, LDP, LWS, POSIX, RDF, SCHEMA, XSD } from '../../../../src/util/Vocabularies';

function profiled(type: string, weight = 1): RepresentationPreferences {
  return { type: { [type]: weight }, profiles: { [LWS_PROFILE]: { [type]: weight }}};
}

function itemIds(json: any): string[] {
  return json.items.map((item: any): string => item.id);
}

describe('A ContainerToLwsJsonConverter', (): void => {
  const container = { path: 'http://test.com/container/' };
  const document = { path: 'http://test.com/document' };
  let representation: Representation;
  let converter: ContainerToLwsJsonConverter;

  beforeEach(async(): Promise<void> => {
    representation = new BasicRepresentation([], 'internal/quads', false);
    converter = new ContainerToLwsJsonConverter();
  });

  describe('canHandle', (): void => {
    it('supports containers.', async(): Promise<void> => {
      const preferences: RepresentationPreferences = { type: { 'application/lws+json': 1 }};
      await expect(converter.canHandle({ identifier: container, representation, preferences }))
        .resolves.toBeUndefined();
    });

    it('does not support documents.', async(): Promise<void> => {
      const preferences: RepresentationPreferences = { type: { 'application/lws+json': 1 }};
      await expect(converter.canHandle({ identifier: document, representation, preferences }))
        .rejects.toThrow('Can only convert containers.');
    });

    it('rejects requests where internal quads are acceptable.', async(): Promise<void> => {
      const preferences: RepresentationPreferences = { type: { 'internal/quads': 1 }};
      await expect(converter.canHandle({ identifier: container, representation, preferences }))
        .rejects.toThrow('Internal quads are acceptable so no conversion is needed.');
    });

    it('rejects requests the output types do not match.', async(): Promise<void> => {
      const preferences: RepresentationPreferences = { type: { 'text/turtle': 1 }};
      await expect(converter.canHandle({ identifier: container, representation, preferences }))
        .rejects.toThrow(NotImplementedHttpError);
    });

    it('accepts wildcard requests by default.', async(): Promise<void> => {
      const preferences: RepresentationPreferences = { type: { '*/*': 1 }};
      await expect(converter.canHandle({ identifier: container, representation, preferences }))
        .resolves.toBeUndefined();
    });

    it('can require one of the output types to be requested explicitly.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ requireExplicit: true });
      await expect(converter.canHandle({ identifier: container, representation, preferences: { type: { '*/*': 1 }}}))
        .rejects.toThrow('The LWS container representation was not explicitly requested.');
      await expect(converter.canHandle({ identifier: container, representation, preferences: {}}))
        .rejects.toThrow('The LWS container representation was not explicitly requested.');
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: { type: { 'application/json': 0, '*/*': 1 }},
      })).rejects.toThrow('The LWS container representation was not explicitly requested.');
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: { type: { 'application/json': 1 }},
      })).resolves.toBeUndefined();
    });

    it('can reject requests preferring an unsupported type when preferences are strict.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ strictPreferences: true });
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: { type: { 'text/turtle': 1, 'application/json': 0.5 }},
      })).rejects.toThrow('text/turtle is preferred over the LWS container representation.');
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: { type: { 'text/turtle': 0.5, 'application/json': 1 }},
      })).resolves.toBeUndefined();
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: { type: { 'text/*': 1, 'application/json': 0.5, 'application/ld+json': 1 }},
      })).resolves.toBeUndefined();
      await expect(converter.canHandle({ identifier: container, representation, preferences: {}}))
        .resolves.toBeUndefined();
    });

    it('can be configured with custom output preferences.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ outputPreferences: { 'application/lws+json': 1 }});
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: { type: { 'application/ld+json': 1 }},
      })).rejects.toThrow(NotImplementedHttpError);
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: { type: { 'application/lws+json': 1 }},
      })).resolves.toBeUndefined();
    });
  });

  describe('handle', (): void => {
    it('generates an LWS container representation.', async(): Promise<void> => {
      const c = container.path;
      representation = new BasicRepresentation([
        DF.quad(DF.namedNode(c), RDF.terms.type, LDP.terms.BasicContainer),
        DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}b`)),
        DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}a/`)),
        DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}c`)),
        DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}d`)),
        DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}e`)),
        // Container with a size and modification date
        DF.quad(DF.namedNode(`${c}a/`), POSIX.terms.size, DF.literal('12')),
        DF.quad(DF.namedNode(`${c}a/`), DC.terms.modified, DF.literal('2024-01-02T03:04:05Z')),
        // Content type triple
        DF.quad(DF.namedNode(`${c}b`), CONTENT_TYPE_TERM, DF.literal('text/turtle')),
        DF.quad(DF.namedNode(`${c}b`), POSIX.terms.size, DF.literal('123')),
        DF.quad(DF.namedNode(`${c}b`), DC.terms.modified, DF.literal('invalid date')),
        // IANA type
        DF.quad(DF.namedNode(`${c}c`), RDF.terms.type, LDP.terms.Resource),
        DF.quad(DF.namedNode(`${c}c`), RDF.terms.type, DF.namedNode(`${IANA.namespace}text/plain`)),
        DF.quad(DF.namedNode(`${c}c`), RDF.terms.type, DF.namedNode(`${IANA.namespace}text/html#Resource`)),
        DF.quad(DF.namedNode(`${c}c`), POSIX.terms.size, DF.literal('-5')),
        // No format information
        DF.quad(DF.namedNode(`${c}d`), POSIX.terms.mtime, DF.literal('5')),
      ], 'internal/quads', false);

      const result = await converter.handle({
        identifier: container,
        representation,
        preferences: { type: { 'application/lws+json': 1 }},
      });
      expect(result.metadata.contentType).toBe('application/lws+json');
      expect(JSON.parse(await readableToString(result.data))).toEqual({
        '@context': LWS_CONTEXT,
        id: c,
        type: 'Container',
        totalItems: 5,
        items: [
          { id: `${c}a/`, type: 'Container', modified: '2024-01-02T03:04:05.000Z' },
          { id: `${c}b`, type: 'DataResource', representations: [{ format: 'text/turtle', size: 123 }]},
          { id: `${c}c`, type: 'DataResource', representations: [{ format: 'text/html' }]},
          { id: `${c}d`, type: 'DataResource', representations: [{ format: 'application/octet-stream' }]},
          { id: `${c}e`, type: 'DataResource', representations: [{ format: 'application/octet-stream' }]},
        ],
      });
    });

    it('uses the best matching content type.', async(): Promise<void> => {
      const result = await converter.handle({
        identifier: container,
        representation,
        preferences: { type: { 'application/ld+json': 1, 'application/lws+json': 0.5 }},
      });
      expect(result.metadata.contentTypeObject?.toHeaderValueString())
        .toBe(`application/ld+json; profile="${LWS_PROFILE}"`);
      expect(JSON.parse(await readableToString(result.data))).toEqual({
        '@context': LWS_CONTEXT,
        id: container.path,
        type: 'Container',
        totalItems: 0,
        items: [],
      });
    });

    it('defaults to JSON-LD with the LWS profile if no type matches.', async(): Promise<void> => {
      const result = await converter.handle({
        identifier: container,
        representation,
        preferences: { type: { 'text/html': 1 }},
      });
      expect(result.metadata.contentTypeObject?.toHeaderValueString())
        .toBe(`application/ld+json; profile="${LWS_PROFILE}"`);
    });
  });

  describe('LWS profile', (): void => {
    const c = container.path;

    beforeEach(async(): Promise<void> => {
      representation = new BasicRepresentation([
        DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}a/`)),
        DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}b`)),
        DF.quad(DF.namedNode(`${c}a/`), DC.terms.modified, DF.literal('2024-01-02T03:04:05Z')),
        DF.quad(DF.namedNode(`${c}b`), CONTENT_TYPE_TERM, DF.literal('text/turtle')),
        DF.quad(DF.namedNode(`${c}b`), POSIX.terms.size, DF.literal('123')),
        DF.quad(DF.namedNode(`${c}b`), DC.terms.modified, DF.literal('2024-01-02T03:04:06Z')),
      ], 'internal/quads', false);
    });

    it('accepts profile requests, even if the representation needs to be explicit.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ requireExplicit: true, strictPreferences: true });
      await expect(converter.canHandle({ identifier: container, representation, preferences: profiled('text/turtle') }))
        .resolves.toBeUndefined();
    });

    it('rejects profile requests if other types are preferred.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ requireExplicit: true });
      const preferences = profiled('text/turtle', 0.5);
      preferences.type!['text/html'] = 1;
      await expect(converter.canHandle({ identifier: container, representation, preferences }))
        .rejects.toThrow(NotImplementedHttpError);
    });

    it('accepts profile requests without type preferences.', async(): Promise<void> => {
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: { profiles: { [LWS_PROFILE]: { 'text/turtle': 1 }}},
      })).resolves.toBeUndefined();
    });

    it('ignores profile requests for other media types.', async(): Promise<void> => {
      await expect(converter.canHandle({
        identifier: container,
        representation,
        preferences: profiled('application/rdf+xml'),
      })).rejects.toThrow(NotImplementedHttpError);
    });

    it('serializes the profile in RDF media types.', async(): Promise<void> => {
      const preferences = profiled('text/turtle');
      const result = await converter.handle({ identifier: container, representation, preferences });
      expect(result.metadata.contentTypeObject?.toHeaderValueString())
        .toBe(`text/turtle; profile="${LWS_PROFILE}"`);
      const quads = new Parser().parse(await readableToString(result.data));
      expect(quads).toBeRdfIsomorphic([
        DF.quad(DF.namedNode(c), RDF.terms.type, LWS.terms.Container),
        DF.quad(DF.namedNode(c), LWS.terms.totalItems, DF.literal('2', XSD.terms.integer)),
        DF.quad(DF.namedNode(c), LWS.terms.items, DF.namedNode(`${c}a/`)),
        DF.quad(DF.namedNode(c), LWS.terms.items, DF.namedNode(`${c}b`)),
        // The LWS context does not define modified on containers
        DF.quad(DF.namedNode(`${c}a/`), RDF.terms.type, LWS.terms.Container),
        DF.quad(DF.namedNode(`${c}b`), RDF.terms.type, LWS.terms.DataResource),
        DF.quad(DF.namedNode(`${c}b`), DC.terms.modified, DF.literal('2024-01-02T03:04:06.000Z', XSD.terms.dateTime)),
        DF.quad(DF.namedNode(`${c}b`), LWS.terms.representations, DF.blankNode('b')),
        DF.quad(DF.blankNode('b'), DC.terms.format, DF.literal('text/turtle')),
        DF.quad(DF.blankNode('b'), SCHEMA.terms.size, DF.literal('123', XSD.terms.long)),
      ]);
    });

    it('only serializes the metadata data resources have.', async(): Promise<void> => {
      representation = new BasicRepresentation([
        DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}b`)),
      ], 'internal/quads', false);
      const preferences = profiled('text/turtle');
      const result = await converter.handle({ identifier: container, representation, preferences });
      const quads = new Parser().parse(await readableToString(result.data));
      expect(quads).toBeRdfIsomorphic([
        DF.quad(DF.namedNode(c), RDF.terms.type, LWS.terms.Container),
        DF.quad(DF.namedNode(c), LWS.terms.totalItems, DF.literal('1', XSD.terms.integer)),
        DF.quad(DF.namedNode(c), LWS.terms.items, DF.namedNode(`${c}b`)),
        DF.quad(DF.namedNode(`${c}b`), RDF.terms.type, LWS.terms.DataResource),
        DF.quad(DF.namedNode(`${c}b`), LWS.terms.representations, DF.blankNode('b')),
        DF.quad(DF.blankNode('b'), DC.terms.format, DF.literal('application/octet-stream')),
      ]);
    });

    it('returns the LWS JSON-LD document for JSON-LD with the profile.', async(): Promise<void> => {
      const preferences = profiled('application/ld+json');
      preferences.type!['application/lws+json'] = 1;
      const result = await converter.handle({ identifier: container, representation, preferences });
      expect(result.metadata.contentTypeObject?.toHeaderValueString())
        .toBe(`application/ld+json; profile="${LWS_PROFILE}"`);
      expect(JSON.parse(await readableToString(result.data))).toEqual(expect.objectContaining({
        '@context': LWS_CONTEXT,
        totalItems: 2,
      }));
    });

    it('can be configured with other profile types.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ profileTypes: [ 'application/n-triples' ]});
      await expect(converter.canHandle({ identifier: container, representation, preferences: profiled('text/turtle') }))
        .rejects.toThrow(NotImplementedHttpError);
      const result = await converter.handle({
        identifier: container,
        representation,
        preferences: profiled('application/n-triples'),
      });
      expect(result.metadata.contentType).toBe('application/n-triples');
      expect(new Parser({ format: 'N-Triples' }).parse(await readableToString(result.data))).toHaveLength(10);
    });
  });

  describe('pagination', (): void => {
    const c = container.path;
    const members = [ 'a', 'b', 'c', 'd', 'e' ].map((name): string => `${c}${name}`);
    const preferences: RepresentationPreferences = { type: { 'application/lws+json': 1 }};

    function createRepresentation(): Representation {
      return new BasicRepresentation(
        members.map((member): any => DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(member))),
        'internal/quads',
        false,
      );
    }

    function pageRange(page: number): RepresentationPreferences['range'] {
      return { unit: 'lws-page', parts: [{ start: page }]};
    }

    beforeEach(async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ pageSize: 2 });
    });

    it('does not paginate containers with at most pageSize members.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ pageSize: 5 });
      const result = await converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences,
      });
      const json = JSON.parse(await readableToString(result.data));
      expect(json.totalItems).toBe(5);
      expect(itemIds(json)).toEqual(members);
      expect(result.metadata.get(PAGINATION_RELATIONS.first)).toBeUndefined();
      expect(result.metadata.get(PAGINATION_RELATIONS.last)).toBeUndefined();
    });

    it('accepts the first page of containers that are not paginated.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ pageSize: 5 });
      const result = await converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences: { ...preferences, range: pageRange(1) },
      });
      const json = JSON.parse(await readableToString(result.data));
      expect(itemIds(json)).toEqual(members);
    });

    it('throws a 404 for other pages of containers that are not paginated.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ pageSize: 5 });
      const promise = converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences: { ...preferences, range: pageRange(2) },
      });
      await expect(promise).rejects.toThrow(NotFoundHttpError);
      await expect(promise).rejects.toThrow(`Page 2 of ${c} does not exist.`);
    });

    it('returns the first page by default.', async(): Promise<void> => {
      const result = await converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences,
      });
      const json = JSON.parse(await readableToString(result.data));
      expect(json.totalItems).toBe(5);
      expect(itemIds(json)).toEqual([ `${c}a`, `${c}b` ]);
      expect(result.metadata.contentType).toBe('application/lws+json');
      expect(result.metadata.get(PAGINATION_RELATIONS.first)?.value).toBe(`${c}?page=1`);
      expect(result.metadata.get(PAGINATION_RELATIONS.last)?.value).toBe(`${c}?page=3`);
      expect(result.metadata.get(PAGINATION_RELATIONS.prev)).toBeUndefined();
      expect(result.metadata.get(PAGINATION_RELATIONS.next)?.value).toBe(`${c}?page=2`);
    });

    it('ignores ranges with a different unit.', async(): Promise<void> => {
      const result = await converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences: { ...preferences, range: { unit: 'bytes', parts: [{ start: 3 }]}},
      });
      const json = JSON.parse(await readableToString(result.data));
      expect(itemIds(json)).toEqual([ `${c}a`, `${c}b` ]);
    });

    it('returns the requested middle page.', async(): Promise<void> => {
      const result = await converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences: { ...preferences, range: pageRange(2) },
      });
      const json = JSON.parse(await readableToString(result.data));
      expect(json.totalItems).toBe(5);
      expect(itemIds(json)).toEqual([ `${c}c`, `${c}d` ]);
      expect(result.metadata.get(PAGINATION_RELATIONS.first)?.value).toBe(`${c}?page=1`);
      expect(result.metadata.get(PAGINATION_RELATIONS.last)?.value).toBe(`${c}?page=3`);
      expect(result.metadata.get(PAGINATION_RELATIONS.prev)?.value).toBe(`${c}?page=1`);
      expect(result.metadata.get(PAGINATION_RELATIONS.next)?.value).toBe(`${c}?page=3`);
    });

    it('returns the requested last page.', async(): Promise<void> => {
      const result = await converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences: { ...preferences, range: pageRange(3) },
      });
      const json = JSON.parse(await readableToString(result.data));
      expect(json.totalItems).toBe(5);
      expect(itemIds(json)).toEqual([ `${c}e` ]);
      expect(result.metadata.get(PAGINATION_RELATIONS.prev)?.value).toBe(`${c}?page=2`);
      expect(result.metadata.get(PAGINATION_RELATIONS.next)).toBeUndefined();
    });

    it('throws a 404 for pages that are out of range.', async(): Promise<void> => {
      const promise = converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences: { ...preferences, range: pageRange(4) },
      });
      await expect(promise).rejects.toThrow(NotFoundHttpError);
      await expect(promise).rejects.toThrow(`Page 4 of ${c} does not exist.`);
    });

    it('can use a different page parameter.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter({ pageSize: 2, pageParameter: 'p' });
      const result = await converter.handle({
        identifier: container,
        representation: createRepresentation(),
        preferences,
      });
      expect(result.metadata.get(PAGINATION_RELATIONS.first)?.value).toBe(`${c}?p=1`);
      expect(result.metadata.get(PAGINATION_RELATIONS.next)?.value).toBe(`${c}?p=2`);
    });

    it('defaults to a page size of 1000.', async(): Promise<void> => {
      converter = new ContainerToLwsJsonConverter();
      const quads = [];
      for (let i = 0; i < 1001; i++) {
        quads.push(DF.quad(DF.namedNode(c), LDP.terms.contains, DF.namedNode(`${c}${String(i).padStart(4, '0')}`)));
      }
      const result = await converter.handle({
        identifier: container,
        representation: new BasicRepresentation(quads, 'internal/quads', false),
        preferences: { ...preferences, range: pageRange(2) },
      });
      const json = JSON.parse(await readableToString(result.data));
      expect(json.totalItems).toBe(1001);
      expect(itemIds(json)).toEqual([ `${c}1000` ]);
      expect(result.metadata.get(PAGINATION_RELATIONS.last)?.value).toBe(`${c}?page=2`);
    });
  });
});
