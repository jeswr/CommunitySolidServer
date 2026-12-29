import { createVocabulary } from 'rdf-vocabulary';

export const AS = createVocabulary(
  'https://www.w3.org/ns/activitystreams#',
  'object',
  'target',

  'Add',
  'Create',
  'Delete',
  'Remove',
  'Update',
);

export const AUTH = createVocabulary(
  'urn:solid:auth:',
  'userMode',
  'publicMode',
);

export const DC = createVocabulary(
  'http://purl.org/dc/terms/',
  'description',
  'format',
  'modified',
  'title',
);

export const FOAF = createVocabulary(
  'http://xmlns.com/foaf/0.1/',
  'Agent',
);

export const HH = createVocabulary(
  'http://www.w3.org/2011/http-headers#',
  'content-length',
  'etag',
);

export const HTTP = createVocabulary(
  'http://www.w3.org/2011/http#',
  'statusCodeNumber',
);

export const IANA = createVocabulary(
  'http://www.w3.org/ns/iana/media-types/',
);

export const JSON_LD = createVocabulary(
  'http://www.w3.org/ns/json-ld#',
  'context',
);

export const LDP = createVocabulary(
  'http://www.w3.org/ns/ldp#',
  'contains',
  'inbox',

  'BasicContainer',
  'Container',
  'Resource',
);

export const LWS = createVocabulary(
  'https://www.w3.org/ns/lws#',
  'items',
  'representations',
  'storage',
  'totalItems',

  'Container',
  'DataResource',
  'OpenIdProvider',
  'Storage',
  'StorageResource',
);

export const MA = createVocabulary(
  'http://www.w3.org/ns/ma-ont#',
  'format',
);

export const NOTIFY = createVocabulary(
  'http://www.w3.org/ns/solid/notifications#',
  'accept',
  'channelType',
  'endAt',
  'feature',
  'rate',
  'receiveFrom',
  'startAt',
  'state',
  'sender',
  'sendTo',
  'subscription',
  'topic',
  'webhookAuth',

  'WebhookChannel2023',
  'WebSocketChannel2023',
  'StreamingHTTPChannel2023',
);

export const ODRL = createVocabulary(
  'http://www.w3.org/ns/odrl/2/',
  'Agreement',
  'AssetCollection',
  'Request',
);

export const OIDC = createVocabulary(
  'http://www.w3.org/ns/solid/oidc#',
  'redirect_uris',
);

export const PIM = createVocabulary(
  'http://www.w3.org/ns/pim/space#',
  'Storage',
);

export const POSIX = createVocabulary(
  'http://www.w3.org/ns/posix/stat#',
  'mtime',
  'size',
);

export const RDF = createVocabulary(
  'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  'type',
);

export const RDFS = createVocabulary(
  'http://www.w3.org/2000/01/rdf-schema#',
  'label',
);

export const SCHEMA = createVocabulary(
  'http://schema.org/',
  'size',
);

export const SOLID = createVocabulary(
  'http://www.w3.org/ns/solid/terms#',
  'deletes',
  'inserts',
  'oidcIssuer',
  'oidcIssuerRegistrationToken',
  'oidcRegistration',
  'storageDescription',
  'where',

  'InsertDeletePatch',
);

export const SOLID_AS = createVocabulary(
  'urn:npm:solid:community-server:activity:',
  'activity',
);

export const SOLID_ERROR = createVocabulary(
  'urn:npm:solid:community-server:error:',
  'disallowedMethod',
  // Boolean value used to indicate that no response body should be returned for this error
  'emptyBody',
  // The OAuth 2.0 error code of a failed bearer token validation, as used in the WWW-Authenticate header
  'bearerError',
  'errorCode',
  'errorResponse',
  'stack',
  'target',
  // A resource, other than the target, whose storage the client needs an access token for.
  // Used when the target is a server-wide service outside every storage, such as the LWS subscription endpoint.
  'authorizationTarget',
);

// Used to pass parameters to error templates
export const SOLID_ERROR_TERM = createVocabulary(
  'urn:npm:solid:community-server:error-term:',
  // Identifier of the resource responsible for the error
  'path',
);

export const SOLID_HTTP = createVocabulary(
  'urn:npm:solid:community-server:http:',
  'accountCookie',
  // When the above cookie expires, expects an ISO date string
  'accountCookieExpiration',
  // Set to `infinity` when the request has a `Depth: infinity` header
  'depth',
  // Unit, start, and end are used for range headers
  'end',
  'location',
  'start',
  'slug',
  'unit',
);

export const SOLID_META = createVocabulary(
  'urn:npm:solid:community-server:meta:',
  // This identifier is used as graph for all metadata that is generated on the fly and should not be stored
  'ResponseMetadata',
  // Used to identify description resources, which are a specific kind of resource
  'DescriptionResource',
  // This is used to identify templates that can be used for the representation of a resource
  'template',
  // This is used to store Content-Type Parameters
  'contentTypeParameter',
  'value',
  // This is used to indicate whether metadata should be preserved or not during a PUT operation
  'preserve',
  // These predicates are used to describe the requested access in case of an unauthorized request
  'requestedAccess',
  'accessTarget',
  'accessMode',
);

export const VANN = createVocabulary(
  'http://purl.org/vocab/vann/',
  'preferredNamespacePrefix',
);

export const VCARD = createVocabulary(
  'http://www.w3.org/2006/vcard/ns#',
  'hasMember',
);

export const XSD = createVocabulary(
  'http://www.w3.org/2001/XMLSchema#',
  'dateTime',
  'duration',
  'integer',
  'long',
  'string',
);

// Alias for commonly used types
export const CONTENT_LENGTH = HH['content-length'];
export const CONTENT_LENGTH_TERM = HH.terms['content-length'];
export const CONTENT_TYPE = MA.format;
export const CONTENT_TYPE_TERM = MA.terms.format;
export const PREFERRED_PREFIX = VANN.preferredNamespacePrefix;
export const PREFERRED_PREFIX_TERM = VANN.terms.preferredNamespacePrefix;
