// Well-known content types
export const APPLICATION_JSON = 'application/json';
export const APPLICATION_JSON_PATCH_JSON = 'application/json-patch+json';
export const APPLICATION_LD_JSON = 'application/ld+json';
/**
 * JSON-LD that conforms to the LWS profile.
 */
export const APPLICATION_LD_JSON_LWS = 'application/ld+json; profile="https://www.w3.org/ns/lws/v1"';
export const APPLICATION_LINKSET_JSON = 'application/linkset+json';
export const APPLICATION_CID = 'application/cid';
export const APPLICATION_LWS_CID = 'application/lws+cid';
export const APPLICATION_LWS_JSON = 'application/lws+json';
export const APPLICATION_PROBLEM_JSON = 'application/problem+json';
export const APPLICATION_MERGE_PATCH_JSON = 'application/merge-patch+json';
export const APPLICATION_OCTET_STREAM = 'application/octet-stream';
export const APPLICATION_SPARQL_UPDATE = 'application/sparql-update';
export const APPLICATION_X_WWW_FORM_URLENCODED = 'application/x-www-form-urlencoded';
export const TEXT_HTML = 'text/html';
export const TEXT_MARKDOWN = 'text/markdown';
export const TEXT_N3 = 'text/n3';
export const TEXT_TURTLE = 'text/turtle';

// Internal content types (not exposed over HTTP)
export const INTERNAL_ALL = 'internal/*';
export const INTERNAL_QUADS = 'internal/quads';
export const INTERNAL_ERROR = 'internal/error';

export const DEFAULT_CUSTOM_TYPES = {
  acl: TEXT_TURTLE,
  acr: TEXT_TURTLE,
  meta: TEXT_TURTLE,
};
