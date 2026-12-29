# Linked Web Storage

The server can be configured to serve the [Linked Web Storage](https://w3c.github.io/lws-protocol/lws10-core/) (LWS)
protocol, a W3C draft that builds on the ideas of the Solid Protocol.
The implementation follows the LWS drafts of 18 December 2026.
Clients of earlier drafts can keep using the `application/lws+json` and `application/lws+cid` media types,
and access requests and grants in the LWS Access Profile.
As LWS is still a draft, the behaviour described here may change along with the specification.

## Configurations

There are four configurations that enable LWS.
All of them store data on disk and allow the creation of accounts and pods, just like `file.json`.

| Configuration        | Protocols    | Authorization |
|----------------------|--------------|---------------|
| `lws.json`           | LWS          | WAC           |
| `lws-acp.json`       | LWS          | ACP           |
| `solid-lws.json`     | Solid + LWS  | WAC           |
| `solid-lws-acp.json` | Solid + LWS  | ACP           |

For example, to start an LWS server on port 3000 that stores its data in the `data` folder:

```shell
npx @solid/community-server -c @css:config/lws.json -f data/
```

Every pod is an LWS storage. In the dual configurations, Solid and LWS clients can work with the same pods.

## Storages and discovery

The URI of a storage is the URI of the root container of the pod.
Every response contains a `Link` header with relation `https://www.w3.org/ns/lws#storage` pointing to the storage.

A `GET` request to the storage URI with an `Accept` header that prefers `application/cid`,
or without an `Accept` header, returns the storage description.
Other requests return the root container.
In the LWS-only configurations, a request that only accepts `*/*` also receives the storage description;
in the dual configurations it receives the root container, as Solid clients expect.
The storage description is public, so clients can discover the services of a storage without credentials.

## Containers and resources

Containers are represented in the LWS profile:
`application/ld+json; profile="https://www.w3.org/ns/lws/v1"`.
In the LWS-only configurations, `application/ld+json` without that profile and `application/json`
return the same document.
In the dual configurations, `application/ld+json` without the profile keeps returning the LDP representation
that Solid clients expect.
In both, the profile can also be requested for `text/turtle`, `application/n-triples`, `application/trig`,
and `application/n-quads`.
The response then encodes the same RDF as the JSON-LD document,
and its `Content-Type` contains the same `profile` parameter.
The `representations` of a contained data resource describe the representation as it is stored.

Containers can be created with a `POST` or `PUT` request
that has a `Link: <https://www.w3.org/ns/lws#Container>; rel="type"` header,
next to the LDP container types.

Responses contain the `up`, `type`, and `linkset` links required by LWS,
and successful modifications return `204 No Content`.
JSON resources can be modified with [JSON Patch](https://www.rfc-editor.org/rfc/rfc6902)
and [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7386) requests.

## Linksets

The metadata of a resource is exposed as a [linkset](https://www.rfc-editor.org/rfc/rfc9264),
linked from the resource with `rel="linkset"`.
This is the same resource as the [description resource](metadata.md) of the resource,
which can be requested as `application/linkset+json`,
and modified with a JSON Patch or JSON Merge Patch request on that linkset.
JSON Patch paths refer to positions in the linkset as it is returned by a `GET` request.
Every linkset has exactly one `linkset`, `describedby`, and `https://www.w3.org/ns/lws#storage` link.
A patch that changes, adds, or removes one of those links, the `up` link, or the LWS type of the resource
is rejected with a 409 response. This includes a JSON Merge Patch that leaves them out.
As the `up` link can not be changed, resources can not be moved,
and the storage description has no `MoveResource` capability.

All links in a linkset are also `Link` headers of the resource,
up to a total length of 8192 characters for the links added by clients.
`Link` headers of a `POST` request are added to the linkset of the new resource.
A `PUT` request only replaces the content of a resource and never changes its linkset.

## Authorization

The server contains an LWS authorization server.
Its metadata can be found at `/.well-known/lws-configuration`.
A `401` response contains a `WWW-Authenticate` header with a `resource_metadata` parameter
pointing to the [protected resource metadata](https://www.rfc-editor.org/rfc/rfc9728) of the requested resource,
which is served under `/.well-known/oauth-protected-resource`.
The `realm` parameter identifies the storage of the requested resource, which is the audience of its access tokens.
Services that are not part of a storage, such as the subscription endpoint for notifications, are their own realm.
For clients of earlier drafts, the challenge also has an `as_uri` parameter pointing to the authorization server.

Clients obtain an access token by exchanging an authentication credential at the token endpoint
using [OAuth 2.0 Token Exchange](https://www.rfc-editor.org/rfc/rfc8693),
with the URI of the requested resource as `resource` parameter.
The following authentication suites are supported:

* Self-signed `did:key` credentials (`urn:ietf:params:oauth:token-type:jwt`).
* Self-issued credentials of agents with an HTTPS identifier,
  whose controlled identifier document contains the verification key (`urn:ietf:params:oauth:token-type:jwt`).
* OpenID Connect ID tokens (`urn:ietf:params:oauth:token-type:id_token`).
  The controlled identifier document of the subject needs to contain an `https://www.w3.org/ns/lws#OpenIdProvider` service
  pointing to the issuer.
  WebIDs with a `solid:oidcIssuer` triple are also accepted,
  so the accounts of the identity provider of this server, and of other Solid identity providers, can be used.

The `client_id` of an access token is the client identifier of the credential.
Client identifiers that are not URIs, such as those of dynamically registered OpenID Connect clients,
are put in the fragment of the issuer URI, for example `https://idp.example/#abc123`.

The audience of an ID token has to include the client.
A regular ID token has no other audience, so anyone who obtains it,
such as a malicious authorization server the client was sent to, can exchange it.
The server therefore checks who presents a token where it can:

* An ID token with a `cnf` claim is only exchanged if the token request has a valid
  [DPoP](https://www.rfc-editor.org/rfc/rfc9449) proof signed with the key in that claim.
  The issued access token is still a `Bearer` token.
* With `"requireRestrictedTokens": true` on the `OidcSubjectTokenVerifier`
  in `config/identity/lws/default.json`, other ID tokens are only accepted
  if their audience includes the authorization server.
  This is off by default, as most identity providers, including the one of this server,
  can not add the authorization server to the audience of their ID tokens.

The resulting access tokens are presented as `Bearer` tokens.
The agent in the access token is used as the WebID in WAC and ACP policies,
so access can be granted to a `did:key` identifier the same way as to a WebID.

In the dual configurations, Solid-OIDC DPoP and Bearer tokens are also accepted.
Bearer tokens that have a `webid` claim are treated as Solid-OIDC tokens.

## Pagination

Container listings with more than 1000 members are split into pages.
Every page has `first` and `last` links, and `prev` and `next` links where applicable.
The page URIs have a `page` query parameter, but clients should only follow the links.
The `items` of a page only contain the members on that page, while `totalItems` is the number of all members.
The page size can be changed with the `options_pageSize` parameter of the `ContainerToLwsJsonConverter`
in `config/util/representation-conversion/converters/lws-container.json`.

## Recursive deletes

A `DELETE` request with a `Depth: infinity` header deletes a container together with all resources in it.
This requires the `delete` permission on all those resources.
The deletion is not atomic: if a resource can not be deleted, the resources deleted before it stay deleted.

## Errors

Errors are described with [problem details](https://www.rfc-editor.org/rfc/rfc9457) (`application/problem+json`),
unless the client prefers another media type the error can be converted to, such as HTML.
In the dual configurations, errors can also be requested in RDF media types such as Turtle.

## Access requests and grants

Every storage has an access request container at `.lws/requests/`
and an access grant container at `.lws/grants/`, relative to the storage URI,
as described in [LWS Access Requests and Grants](https://w3c.github.io/lws-protocol/lws10-access/).
Both are advertised in the storage description with the profiles they support.
The containers are created when the first request for a resource in the storage arrives.

* Any authenticated agent can create an access request by posting it to the access request container.
  The `assignee` of an access request can read it, and cancel it by deleting it.
* Access grants are created by posting them to the access grant container.
  They grant access next to the WAC or ACP policies, so a grant can only add permissions.
  Deleting a grant revokes it.
* The containers themselves are protected by the WAC or ACP policies of the storage,
  so by default only the owner of the storage can list the requests and create grants.
  Make sure the policies of the `.lws/` container do not give other agents access to these containers.

The posted documents are validated,
and can not be modified afterwards: only `GET`, `HEAD`, and `DELETE` are allowed on them.

The policies in a document need to use the
[LWS ODRL Access Profile](https://w3c.github.io/lws-protocol/lws10-odrl-profile/).
The permissions of a grant are interpreted as follows:

* The `assignee` is compared with the WebID or other identifier of the agent.
  `http://xmlns.com/foaf/0.1/Agent` grants access to everyone, including unauthenticated agents.
* A `target` that is a URI only covers that resource, also if it is a container.
  A target with the type `AssetCollection` covers its `source` container and everything in it,
  as far as those resources satisfy all refinements.
  `format` refinements are compared with the media type of a resource,
  and `type` refinements with the types in its `Link` headers.
  Agents that can modify the metadata of a resource can change those types,
  so do not rely on `type` refinements for agents that have such access.
* Grants never apply to the `.lws/` container and its contents,
  also if they cover the entire storage, as agents could otherwise extend their own access.
* The `read`, `modify`, and `delete` actions allow reading, modifying, and deleting existing resources.
  The `create` action allows creating resources directly in the containers the target covers.
  Refinements are then evaluated on the new resource, using the headers of the request.
  As in the rest of the server, JSON Patch and JSON Merge Patch requests also require `read`,
  and so does deleting a container.
* All constraints need to be satisfied: `client` is compared with the client identifier of the request,
  and `dateTime` with the current time.
  `purpose` constraints are always considered to be satisfied,
  as the server can not verify the purpose of a request.
* Policies with a `prohibition` or `obligation`, and permissions with a `duty`, are rejected,
  as ignoring those would grant more than intended.

Policies in the LWS Access Profile of earlier drafts, which have the type `AccessPolicy`, are still supported.
Their targets are never recursive, and their `format` and `type` constraints are evaluated on the target.

When a grant with an `inbox` is created, a notification is sent to that inbox.
The grants are cached in memory, so this feature does not work on a server with multiple worker threads.

## Notifications

The server supports the [LWS Webhook notification suite](https://w3c.github.io/lws-protocol/lws10-notifications-webhook/).
Its subscription endpoint is `/.notifications/lws/`, which is advertised in the storage description.

* A `POST` request with a `WebhookSubscription` creates a subscription,
  if the subscriber can read all resources in its `topic` array.
  The endpoint is not part of a storage, so it accepts access tokens issued for any storage of the server,
  and topics need to be in the storage of the token.
  If an anonymous request can not read a topic, the 401 response challenges with the protected resource metadata
  of the endpoint itself, as RFC 9728 requires, and its `storage` link points to the storage of the topic,
  for which the client then gets an access token.
  Subscriptions to a container also cover all resources contained in it, recursively.
* A `GET` request on the endpoint lists the subscriptions of the authenticated subscriber,
  and a subscription can be read and deleted by its subscriber.
  A request on a subscription without an access token gets the same kind of 401 challenge,
  and a request by another agent gets a 404.
* Notifications about creating, updating, and deleting resources are sent to the `inbox` of the subscription,
  but only if the subscriber can still read the resource when the change happens.
  The notifications do not contain the agent that made the change.
* Notifications are signed with [HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421).
  The key is in the `verificationMethod` of the storage description.
* Deliveries that fail with a `5xx` response or a network error are tried again twice.
  Subscriptions are removed after 5 failed deliveries in a row, or when the inbox answers with `410 Gone`.

Like the access grants, the subscriptions are cached in memory,
so this feature does not work on a server with multiple worker threads.
The Solid notification channels remain available next to the LWS notifications.

## Not supported

The following parts of LWS are not supported yet:

* Notifications to the storage controller when an access request is created,
  as LWS does not define how the inbox of the storage controller is found.
* The SAML authentication suite.
