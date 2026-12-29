import { isJsonObject } from '../../util/JsonMergePatch';
import { isContainerPath } from '../../util/PathUtil';
import { ODRL, XSD } from '../../util/Vocabularies';
import type { AccessConstraint, AccessRule, AccessRuleTarget } from './AccessRuleUtil';
import {
  ACTIONS,
  DATE_OPERATORS,
  hasType,
  invalidAccessDocument,
  isAbsoluteUri,
  SET_OPERATORS,
  toArray,
} from './AccessRuleUtil';

/**
 * The JSON-LD context of the LWS ODRL Access Profile.
 */
export const LWS_ODRL_CONTEXT_URI = 'https://www.w3.org/ns/lws/odrl/v1';
/**
 * The identifier of the LWS ODRL Access Profile.
 */
export const LWS_ODRL_PROFILE = 'https://www.w3.org/TR/lws10-odrl-profile/';

/**
 * The left operands that can be used in constraints.
 */
export const CONSTRAINT_OPERANDS = [ 'client', 'purpose', 'dateTime' ];
/**
 * The left operands that can be used in refinements.
 */
export const REFINEMENT_OPERANDS = [ 'format', 'type' ];

const EQUALITY_OPERATORS = [ 'eq', 'neq' ];
const DATE_TIME = /^-?\d{4,}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/u;

function isDatatype(value: unknown, datatype: 'dateTime' | 'string'): boolean {
  return value === `xsd:${datatype}` || value === XSD[datatype];
}

/**
 * Converts a right operand to a string.
 *
 * LWS ODRL Access Profile, §Constraints: "A `rightOperand` value that is expressed as a JSON string is interpreted
 * as an `xsd:string` literal. A `rightOperand` value that is a URI MUST be expressed as a node object [...].
 * Any other `rightOperand` value MUST be expressed as a value object".
 */
function parseRightOperand(leftOperand: string, value: unknown): string {
  if (leftOperand === 'type' || leftOperand === 'purpose') {
    if (!isJsonObject(value) || !isAbsoluteUri(value.id)) {
      invalidAccessDocument(`the right operand of ${leftOperand} needs to be an object with a URI as id.`);
    }
    return value.id;
  }
  if (leftOperand === 'dateTime') {
    if (!isJsonObject(value) || !isDatatype(value.type, 'dateTime') || typeof value['@value'] !== 'string' ||
      !DATE_TIME.test(value['@value']) || Number.isNaN(Date.parse(value['@value']))) {
      invalidAccessDocument('the right operand of dateTime needs to be an object with an xsd:dateTime as @value.');
    }
    return value['@value'];
  }
  if (typeof value === 'string') {
    return value;
  }
  if (!isJsonObject(value) || typeof value['@value'] !== 'string' ||
    (value.type !== undefined && !isDatatype(value.type, 'string'))) {
    invalidAccessDocument(`the right operand of ${leftOperand} needs to be a string.`);
  }
  return value['@value'];
}

function parseConstraint(constraint: unknown, name: string, leftOperands: string[]): AccessConstraint {
  if (!isJsonObject(constraint)) {
    invalidAccessDocument(`a ${name} needs to be an object.`);
  }
  const { leftOperand, operator, rightOperand } = constraint;
  if (typeof leftOperand !== 'string' || !leftOperands.includes(leftOperand)) {
    invalidAccessDocument(`unsupported ${name} left operand ${JSON.stringify(leftOperand)}.`);
  }
  const operators = leftOperand === 'dateTime' ? DATE_OPERATORS : [ ...EQUALITY_OPERATORS, ...SET_OPERATORS ];
  if (typeof operator !== 'string' || !operators.includes(operator)) {
    invalidAccessDocument(`unsupported ${name} operator ${JSON.stringify(operator)} for ${leftOperand}.`);
  }
  if (!SET_OPERATORS.includes(operator)) {
    return { leftOperand, operator, rightOperand: parseRightOperand(leftOperand, rightOperand) };
  }
  const values = toArray(rightOperand);
  if (values.length === 0) {
    invalidAccessDocument(`the ${operator} operator needs at least one right operand.`);
  }
  return {
    leftOperand,
    operator,
    rightOperand: values.map((value): string => parseRightOperand(leftOperand, value)),
  };
}

function parseTarget(target: unknown, storage: string, actions: string[]): AccessRuleTarget {
  let path: unknown = target;
  let refinements: AccessConstraint[] = [];
  const recursive = isJsonObject(target);
  if (recursive) {
    if (!hasType(target.type, 'AssetCollection', ODRL.namespace)) {
      invalidAccessDocument('a target object needs the type AssetCollection.');
    }
    path = target.source;
    refinements = toArray(target.refinement)
      .map((refinement): AccessConstraint => parseConstraint(refinement, 'refinement', REFINEMENT_OPERANDS));
  }
  if (!isAbsoluteUri(path)) {
    invalidAccessDocument('a target needs to be a URI, or an asset collection with a URI as source.');
  }
  if (!path.startsWith(storage)) {
    invalidAccessDocument(`the target ${path} is not part of the storage ${storage}.`);
  }
  if (!isContainerPath(path) && (recursive || actions.includes('create'))) {
    invalidAccessDocument(`the target ${path} needs to be a container.`);
  }
  return { path, recursive, refinements };
}

function parsePermission(permission: unknown, isGrant: boolean, storage: string): AccessRule {
  if (!isJsonObject(permission)) {
    invalidAccessDocument('a permission needs to be an object.');
  }
  if (permission.duty !== undefined) {
    invalidAccessDocument('a permission can not have the property duty.');
  }
  const actions = toArray(permission.action);
  if (actions.length === 0) {
    invalidAccessDocument('a permission needs at least one action.');
  }
  for (const action of actions) {
    if (typeof action !== 'string' || !ACTIONS.includes(action)) {
      invalidAccessDocument(`unsupported action ${JSON.stringify(action)}.`);
    }
  }
  const { assignee, assigner } = permission;
  if (!isAbsoluteUri(assignee)) {
    invalidAccessDocument('a permission needs an assignee URI.');
  }
  // LWS ODRL Access Profile, §Assigner: "In an access grant, this property is REQUIRED on every permission"
  if ((isGrant || assigner !== undefined) && !isAbsoluteUri(assigner)) {
    invalidAccessDocument('the assigner of a permission needs to be a URI.');
  }
  const targets = toArray(permission.target);
  if (targets.length === 0) {
    invalidAccessDocument('a permission needs at least one target.');
  }
  return {
    actions: actions as string[],
    assignee,
    targets: targets.map((target): AccessRuleTarget => parseTarget(target, storage, actions as string[])),
    constraints: toArray(permission.constraint)
      .map((constraint): AccessConstraint => parseConstraint(constraint, 'constraint', CONSTRAINT_OPERANDS)),
  };
}

/**
 * Validates an ODRL policy of the LWS ODRL Access Profile, and converts its permissions to access rules.
 * Throws a 400 error if the policy is not valid, or if it limits the access in a way that is not supported.
 *
 * As JSON-LD makes no difference between them, a collection with one value can also be written as only that value.
 *
 * @param policy - The policy.
 * @param isGrant - If the policy is part of an access grant, and not of an access request.
 * @param storage - The storage the targets need to be in.
 */
export function parseOdrlPolicy(policy: Record<string, unknown>, isGrant: boolean, storage: string): AccessRule[] {
  const type = isGrant ? 'Agreement' : 'Request';
  if (!hasType(policy.type, type, ODRL.namespace)) {
    invalidAccessDocument(`a policy needs the type ${type}.`);
  }
  if (policy.profile !== LWS_ODRL_PROFILE) {
    invalidAccessDocument(`the profile of a policy needs to be ${LWS_ODRL_PROFILE}.`);
  }
  // ODRL Information Model, §2.1: "A Policy MUST have one `uid` property value (of type IRI) to identify the Policy".
  // This can be a relative IRI, as clients do not know the URL of the document before it is created.
  if (typeof policy.uid !== 'string' || !/^\S+$/u.test(policy.uid)) {
    invalidAccessDocument('a policy needs an IRI as uid.');
  }
  // Ignoring these would allow more than the policy intends
  for (const rule of [ 'prohibition', 'obligation' ]) {
    if (policy[rule] !== undefined) {
      invalidAccessDocument(`a policy can not have the property ${rule}.`);
    }
  }
  const permissions = toArray(policy.permission);
  if (permissions.length === 0) {
    invalidAccessDocument('a policy needs at least one permission.');
  }
  return permissions.map((permission): AccessRule => parsePermission(permission, isGrant, storage));
}
