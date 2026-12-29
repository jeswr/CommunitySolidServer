import {
  LWS_ACCESS_PROFILE,
  LWS_CONTEXT_URI,
  parseAccessDocument,
  PUBLIC_ASSIGNEE,
} from '../../../../src/authorization/lws/AccessGrantUtil';
import { LWS_ODRL_CONTEXT_URI, LWS_ODRL_PROFILE } from '../../../../src/authorization/lws/OdrlAccessProfileUtil';
import { BadRequestHttpError } from '../../../../src/util/errors/BadRequestHttpError';
import { FOAF, LWS } from '../../../../src/util/Vocabularies';

describe('AccessGrantUtil', (): void => {
  it('uses foaf:Agent as public assignee.', async(): Promise<void> => {
    expect(PUBLIC_ASSIGNEE).toBe(FOAF.Agent);
  });

  describe('#parseAccessDocument', (): void => {
    const storage = 'http://example.com/alice/';
    let policy: Record<string, any>;
    let odrlPolicy: Record<string, any>;
    let document: Record<string, any>;

    beforeEach(async(): Promise<void> => {
      policy = {
        type: 'AccessPolicy',
        action: [ 'read', 'modify', 'create', 'delete' ],
        assignee: 'http://example.com/bob/profile#me',
        target: { type: 'Container', value: [ `${storage}foo/` ]},
        constraint: [
          { leftOperand: 'client', operator: 'eq', rightOperand: 'http://client.example/' },
          { leftOperand: 'format', operator: 'isAnyOf', rightOperand: [ 'text/turtle' ]},
          { leftOperand: 'dateTime', operator: 'lt', rightOperand: '2030-01-01T00:00:00Z' },
        ],
      };
      odrlPolicy = {
        type: [ 'Agreement' ],
        uid: 'urn:uuid:policy',
        profile: LWS_ODRL_PROFILE,
        permission: [{
          action: [ 'read' ],
          assigner: 'http://example.com/alice/profile#me',
          assignee: 'http://example.com/bob/profile#me',
          target: `${storage}foo`,
        }],
      };
      document = {
        '@context': [ LWS_CONTEXT_URI ],
        type: 'AccessGrant',
        storage,
        inbox: 'http://example.com/bob/inbox/',
        access: [ policy ],
      };
    });

    function expectInvalid(message: string): void {
      let error: unknown;
      try {
        parseAccessDocument(document, 'AccessGrant', storage);
      } catch (err: unknown) {
        error = err;
      }
      expect(BadRequestHttpError.isInstance(error)).toBe(true);
      expect((error as Error).message).toBe(`Invalid access document: ${message}`);
    }

    it('returns the document and the access it describes.', async(): Promise<void> => {
      const result = parseAccessDocument(document, 'AccessGrant', storage);
      expect(result.document).toBe(document);
      expect(result.rules).toEqual([{
        actions: policy.action,
        assignee: policy.assignee,
        targets: [{ path: `${storage}foo/`, recursive: false, type: 'Container', refinements: []}],
        constraints: policy.constraint,
      }]);
    });

    it('accepts minimal documents with LWS URIs as types.', async(): Promise<void> => {
      document = {
        '@context': LWS_CONTEXT_URI,
        type: `${LWS.namespace}AccessRequest`,
        storage,
        access: [{
          type: [ `${LWS.namespace}AccessPolicy` ],
          action: [ 'read' ],
          assignee: FOAF.Agent,
        }],
      };
      const result = parseAccessDocument(document, 'AccessRequest', storage);
      expect(result.document).toBe(document);
      expect(result.rules).toEqual([{ actions: [ 'read' ], assignee: FOAF.Agent, targets: [], constraints: []}]);
    });

    it('accepts all target types.', async(): Promise<void> => {
      for (const type of [ 'DataResource', 'StorageResource', LWS.Container ]) {
        policy.target.type = type;
        const { rules } = parseAccessDocument(document, 'AccessGrant', storage);
        expect(rules[0].targets[0].type).toBe(type.replace(LWS.namespace, ''));
      }
    });

    it('rejects documents that are not objects.', async(): Promise<void> => {
      document = [] as any;
      expectInvalid('the document needs to be a JSON object.');
    });

    it('rejects documents with the wrong context.', async(): Promise<void> => {
      document['@context'] = 'http://example.com/context';
      expectInvalid(`the @context needs to include ${LWS_CONTEXT_URI}.`);
    });

    it('rejects documents with the wrong type.', async(): Promise<void> => {
      document.type = 'AccessRequest';
      expectInvalid('the document needs the type AccessGrant.');
    });

    it('rejects documents with the wrong storage.', async(): Promise<void> => {
      document.storage = 'http://example.com/bob/';
      expectInvalid(`the storage needs to be ${storage}.`);
    });

    it('rejects documents with an invalid inbox.', async(): Promise<void> => {
      document.inbox = 'inbox';
      expectInvalid('the inbox needs to be a URI.');
    });

    it('rejects documents without access.', async(): Promise<void> => {
      document.access = [];
      expectInvalid('access needs to be a non-empty array.');
      document.access = policy;
      expectInvalid('access needs to be a non-empty array.');
    });

    it('rejects policies that are not objects.', async(): Promise<void> => {
      document.access = [ 'policy' ];
      expectInvalid('access needs to contain objects.');
    });

    it('interprets all other policies with the ODRL profile.', async(): Promise<void> => {
      document['@context'] = [ LWS_CONTEXT_URI, LWS_ODRL_CONTEXT_URI, { term: 'http://example.com/term' }];
      policy.type = 'Policy';
      expectInvalid('a policy needs the type Agreement.');
      policy.type = [ 'AccessPolicy' ];
      policy.profile = LWS_ODRL_PROFILE;
      expectInvalid('a policy needs the type Agreement.');

      document.access = [ odrlPolicy, policy ];
      policy.profile = LWS_ACCESS_PROFILE;
      expect(parseAccessDocument(document, 'AccessGrant', storage).rules).toEqual([
        {
          actions: [ 'read' ],
          assignee: 'http://example.com/bob/profile#me',
          targets: [{ path: `${storage}foo`, recursive: false, refinements: []}],
          constraints: [],
        },
        expect.objectContaining({ actions: policy.action }),
      ]);
    });

    it('requires different ODRL policies in requests.', async(): Promise<void> => {
      document['@context'] = [ LWS_CONTEXT_URI, LWS_ODRL_CONTEXT_URI ];
      document.type = 'AccessRequest';
      document.access = [ odrlPolicy ];
      expect((): unknown => parseAccessDocument(document, 'AccessRequest', storage))
        .toThrow('a policy needs the type Request.');
      odrlPolicy.type = 'Request';
      expect(parseAccessDocument(document, 'AccessRequest', storage).rules).toHaveLength(1);
    });

    it('requires the ODRL context for ODRL policies.', async(): Promise<void> => {
      document.access = [ odrlPolicy ];
      expectInvalid(`the @context needs to include ${LWS_ODRL_CONTEXT_URI}.`);
    });

    it('rejects policies with invalid actions.', async(): Promise<void> => {
      policy.action = 'read';
      expectInvalid('an access policy needs an array of actions.');
      policy.action = [];
      expectInvalid('an access policy needs an array of actions.');
      policy.action = [ 'read', 5 ];
      expectInvalid('an access policy needs an array of actions.');
      policy.action = [ 'read', 'control' ];
      expectInvalid('unsupported action control.');
      policy.action = [ 'toString' ];
      expectInvalid('unsupported action toString.');
    });

    it('rejects policies without an assignee URI.', async(): Promise<void> => {
      delete policy.assignee;
      expectInvalid('an access policy needs an assignee URI.');
    });

    it('rejects invalid targets.', async(): Promise<void> => {
      const message = 'a target needs to be an object with a type and an array of values.';
      policy.target = 'target';
      expectInvalid(message);
      policy.target = { type: [ 'Container' ], value: [ `${storage}foo/` ]};
      expectInvalid(message);
      policy.target = { type: 'Container', value: `${storage}foo/` };
      expectInvalid(message);
    });

    it('rejects unsupported target types.', async(): Promise<void> => {
      policy.target.type = 'Resource';
      expectInvalid('unsupported target type Resource.');
    });

    it('rejects targets outside the storage.', async(): Promise<void> => {
      policy.target.value.push('http://example.com/bob/');
      expectInvalid(`the target http://example.com/bob/ is not part of the storage ${storage}.`);
    });

    it('rejects constraints that are not an array.', async(): Promise<void> => {
      policy.constraint = {};
      expectInvalid('constraint needs to be an array.');
    });

    it('rejects invalid constraints.', async(): Promise<void> => {
      policy.constraint = [ 'constraint' ];
      expectInvalid('a constraint needs to be an object.');

      policy.constraint = [{ leftOperand: 'spatial', operator: 'eq', rightOperand: 'x' }];
      expectInvalid('unsupported constraint left operand "spatial".');
      policy.constraint = [{ operator: 'eq', rightOperand: 'x' }];
      expectInvalid('unsupported constraint left operand undefined.');

      policy.constraint = [{ leftOperand: 'client', operator: 'hasPart', rightOperand: 'x' }];
      expectInvalid('unsupported constraint operator "hasPart".');
      policy.constraint = [{ leftOperand: 'client', operator: 5, rightOperand: 'x' }];
      expectInvalid('unsupported constraint operator 5.');

      policy.constraint = [{ leftOperand: 'client', operator: 'eq' }];
      expectInvalid('a constraint needs a right operand.');
      policy.constraint = [{ leftOperand: 'client', operator: 'eq', rightOperand: null }];
      expectInvalid('a constraint needs a right operand.');
    });

    it('requires an array of strings for the set operators.', async(): Promise<void> => {
      policy.constraint = [{ leftOperand: 'type', operator: 'isAnyOf', rightOperand: 'x' }];
      expectInvalid('the isAnyOf operator needs an array of strings as right operand.');
      policy.constraint = [{ leftOperand: 'type', operator: 'isNoneOf', rightOperand: []}];
      expectInvalid('the isNoneOf operator needs an array of strings as right operand.');
    });

    it('requires a comparison operator and a date for dateTime constraints.', async(): Promise<void> => {
      const message = 'a dateTime constraint needs a comparison operator and a dateTime value.';
      policy.constraint = [{ leftOperand: 'dateTime', operator: 'isAnyOf', rightOperand: [ '2030-01-01' ]}];
      expectInvalid(message);
      policy.constraint = [{ leftOperand: 'dateTime', operator: 'gt', rightOperand: 'tomorrow' }];
      expectInvalid(message);
      policy.constraint = [{ leftOperand: 'dateTime', operator: 'gt', rightOperand: 5 }];
      expectInvalid(message);
    });
  });
});
