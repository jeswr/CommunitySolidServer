import { isJsonObject } from '../../util/JsonMergePatch';
import { FOAF, LWS } from '../../util/Vocabularies';
import type { AccessConstraint, AccessRule, AccessRuleTarget } from './AccessRuleUtil';
import {
  ACTIONS,
  DATE_OPERATORS,
  hasType,
  invalidAccessDocument,
  isAbsoluteUri,
  toArray,
} from './AccessRuleUtil';
import { LWS_ODRL_CONTEXT_URI, parseOdrlPolicy } from './OdrlAccessProfileUtil';

/**
 * The JSON-LD context of LWS documents.
 */
export const LWS_CONTEXT_URI = 'https://www.w3.org/ns/lws/v1';
/**
 * The identifier of the LWS Access Profile, which was used by the drafts before 15 December 2026.
 */
export const LWS_ACCESS_PROFILE = `${LWS.namespace}AccessProfile`;

/**
 * The type of an LWS access document.
 */
export type AccessDocumentType = 'AccessGrant' | 'AccessRequest';

/**
 * An LWS access request or access grant.
 */
export interface AccessDocument {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  '@context': unknown;
  type: string | string[];
  storage: string;
  inbox?: string;
  access: Record<string, unknown>[];
  [key: string]: unknown;
}

/**
 * An LWS access request or access grant, together with the access it describes.
 */
export interface ParsedAccessDocument {
  document: AccessDocument;
  rules: AccessRule[];
}

/**
 * The left operands of the LWS Access Profile.
 */
export const LEFT_OPERANDS = [ 'client', 'format', 'type', 'purpose', 'dateTime' ];

/**
 * The constraint operators of the LWS Access Profile.
 */
export const OPERATORS = [ 'eq', 'neq', 'isAnyOf', 'isNoneOf', 'lt', 'lteq', 'gt', 'gteq' ];

/**
 * The URI used as assignee to grant access to everyone.
 */
export const PUBLIC_ASSIGNEE = FOAF.Agent;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every((entry): boolean => typeof entry === 'string');
}

/**
 * Validates a constraint of the LWS Access Profile.
 */
function parseConstraint(constraint: unknown): AccessConstraint {
  if (!isJsonObject(constraint)) {
    invalidAccessDocument('a constraint needs to be an object.');
  }
  const { leftOperand, operator, rightOperand } = constraint;
  if (typeof leftOperand !== 'string' || !LEFT_OPERANDS.includes(leftOperand)) {
    invalidAccessDocument(`unsupported constraint left operand ${JSON.stringify(leftOperand)}.`);
  }
  if (typeof operator !== 'string' || !OPERATORS.includes(operator)) {
    invalidAccessDocument(`unsupported constraint operator ${JSON.stringify(operator)}.`);
  }
  if (rightOperand === undefined || rightOperand === null) {
    invalidAccessDocument('a constraint needs a right operand.');
  }
  if ((operator === 'isAnyOf' || operator === 'isNoneOf') && !isStringArray(rightOperand)) {
    invalidAccessDocument(`the ${operator} operator needs an array of strings as right operand.`);
  }
  const isDate = typeof rightOperand === 'string' && !Number.isNaN(Date.parse(rightOperand));
  if (leftOperand === 'dateTime' && (!DATE_OPERATORS.includes(operator) || !isDate)) {
    invalidAccessDocument('a dateTime constraint needs a comparison operator and a dateTime value.');
  }
  return { leftOperand, operator, rightOperand };
}

/**
 * Validates the target of a policy of the LWS Access Profile.
 */
function parseTargets(target: unknown, storage: string): AccessRuleTarget[] {
  if (target === undefined) {
    return [];
  }
  if (!isJsonObject(target) || typeof target.type !== 'string' || !isStringArray(target.value)) {
    invalidAccessDocument('a target needs to be an object with a type and an array of values.');
  }
  const type = [ 'DataResource', 'Container', 'StorageResource' ].find((term): boolean => hasType(target.type, term));
  if (!type) {
    invalidAccessDocument(`unsupported target type ${target.type}.`);
  }
  return target.value.map((path): AccessRuleTarget => {
    if (!path.startsWith(storage)) {
      invalidAccessDocument(`the target ${path} is not part of the storage ${storage}.`);
    }
    return { path, recursive: false, type, refinements: []};
  });
}

/**
 * Validates an access policy of the LWS Access Profile, and converts it to an access rule.
 */
function parseAccessPolicy(policy: Record<string, unknown>, storage: string): AccessRule {
  if (!isStringArray(policy.action)) {
    invalidAccessDocument('an access policy needs an array of actions.');
  }
  for (const action of policy.action) {
    if (!ACTIONS.includes(action)) {
      invalidAccessDocument(`unsupported action ${action}.`);
    }
  }
  if (!isAbsoluteUri(policy.assignee)) {
    invalidAccessDocument('an access policy needs an assignee URI.');
  }
  const targets = parseTargets(policy.target, storage);
  if (policy.constraint !== undefined && !Array.isArray(policy.constraint)) {
    invalidAccessDocument('constraint needs to be an array.');
  }
  const constraints = toArray(policy.constraint).map(parseConstraint);
  return { actions: policy.action, assignee: policy.assignee, targets, constraints };
}

/**
 * Validates an LWS access request or access grant, and determines the access it describes.
 * Throws a 400 error if the document is not valid.
 *
 * Policies need to use the LWS ODRL Access Profile.
 * Policies with the type `AccessPolicy` that do not name another profile
 * are interpreted with the LWS Access Profile of earlier drafts.
 *
 * @param document - The parsed JSON document.
 * @param type - The type the document needs to have: `AccessRequest` or `AccessGrant`.
 * @param storage - The storage the document needs to be scoped to.
 */
export function parseAccessDocument(document: unknown, type: AccessDocumentType, storage: string):
ParsedAccessDocument {
  if (!isJsonObject(document)) {
    invalidAccessDocument('the document needs to be a JSON object.');
  }
  const contexts = toArray(document['@context']);
  if (!contexts.includes(LWS_CONTEXT_URI)) {
    invalidAccessDocument(`the @context needs to include ${LWS_CONTEXT_URI}.`);
  }
  if (!hasType(document.type, type)) {
    invalidAccessDocument(`the document needs the type ${type}.`);
  }
  if (document.storage !== storage) {
    invalidAccessDocument(`the storage needs to be ${storage}.`);
  }
  if (document.inbox !== undefined && !isAbsoluteUri(document.inbox)) {
    invalidAccessDocument('the inbox needs to be a URI.');
  }
  if (!Array.isArray(document.access) || document.access.length === 0) {
    invalidAccessDocument('access needs to be a non-empty array.');
  }
  const rules = document.access.flatMap((policy: unknown): AccessRule[] => {
    if (!isJsonObject(policy)) {
      invalidAccessDocument('access needs to contain objects.');
    }
    if ([ undefined, LWS_ACCESS_PROFILE ].includes(policy.profile as string) && hasType(policy.type, 'AccessPolicy')) {
      return [ parseAccessPolicy(policy, storage) ];
    }
    if (!contexts.includes(LWS_ODRL_CONTEXT_URI)) {
      invalidAccessDocument(`the @context needs to include ${LWS_ODRL_CONTEXT_URI}.`);
    }
    return parseOdrlPolicy(policy, type === 'AccessGrant', storage);
  });
  return { document: document as AccessDocument, rules };
}
