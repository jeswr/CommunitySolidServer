# LWS conformance: 98 of 291 passed

December drafts, first pass. Server `ed404e97f`, Touchstone `3fe0f29c6`, 2026-12-27T22:42Z.

- Passed: 98
- Failed: 48
- Could not tell: 11
- Does not apply: 134
- MUST tests not met: 51

| Level | Test | Outcome |
|---|---|---|
| MUST | `access/manifest#access-grant-endpoint-is-container` | cantTell |
| MUST | `access/odrl/manifest#access-grant-authenticated-agent` | cantTell |
| MUST | `access/odrl/manifest#getContainer-public-read` | cantTell |
| MUST | `access/odrl/manifest#readDataResource-public-read` | cantTell |
| MUST | `auth/cid/manifest#authn-cid-alg-none` | failed |
| MUST | `auth/cid/manifest#authn-cid-bad-signature` | failed |
| MUST | `auth/cid/manifest#authn-cid-claims-mismatch` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-alg-none` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-audience-excludes-as` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-claims-mismatch` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-expired` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-hmac-public-key` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-invalid-signature` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-missing-client-id` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-missing-exp` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-missing-iat` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-missing-issuer` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-missing-subject` | failed |
| MUST | `auth/cid/manifest#authn-cid-didkey-valid-credential` | failed |
| MUST | `auth/cid/manifest#authn-cid-document-id-mismatch` | failed |
| MUST | `auth/cid/manifest#authn-cid-expired` | failed |
| MUST | `auth/cid/manifest#authn-cid-foreign-controller` | failed |
| MUST | `auth/cid/manifest#authn-cid-hmac-public-key` | failed |
| MUST | `auth/cid/manifest#authn-cid-key-not-for-authentication` | failed |
| MUST | `auth/cid/manifest#authn-cid-key-revoked` | failed |
| MUST | `auth/cid/manifest#authn-cid-unknown-kid` | failed |
| MUST | `auth/oidc/manifest#authn-oidc-alg-none` | failed |
| MUST | `auth/oidc/manifest#authn-oidc-audience-excludes-client` | failed |
| MUST | `auth/oidc/manifest#authn-oidc-bad-signature` | failed |
| MUST | `auth/oidc/manifest#authn-oidc-expired-id-token` | failed |
| MUST | `auth/oidc/manifest#authn-oidc-hmac-public-key` | failed |
| MUST | `auth/oidc/manifest#authn-oidc-missing-azp` | failed |
| MUST | `auth/oidc/manifest#authn-oidc-untrusted-issuer` | failed |
| MUST | `core/containers#contained-resource-format` | failed |
| MUST | `core/containers#contained-resource-format-after-replace` | failed |
| MUST | `core/containers#container-lws-profile-turtle` | failed |
| MUST | `core/containers#delete-container-recursive-needs-every-member` | cantTell |
| MUST | `core/containers#getContainer-containmentIntegrity` | failed |
| MUST | `core/discovery#discovery-storage-description` | failed |
| MUST | `core/discovery#discovery-storage-description-default-media-type` | failed |
| MUST | `core/discovery#discovery-storage-description-ids-are-uris` | failed |
| MUST | `core/discovery#discovery-storage-root-conforms-to` | failed |
| MUST | `core/discovery#discovery-storage-root-is-container` | cantTell |
| MUST | `core/linksets#linkset-patch-preserves-server-links` | failed |
| MUST | `core/linksets#linkset-read-only-links-refused` | failed |
| MUST | `core/linksets#linkset-root-without-up` | cantTell |
| MUST | `core/linksets#linkset-server-links` | failed |
| MUST | `core/linksets#linkset-unchanged-by-content-update` | failed |
| MUST | `core/linksets#read-links-from-linkset` | failed |
| MUST | `oauth/authorization_server#authz-issued-token-accepted-by-storage` | failed |
| MUST | `oauth/authorization_server#authz-token-exchange-valid` | failed |
| SHOULD | `access/manifest#access-grant-inbox-notified` | cantTell |
| SHOULD | `access/manifest#access-grant-revoke` | cantTell |
| SHOULD | `access/manifest#access-request-cancel` | cantTell |
| SHOULD | `core/containers#contained-resource-size-modified` | failed |
| SHOULD | `core/data_resources#error-problem-details-401` | failed |
| SHOULD | `core/data_resources#error-problem-details-403` | failed |
| SHOULD | `core/linksets#linkset-from-create-links` | failed |
| MAY | `core/containers#container-listing-filtered-metadata` | cantTell |
