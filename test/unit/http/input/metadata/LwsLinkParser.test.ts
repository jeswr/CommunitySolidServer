import { DataFactory } from 'n3';
import { LwsLinkParser } from '../../../../../src/http/input/metadata/LwsLinkParser';
import { RepresentationMetadata } from '../../../../../src/http/representation/RepresentationMetadata';
import type { HttpRequest } from '../../../../../src/server/HttpRequest';
import { IANA_RELATION_NAMESPACE } from '../../../../../src/util/LinksetUtil';
import { LWS, SOLID_META } from '../../../../../src/util/Vocabularies';
import { SimpleSuffixStrategy } from '../../../../util/SimpleSuffixStrategy';

describe('A LwsLinkParser', (): void => {
  const target = { path: 'http://example.com/foo/' };
  const parser = new LwsLinkParser(new SimpleSuffixStrategy('.meta'));
  let request: HttpRequest;
  let metadata: RepresentationMetadata;

  beforeEach(async(): Promise<void> => {
    request = { method: 'POST', headers: { link: '<http://example.com/license>; rel="license"' }} as any;
    metadata = new RepresentationMetadata(target);
  });

  it('adds the links of POST requests.', async(): Promise<void> => {
    request.headers.link = [
      '<http://example.com/license>; rel="license"',
      '<../author>; rel="author http://example.com/rel"',
    ];
    await expect(parser.handle({ request, metadata })).resolves.toBeUndefined();
    expect(metadata.quads()).toHaveLength(3);
    expect(metadata.get(DataFactory.namedNode(`${IANA_RELATION_NAMESPACE}license`))?.value)
      .toBe('http://example.com/license');
    expect(metadata.get(DataFactory.namedNode(`${IANA_RELATION_NAMESPACE}author`))?.value)
      .toBe('http://example.com/author');
    expect(metadata.get(DataFactory.namedNode('http://example.com/rel'))?.value).toBe('http://example.com/author');
  });

  it('ignores server-managed links, invalid targets, and links with an anchor.', async(): Promise<void> => {
    request.headers.link = [
      `<${LWS.Container}>; rel="type"`,
      '<http://example.com/>; rel="up"',
      '<http://example.com/>; rel="http://www.w3.org/ns/auth/acl#agent"',
      '<http://example.com/license>; rel="license"; anchor="http://example.com/other"',
      '<http://>; rel="license"',
    ];
    await expect(parser.handle({ request, metadata })).resolves.toBeUndefined();
    expect(metadata.quads()).toHaveLength(0);
  });

  it('preserves the existing metadata for PUT requests.', async(): Promise<void> => {
    request.method = 'PUT';
    await expect(parser.handle({ request, metadata })).resolves.toBeUndefined();
    expect(metadata.quads()).toHaveLength(1);
    expect(metadata.has(SOLID_META.terms.preserve, DataFactory.namedNode('http://example.com/foo/.meta'))).toBe(true);
  });

  it('does nothing for other requests.', async(): Promise<void> => {
    request.method = 'PATCH';
    await expect(parser.handle({ request, metadata })).resolves.toBeUndefined();
    expect(metadata.quads()).toHaveLength(0);
  });
});
