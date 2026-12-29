import type {
  AccessConstraint,
  AccessRuleTarget,
  ConstraintContext,
} from '../../../../src/authorization/lws/AccessRuleUtil';
import {
  areConstraintsSatisfied,
  coversResource,
  hasType,
  invalidAccessDocument,
  isAbsoluteUri,
  isConstraintSatisfied,
  toArray,
} from '../../../../src/authorization/lws/AccessRuleUtil';
import { BadRequestHttpError } from '../../../../src/util/errors/BadRequestHttpError';
import { LWS, ODRL } from '../../../../src/util/Vocabularies';

describe('AccessRuleUtil', (): void => {
  describe('#toArray', (): void => {
    it('converts values to arrays.', async(): Promise<void> => {
      expect(toArray(undefined)).toEqual([]);
      expect(toArray('a')).toEqual([ 'a' ]);
      expect(toArray([ 'a', 'b' ])).toEqual([ 'a', 'b' ]);
    });
  });

  describe('#hasType', (): void => {
    it('accepts terms and LWS URIs.', async(): Promise<void> => {
      expect(hasType('Container', 'Container')).toBe(true);
      expect(hasType(LWS.Container, 'Container')).toBe(true);
      expect(hasType([ 'Other', 'Container' ], 'Container')).toBe(true);
      expect(hasType('DataResource', 'Container')).toBe(false);
      expect(hasType(undefined, 'Container')).toBe(false);
    });

    it('accepts URIs in another namespace.', async(): Promise<void> => {
      expect(hasType(ODRL.Agreement, 'Agreement', ODRL.namespace)).toBe(true);
      expect(hasType(`${LWS.namespace}Agreement`, 'Agreement', ODRL.namespace)).toBe(false);
    });
  });

  describe('#isAbsoluteUri', (): void => {
    it('accepts absolute URIs only.', async(): Promise<void> => {
      expect(isAbsoluteUri('http://example.com/')).toBe(true);
      expect(isAbsoluteUri('urn:uuid:123')).toBe(true);
      expect(isAbsoluteUri('/relative')).toBe(false);
      expect(isAbsoluteUri('http://example.com/ space')).toBe(false);
      expect(isAbsoluteUri(5)).toBe(false);
    });
  });

  describe('#invalidAccessDocument', (): void => {
    it('throws a 400 error.', async(): Promise<void> => {
      expect((): void => invalidAccessDocument('reason')).toThrow(BadRequestHttpError);
      expect((): void => invalidAccessDocument('reason')).toThrow('Invalid access document: reason');
    });
  });

  describe('#coversResource', (): void => {
    const container = 'http://example.com/foo/';
    const document = 'http://example.com/foo/doc';
    const nested = 'http://example.com/foo/bar/doc';

    function covers(target: Partial<AccessRuleTarget>, path: string): boolean {
      return coversResource({ path: container, recursive: false, refinements: [], ...target }, path);
    }

    it('only covers the resource itself if the target is not recursive.', async(): Promise<void> => {
      expect(covers({}, container)).toBe(true);
      expect(covers({}, document)).toBe(false);
      expect(covers({}, nested)).toBe(false);
    });

    it('covers the container and everything in it if the target is recursive.', async(): Promise<void> => {
      expect(covers({ recursive: true }, container)).toBe(true);
      expect(covers({ recursive: true }, document)).toBe(true);
      expect(covers({ recursive: true }, nested)).toBe(true);
      expect(covers({ recursive: true }, 'http://example.com/')).toBe(false);
      expect(covers({ recursive: true }, 'http://example.com/foobar')).toBe(false);
      expect(covers({ recursive: true, path: document }, `${document}2`)).toBe(false);
    });

    it('requires the resource to have the type of the target.', async(): Promise<void> => {
      expect(covers({ type: 'Container' }, container)).toBe(true);
      expect(covers({ type: 'DataResource' }, container)).toBe(false);
      expect(covers({ type: 'StorageResource' }, container)).toBe(true);
      expect(covers({ type: 'Container', path: document }, document)).toBe(false);
      expect(covers({ type: 'DataResource', path: document }, document)).toBe(true);
    });
  });

  describe('#isConstraintSatisfied', (): void => {
    let context: ConstraintContext;

    beforeEach(async(): Promise<void> => {
      context = {
        client: 'http://client.example/',
        now: new Date('2025-01-01T00:00:00Z'),
        getFormat: jest.fn().mockResolvedValue('text/turtle'),
        getTypes: jest.fn().mockResolvedValue([ LWS.DataResource, 'http://example.com/Type' ]),
      };
    });

    async function check(leftOperand: string, operator: string, rightOperand: unknown): Promise<boolean> {
      return isConstraintSatisfied({ leftOperand, operator, rightOperand }, context);
    }

    it('compares the client.', async(): Promise<void> => {
      await expect(check('client', 'eq', 'http://client.example/')).resolves.toBe(true);
      await expect(check('client', 'eq', 'http://other.example/')).resolves.toBe(false);
      await expect(check('client', 'neq', 'http://other.example/')).resolves.toBe(true);
      await expect(check('client', 'neq', 'http://client.example/')).resolves.toBe(false);
      await expect(check('client', 'isAnyOf', [ 'a', 'http://client.example/' ])).resolves.toBe(true);
      await expect(check('client', 'isNoneOf', [ 'a', 'http://client.example/' ])).resolves.toBe(false);
      await expect(check('client', 'lt', 'http://client.example/')).resolves.toBe(false);
    });

    it('treats a missing client as no value.', async(): Promise<void> => {
      delete context.client;
      await expect(check('client', 'eq', 'http://client.example/')).resolves.toBe(false);
      await expect(check('client', 'neq', 'http://client.example/')).resolves.toBe(true);
    });

    it('compares the format.', async(): Promise<void> => {
      await expect(check('format', 'eq', 'text/turtle')).resolves.toBe(true);
      await expect(check('format', 'isNoneOf', [ 'text/turtle' ])).resolves.toBe(false);
      jest.mocked(context.getFormat).mockResolvedValue(undefined);
      await expect(check('format', 'eq', 'text/turtle')).resolves.toBe(false);
      await expect(check('format', 'isNoneOf', [ 'text/turtle' ])).resolves.toBe(true);
    });

    it('compares the types.', async(): Promise<void> => {
      await expect(check('type', 'isAnyOf', [ 'http://example.com/Type' ])).resolves.toBe(true);
      await expect(check('type', 'eq', LWS.Container)).resolves.toBe(false);
      await expect(check('type', 'isNoneOf', [ LWS.Container ])).resolves.toBe(true);
      await expect(check('type', 'isAllOf', [ LWS.DataResource, 'http://example.com/Type' ])).resolves.toBe(true);
      await expect(check('type', 'isAllOf', [ LWS.DataResource, LWS.Container ])).resolves.toBe(false);
    });

    it('compares the time.', async(): Promise<void> => {
      const before = '2024-01-01T00:00:00Z';
      const now = '2025-01-01T00:00:00Z';
      const after = '2026-01-01T00:00:00Z';
      await expect(check('dateTime', 'lt', after)).resolves.toBe(true);
      await expect(check('dateTime', 'lt', now)).resolves.toBe(false);
      await expect(check('dateTime', 'lteq', now)).resolves.toBe(true);
      await expect(check('dateTime', 'lteq', before)).resolves.toBe(false);
      await expect(check('dateTime', 'gt', before)).resolves.toBe(true);
      await expect(check('dateTime', 'gt', now)).resolves.toBe(false);
      await expect(check('dateTime', 'gteq', now)).resolves.toBe(true);
      await expect(check('dateTime', 'gteq', after)).resolves.toBe(false);
      await expect(check('dateTime', 'eq', now)).resolves.toBe(true);
      await expect(check('dateTime', 'eq', after)).resolves.toBe(false);
      await expect(check('dateTime', 'neq', after)).resolves.toBe(true);
      await expect(check('dateTime', 'neq', now)).resolves.toBe(false);
    });

    it('always accepts purpose constraints.', async(): Promise<void> => {
      await expect(check('purpose', 'eq', 'http://example.com/purpose')).resolves.toBe(true);
    });

    it('rejects unknown left operands.', async(): Promise<void> => {
      await expect(check('spatial', 'eq', 'x')).resolves.toBe(false);
    });
  });

  describe('#areConstraintsSatisfied', (): void => {
    const context: ConstraintContext = {
      client: 'http://client.example/',
      now: new Date(),
      getFormat: jest.fn(),
      getTypes: jest.fn(),
    };
    const accept: AccessConstraint = { leftOperand: 'purpose', operator: 'eq', rightOperand: 'x' };
    const reject: AccessConstraint = { leftOperand: 'client', operator: 'neq', rightOperand: 'http://client.example/' };

    it('accepts policies without constraints.', async(): Promise<void> => {
      await expect(areConstraintsSatisfied([], context)).resolves.toBe(true);
    });

    it('requires all constraints to be satisfied.', async(): Promise<void> => {
      await expect(areConstraintsSatisfied([ accept, accept ], context)).resolves.toBe(true);
      await expect(areConstraintsSatisfied([ accept, reject ], context)).resolves.toBe(false);
    });
  });
});
