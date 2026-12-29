import { BadRequestHttpError } from '../../util/errors/BadRequestHttpError';
import { isContainerPath } from '../../util/PathUtil';
import { LWS } from '../../util/Vocabularies';

/**
 * A constraint or refinement of an access policy, based on the ODRL constraint model.
 */
export interface AccessConstraint {
  leftOperand: string;
  operator: string;
  rightOperand: unknown;
}

/**
 * The resources an {@link AccessRule} applies to.
 */
export interface AccessRuleTarget {
  /**
   * The URL of the resource.
   */
  path: string;
  /**
   * If the target also covers all resources that are contained in the resource, directly or indirectly.
   */
  recursive: boolean;
  /**
   * The LWS type the resource needs to have: `Container`, `DataResource`, or `StorageResource`.
   * Any type is allowed if this is undefined.
   */
  type?: string;
  /**
   * The conditions every covered resource needs to satisfy.
   */
  refinements: AccessConstraint[];
}

/**
 * The access an LWS access request or access grant describes, independent of its access profile.
 * The right operands of all constraints are strings or arrays of strings.
 */
export interface AccessRule {
  actions: string[];
  assignee: string;
  targets: AccessRuleTarget[];
  constraints: AccessConstraint[];
}

/**
 * The actions that can be granted.
 */
export const ACTIONS = [ 'read', 'modify', 'create', 'delete' ];

/**
 * The operators that compare with a set of values.
 */
export const SET_OPERATORS = [ 'isAnyOf', 'isAllOf', 'isNoneOf' ];
/**
 * The operators that can be used to compare dates.
 */
export const DATE_OPERATORS = [ 'eq', 'neq', 'lt', 'lteq', 'gt', 'gteq' ];

const ABSOLUTE_URI = /^[a-z][\w+.-]*:\S+$/iu;

/**
 * Returns the values of a property that can be a single value or an array.
 */
export function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [ value ];
}

/**
 * Checks whether the given type value contains the given term,
 * either as a term or as a URI in the given namespace, which is the LWS namespace by default.
 */
export function hasType(value: unknown, term: string, namespace: string = LWS.namespace): boolean {
  return toArray(value).some((type): boolean => type === term || type === `${namespace}${term}`);
}

/**
 * Checks whether the given value is an absolute URI.
 */
export function isAbsoluteUri(value: unknown): value is string {
  return typeof value === 'string' && ABSOLUTE_URI.test(value);
}

/**
 * Throws the error for access documents that are not valid.
 */
export function invalidAccessDocument(message: string): never {
  throw new BadRequestHttpError(`Invalid access document: ${message}`);
}

/**
 * Determines whether the target covers the resource with the given path, ignoring the refinements.
 */
export function coversResource(target: AccessRuleTarget, path: string): boolean {
  if (path !== target.path && !(target.recursive && isContainerPath(target.path) && path.startsWith(target.path))) {
    return false;
  }
  return target.type === undefined || target.type === 'StorageResource' ||
    target.type === (isContainerPath(path) ? 'Container' : 'DataResource');
}

/**
 * The context in which the constraints of an access policy are evaluated.
 */
export interface ConstraintContext {
  /**
   * The client identifier of the request.
   */
  client?: string;
  /**
   * The current time.
   */
  now: Date;
  /**
   * Returns the media type of the target resource, if known.
   */
  getFormat: () => Promise<string | undefined>;
  /**
   * Returns the type URIs of the target resource.
   */
  getTypes: () => Promise<string[]>;
}

function compare(operator: string, actual: string[], expected: unknown): boolean {
  const values = toArray(expected as string | string[]);
  switch (operator) {
    case 'eq':
    case 'isAnyOf':
      return actual.some((value): boolean => values.includes(value));
    case 'isAllOf':
      return values.every((value): boolean => actual.includes(value));
    case 'neq':
    case 'isNoneOf':
      return !actual.some((value): boolean => values.includes(value));
    default:
      return false;
  }
}

function compareDates(operator: string, actual: Date, expected: string): boolean {
  const difference = actual.getTime() - Date.parse(expected);
  switch (operator) {
    case 'lt':
      return difference < 0;
    case 'lteq':
      return difference <= 0;
    case 'gt':
      return difference > 0;
    case 'gteq':
      return difference >= 0;
    case 'eq':
      return difference === 0;
    default:
      return difference !== 0;
  }
}

/**
 * Evaluates a single constraint.
 *
 * Purpose constraints are always considered to be satisfied:
 * the purpose is a statement of intent by the requesting agent which the server can not verify.
 */
export async function isConstraintSatisfied(constraint: AccessConstraint, context: ConstraintContext):
Promise<boolean> {
  const { leftOperand, operator, rightOperand } = constraint;
  switch (leftOperand) {
    case 'client':
      return compare(operator, context.client ? [ context.client ] : [], rightOperand);
    case 'format': {
      const format = await context.getFormat();
      return compare(operator, format ? [ format ] : [], rightOperand);
    }
    case 'type':
      return compare(operator, await context.getTypes(), rightOperand);
    case 'dateTime':
      return compareDates(operator, context.now, rightOperand as string);
    case 'purpose':
      return true;
    default:
      return false;
  }
}

/**
 * Evaluates the constraints or refinements of an access policy. All of them need to be satisfied.
 */
export async function areConstraintsSatisfied(constraints: AccessConstraint[], context: ConstraintContext):
Promise<boolean> {
  for (const constraint of constraints) {
    if (!await isConstraintSatisfied(constraint, context)) {
      return false;
    }
  }
  return true;
}
