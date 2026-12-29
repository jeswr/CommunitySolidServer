import type { AccessRule } from '../../../../src/authorization/lws/AccessRuleUtil';
import { LWS_ODRL_PROFILE, parseOdrlPolicy } from '../../../../src/authorization/lws/OdrlAccessProfileUtil';
import { BadRequestHttpError } from '../../../../src/util/errors/BadRequestHttpError';
import { FOAF, LWS, ODRL, XSD } from '../../../../src/util/Vocabularies';

describe('OdrlAccessProfileUtil', (): void => {
  const storage = 'http://example.com/alice/';
  const assigner = 'http://example.com/alice/profile#me';
  const assignee = 'http://example.com/bob/profile#me';
  const date = { '@value': '2030-01-01T00:00:00Z', type: 'xsd:dateTime' };
  let permission: Record<string, any>;
  let policy: Record<string, any>;

  beforeEach(async(): Promise<void> => {
    permission = { action: [ 'read' ], assigner, assignee, target: `${storage}foo` };
    policy = { type: [ 'Agreement' ], uid: 'urn:uuid:policy', profile: LWS_ODRL_PROFILE, permission: [ permission ]};
  });

  function parse(isGrant = true): AccessRule[] {
    return parseOdrlPolicy(policy, isGrant, storage);
  }

  function expectInvalid(message: string): void {
    expect(parse).toThrow(BadRequestHttpError);
    expect(parse).toThrow(`Invalid access document: ${message}`);
  }

  it('converts permissions to rules.', async(): Promise<void> => {
    permission.constraint = [
      { leftOperand: 'client', operator: 'eq', rightOperand: 'http://client.example/' },
      { leftOperand: 'purpose', operator: 'isAnyOf', rightOperand: [{ id: 'urn:purpose:a' }, { id: 'urn:purpose:b' }]},
      { leftOperand: 'dateTime', operator: 'lteq', rightOperand: date },
    ];
    policy.permission.push({
      action: [ 'read', 'create' ],
      assigner,
      assignee: FOAF.Agent,
      target: [
        `${storage}foo/`,
        {
          type: 'AssetCollection',
          source: `${storage}bar/`,
          refinement: [
            { leftOperand: 'format', operator: 'isAnyOf', rightOperand: [ 'image/png', 'image/jpeg' ]},
            { leftOperand: 'type', operator: 'neq', rightOperand: { id: LWS.Container }},
          ],
        },
      ],
    });
    expect(parse()).toEqual([
      {
        actions: [ 'read' ],
        assignee,
        targets: [{ path: `${storage}foo`, recursive: false, refinements: []}],
        constraints: [
          { leftOperand: 'client', operator: 'eq', rightOperand: 'http://client.example/' },
          { leftOperand: 'purpose', operator: 'isAnyOf', rightOperand: [ 'urn:purpose:a', 'urn:purpose:b' ]},
          { leftOperand: 'dateTime', operator: 'lteq', rightOperand: '2030-01-01T00:00:00Z' },
        ],
      },
      {
        actions: [ 'read', 'create' ],
        assignee: FOAF.Agent,
        targets: [
          { path: `${storage}foo/`, recursive: false, refinements: []},
          {
            path: `${storage}bar/`,
            recursive: true,
            refinements: [
              { leftOperand: 'format', operator: 'isAnyOf', rightOperand: [ 'image/png', 'image/jpeg' ]},
              { leftOperand: 'type', operator: 'neq', rightOperand: LWS.Container },
            ],
          },
        ],
        constraints: [],
      },
    ]);
  });

  it('accepts single values instead of arrays, and URIs as types.', async(): Promise<void> => {
    policy.type = ODRL.Agreement;
    policy.permission = permission;
    permission.action = 'read';
    permission.target = {
      type: [ ODRL.AssetCollection, 'http://example.com/Type' ],
      source: `${storage}foo/`,
      refinement: { leftOperand: 'format', operator: 'isAnyOf', rightOperand: 'text/plain' },
    };
    permission.constraint = { leftOperand: 'client', operator: 'eq', rightOperand: 'http://client.example/' };
    expect(parse()).toEqual([{
      actions: [ 'read' ],
      assignee,
      targets: [{
        path: `${storage}foo/`,
        recursive: true,
        refinements: [{ leftOperand: 'format', operator: 'isAnyOf', rightOperand: [ 'text/plain' ]}],
      }],
      constraints: [{ leftOperand: 'client', operator: 'eq', rightOperand: 'http://client.example/' }],
    }]);
  });

  it('requires the type that corresponds to the document.', async(): Promise<void> => {
    expect((): unknown => parse(false)).toThrow('a policy needs the type Request.');
    policy.type = [ 'Request' ];
    expect(parse(false)).toHaveLength(1);
    expectInvalid('a policy needs the type Agreement.');
  });

  it('requires the profile.', async(): Promise<void> => {
    policy.profile = `${LWS.namespace}AccessProfile`;
    expectInvalid(`the profile of a policy needs to be ${LWS_ODRL_PROFILE}.`);
    delete policy.profile;
    expectInvalid(`the profile of a policy needs to be ${LWS_ODRL_PROFILE}.`);
  });

  it('requires a uid, which can be relative.', async(): Promise<void> => {
    policy.uid = '#policy';
    expect(parse()).toHaveLength(1);
    policy.uid = '';
    expectInvalid('a policy needs an IRI as uid.');
    delete policy.uid;
    expectInvalid('a policy needs an IRI as uid.');
  });

  it('rejects policies that limit the permissions in an unsupported way.', async(): Promise<void> => {
    policy.prohibition = [];
    expectInvalid('a policy can not have the property prohibition.');
    delete policy.prohibition;
    policy.obligation = [];
    expectInvalid('a policy can not have the property obligation.');
    delete policy.obligation;
    permission.duty = [];
    expectInvalid('a permission can not have the property duty.');
  });

  it('requires permissions.', async(): Promise<void> => {
    policy.permission = [ 'permission' ];
    expectInvalid('a permission needs to be an object.');
    policy.permission = [];
    expectInvalid('a policy needs at least one permission.');
    delete policy.permission;
    expectInvalid('a policy needs at least one permission.');
  });

  it('requires supported actions.', async(): Promise<void> => {
    permission.action = [ 'read', 'use' ];
    expectInvalid('unsupported action "use".');
    permission.action = [ 5 ];
    expectInvalid('unsupported action 5.');
    permission.action = [{ toString: 1 }];
    expectInvalid('unsupported action {"toString":1}.');
    permission.action = [];
    expectInvalid('a permission needs at least one action.');
    delete permission.action;
    expectInvalid('a permission needs at least one action.');
  });

  it('requires an assignee.', async(): Promise<void> => {
    permission.assignee = [ assignee ];
    expectInvalid('a permission needs an assignee URI.');
    delete permission.assignee;
    expectInvalid('a permission needs an assignee URI.');
  });

  it('requires an assigner in grants only.', async(): Promise<void> => {
    delete permission.assigner;
    expectInvalid('the assigner of a permission needs to be a URI.');
    policy.type = [ 'Request' ];
    expect(parse(false)).toHaveLength(1);
    permission.assigner = 'alice';
    expect((): unknown => parse(false)).toThrow('the assigner of a permission needs to be a URI.');
  });

  it('requires valid targets.', async(): Promise<void> => {
    delete permission.target;
    expectInvalid('a permission needs at least one target.');
    permission.target = [];
    expectInvalid('a permission needs at least one target.');
    permission.target = 42;
    expectInvalid('a target needs to be a URI, or an asset collection with a URI as source.');
    permission.target = { type: 'AssetCollection' };
    expectInvalid('a target needs to be a URI, or an asset collection with a URI as source.');
    permission.target = { source: `${storage}foo/` };
    expectInvalid('a target object needs the type AssetCollection.');
    permission.target = 'http://example.com/bob/foo';
    expectInvalid(`the target http://example.com/bob/foo is not part of the storage ${storage}.`);
  });

  it('requires a container for collections and the create action.', async(): Promise<void> => {
    permission.target = { type: 'AssetCollection', source: `${storage}foo` };
    expectInvalid(`the target ${storage}foo needs to be a container.`);
    permission.target = `${storage}foo`;
    permission.action = [ 'read', 'create' ];
    expectInvalid(`the target ${storage}foo needs to be a container.`);
  });

  it('requires supported operands and operators.', async(): Promise<void> => {
    permission.constraint = [ 'constraint' ];
    expectInvalid('a constraint needs to be an object.');
    permission.constraint = [{ leftOperand: 'format', operator: 'eq', rightOperand: 'text/plain' }];
    expectInvalid('unsupported constraint left operand "format".');
    permission.constraint = [{ and: []}];
    expectInvalid('unsupported constraint left operand undefined.');
    permission.constraint = [{ leftOperand: 'client', rightOperand: 'urn:client' }];
    expectInvalid('unsupported constraint operator undefined for client.');
    permission.constraint = [{ leftOperand: 'client', operator: 'lt', rightOperand: 'urn:client' }];
    expectInvalid('unsupported constraint operator "lt" for client.');
    permission.constraint = [{ leftOperand: 'dateTime', operator: 'isAnyOf', rightOperand: [ date ]}];
    expectInvalid('unsupported constraint operator "isAnyOf" for dateTime.');
    permission.constraint = [{ leftOperand: 'client', operator: 'isAnyOf', rightOperand: []}];
    expectInvalid('the isAnyOf operator needs at least one right operand.');

    delete permission.constraint;
    permission.target = {
      type: 'AssetCollection',
      source: storage,
      refinement: [{ leftOperand: 'client', operator: 'eq', rightOperand: 'urn:client' }],
    };
    expectInvalid('unsupported refinement left operand "client".');
  });

  it('requires URIs to be objects with an id.', async(): Promise<void> => {
    for (const rightOperand of [ 'urn:purpose', { id: 'purpose' }, undefined ]) {
      permission.constraint = [{ leftOperand: 'purpose', operator: 'eq', rightOperand }];
      expectInvalid('the right operand of purpose needs to be an object with a URI as id.');
    }
  });

  it('requires dates to be typed values.', async(): Promise<void> => {
    permission.constraint = [{ leftOperand: 'dateTime', operator: 'gt', rightOperand: { ...date, type: XSD.dateTime }}];
    expect(parse()[0].constraints[0].rightOperand).toBe('2030-01-01T00:00:00Z');
    for (const rightOperand of [
      '2030-01-01T00:00:00Z',
      { '@value': '2030-01-01T00:00:00Z' },
      { ...date, '@value': 5 },
      { ...date, '@value': '1 January 2030' },
      { ...date, '@value': '2030-13-01T00:00:00Z' },
    ]) {
      permission.constraint = [{ leftOperand: 'dateTime', operator: 'gt', rightOperand }];
      expectInvalid('the right operand of dateTime needs to be an object with an xsd:dateTime as @value.');
    }
  });

  it('requires other values to be strings.', async(): Promise<void> => {
    for (const rightOperand of [{ '@value': 'urn:client' }, { '@value': 'urn:client', type: 'xsd:string' }]) {
      permission.constraint = [{ leftOperand: 'client', operator: 'eq', rightOperand }];
      expect(parse()[0].constraints[0].rightOperand).toBe('urn:client');
    }
    for (const rightOperand of [
      5,
      [ 'urn:client' ],
      { id: 'urn:client' },
      { '@value': 'urn:client', type: 'xsd:dateTime' },
    ]) {
      permission.constraint = [{ leftOperand: 'client', operator: 'eq', rightOperand }];
      expectInvalid('the right operand of client needs to be a string.');
    }
  });
});
