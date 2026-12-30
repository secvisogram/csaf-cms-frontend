# Backend API & Data Contracts

This documents the **existing** CSAF CMS backend API surface that secvisogram already calls today. Nothing here is new — it is the contract that
csaf-cms-frontend's own API client must reproduce, since it takes over every backend call secvisogram currently makes (via `app/lib/app/shared/api/backend.js` and `app/lib/app/shared/api/appConfig.js` in the secvisogram repository). The features that use it are listed in [features.md](features.md); the architecture is in [spec.md](spec.md).

## Advisory & workflow endpoints (`/api/v1/...`)

| Endpoint                                         | Method | Purpose                                        | Key request params                                            | Notes                                                                                                                                           |
| ------------------------------------------------ | ------ | ---------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `/advisories`                                    | POST   | Create a new advisory                          | `{ csaf, summary, legacyVersion }`                            | `csaf` is the full CSAF document                                                                                                                |
| `/advisories`                                    | GET    | List all advisories                            | —                                                             | Replaced on the dashboard by [v2](#paged-advisory-list-get-apiv2advisories). Returns summaries (see shape below)                                |
| `/advisories/{advisoryId}`                       | GET    | Get full advisory detail                       | path: `advisoryId`                                            | Returns `csaf` + CMS metadata + `revision`                                                                                                      |
| `/advisories/{advisoryId}`                       | PATCH  | Update an advisory                             | `{ csaf, summary, legacyVersion }`, query: `revision`         | Optimistic concurrency via `revision`                                                                                                           |
| `/advisories/{advisoryId}`                       | DELETE | Delete an advisory                             | query: `revision`                                             |                                                                                                                                                 |
| `/advisories/{advisoryId}/workflowstate/{state}` | PATCH  | Change workflow state                          | query: `revision`, `documentTrackingStatus?`, `proposedTime?` | No request body. Responds `text/plain` with the new revision                                                                                    |
| `/advisories/{advisoryId}/createNewVersion`      | PATCH  | Create a new version from a published advisory | query: `revision`                                             | Responds `text/plain` with the new revision                                                                                                     |
| `/advisories/templates`                          | GET    | List available templates                       | —                                                             |                                                                                                                                                 |
| `/advisories/templates/{templateId}`             | GET    | Get a template's CSAF content                  | path: `templateId`                                            | Used to seed a new advisory                                                                                                                     |
| `/advisories/{advisoryId}/csaf`                  | GET    | Export advisory document                       | query: `format`                                               | Existing export path; export itself also has a fully local/offline path inside the editor (see [the embedding contract](embedding-contract.md)) |
| `/about`                                         | GET    | Backend version/info                           | —                                                             | Display-only                                                                                                                                    |

**Response bodies:** create (`POST /advisories`) responds `{ id, revision }` and update (`PATCH /advisories/{advisoryId}`) responds `{ revision }`.

**Workflow-state parameters:** the backend has one handler per target state, so `documentTrackingStatus` is only optional for some of them. It is **required** (`Interim` or `Final`) when the target state is `Published`; omitting it yields a 400. `proposedTime` is optional for `RfPublication`, `AutoPublish` and `Published`.

**CSRF:** the backend enables CSRF by default (`csaf.csrf.enabled`). Every non-GET/HEAD request must send the value of the `XSRF-TOKEN` cookie as an `X-XSRF-TOKEN` header; if the cookie is not set yet, a prior `GET /about` makes the backend set it.

**401:** the API client treats a 401 as an expired session and redirects to login. The one exception is a 401 with a JSON body that has a `message`: the backend sends it when the session is valid but the user may not view an advisory version. The client resolves that as an error. A 401 from the login proxy has an empty or HTML body and still redirects.

## Paged advisory list (`GET /api/v2/advisories`)

The dashboard lists advisories with the paged v2 endpoint. `GET /api/v1/advisories` is no longer used by csaf-cms-frontend.

| Query parameter | Meaning                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `page`          | Zero-based page number, default `0`                                                                                          |
| `size`          | Entries per page, at least `1`, default `50`. `-1` returns all entries (then `page` must be `0`)                             |
| `sort`          | `field` or `field,asc\|desc`. Default `lastUpdated,desc`. Empty values sort last. Text fields sort by the database collation |
| `expression`    | Filter expression as JSON (see below)                                                                                        |

**Response:** `{ items, page, size, totalElements }`. A page beyond the last one has no `items`. Invalid `page`, `size`, `sort` or `expression` yield `400` with `{ message }`.

**Differences from v1:** version snapshots of published advisories are not listed. Values missing in the CSAF document are `null` (this includes `title`), and missing arrays are empty.

**Item fields:** the fields of the v1 list item, plus:

| Field                                       | Type     | Meaning                                                                              |
| ------------------------------------------- | -------- | ------------------------------------------------------------------------------------ |
| `trackingVersion`                           | string?  | `document.tracking.version`                                                          |
| `trackingStatus`                            | string?  | `document.tracking.status`, for example `draft`                                      |
| `lastUpdated`                               | string?  | ISO instant of the last write, set by the server                                     |
| `lastUpdatedBy`                             | string?  | User of the last write                                                               |
| `createdAt`                                 | string?  | ISO instant                                                                          |
| `initialReleaseDate`                        | string?  | ISO instant, `document.tracking.initial_release_date`                                |
| `publisherName`                             | string?  | `document.publisher.name`                                                            |
| `critical`                                  | number?  | Highest CVSS base score: v4, else v3, else v2                                        |
| `cvssV2Score`, `cvssV3Score`, `cvssV4Score` | number?  | Highest base score of that version over all vulnerabilities                          |
| `category`, `csafVersion`, `tlp`            | string?  | `document.category`, `document.csaf_version`, `document.distribution.tlp.label`      |
| `revisionHistoryLength`                     | number?  | Entries in `document.tracking.revision_history`                                      |
| `cves`, `vulnerabilityIds`, `aliases`       | string[] | `vulnerabilities[].cve`, `vulnerabilities[].ids[].text`, `document.tracking.aliases` |

**Sort fields:** `workflowState` (alphabetical by the raw value, not in lifecycle order), `owner`, `lastUpdated`, `lastUpdatedBy`, `createdAt`, `trackingId`, `title`, `currentReleaseDate`, `trackingVersion` (text order), `trackingStatus`, `category`, `csafVersion`, `tlp`, `initialReleaseDate`, `publisherName`, `revisionHistoryLength`, `cvssV2Score`, `cvssV3Score`, `cvssV4Score`, `critical`. `changeable` and `deletable` depend on the user and cannot be sorted or filtered.

**Filter expression:** the JSON format of v1 (`AND`, `OR`, `Operator`), only on fields stored as columns, with the selector as the CSAF path (`["csaf","document","title"]`, not `["title"]`). Text values support `Equal` and `ContainsIgnoreCase` (`%` and `_` in the value are literal). The text selectors are `["owner"]`, `["workflowState"]`, `["lastUpdated"]`, `["lastUpdatedBy"]`, `["createdAt"]` and the CSAF paths for the tracking ID, title, current and initial release date, version, status, category, CSAF version, TLP label, publisher name, aliases, `vulnerabilities[].cve` and `vulnerabilities[].ids[].text`. On array fields an advisory matches if any element matches. The dashboard sends:

```json
{
  "type": "AND",
  "expressions": [
    {
      "type": "Operator",
      "selector": ["workflowState"],
      "operatorType": "Equal",
      "valueType": "Text",
      "value": "Draft"
    },
    {
      "type": "OR",
      "expressions": [
        {
          "type": "Operator",
          "selector": ["csaf", "document", "title"],
          "operatorType": "ContainsIgnoreCase",
          "valueType": "Text",
          "value": "mocha"
        }
      ]
    }
  ]
}
```

There is no facet or count endpoint. The dashboard counts the advisories of a workflow state with a request of `size=1` and reads `totalElements`.

## Versions and differences (`/api/v2/advisories/...`)

The versions page of the dashboard reads the versions an advisory had before. The backend stores a version when a newer one replaces it, so the current version is not among them.

| Endpoint                                    | Method | Purpose                         | Key request params                                                                                  | Notes                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------- | ------ | ------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/advisories/{advisoryId}/advisoryVersions` | GET    | List the stored versions        | path: `advisoryId`                                                                                  | Newest first, without the CSAF documents; empty if none was replaced yet. Versions the user may not view are left out                                                                                                                                                                                                                          |
| `/advisories/advisoryVersions/{versionId}`  | GET    | Get one stored version          | path: `versionId` (the ID from the list, not of the advisory)                                       | Read-only: the advisory as it was (`advisoryId`, `title`, `workflowState`, `owner`, `currentReleaseDate`, `createdAt` = when it was replaced, `csaf` without comment IDs). It has no `versionId` and no `trackingVersion`; the version is in `csaf.document.tracking.version`. 401 with a JSON `message` if the user may not view this version |
| `/advisories/{advisoryId}/diff`             | GET    | Get the changes of two versions | query: `from` (required), `to` (default `current`); each is the ID of a stored version or `current` | `{ advisoryId, from, to, operations }`. `operations` is a JSON Patch (RFC 6902) with `add`, `remove` and `replace` only, paths relative to the CSAF document. A `replace` has the old value in `fromValue`, a `remove` the removed value in `value`                                                                                            |

An advisory has exactly one tracking ID (the backend has a unique index on it), so the current version of an advisory is the latest version of the documents with that tracking ID.

## External validator service (companion microservice, not the CMS backend)

| Endpoint                         | Method | Purpose                                                  |
| -------------------------------- | ------ | -------------------------------------------------------- |
| `{validatorUrl}/api/v1/validate` | POST   | Server-side CSAF validation, given `{ tests, document }` |

`validatorUrl` is a separate, optional service (its own origin), unrelated to the CSAF CMS backend proper. The element (secvisogram) calls it directly itself; csaf-cms-frontend never proxies this call — see [the embedding contract](embedding-contract.md).

## App-config endpoint

`GET /.well-known/appspecific/de.bsi.secvisogram.json` — today, fetched by secvisogram itself to detect whether it's running standalone or backend-connected. In the target architecture this endpoint has two separate consumers:

- **csaf-cms-frontend** fetches it for the auth/session fields (`loginUrl`, `logoutUrl`, `userInfoUrl`; it ignores `loginAvailable`, since login is mandatory there) — the embedded editor no longer needs to know whether a backend exists at all; the host instead passes `validatorUrl`
  directly to it as a property (see [the embedding contract](embedding-contract.md)).
- **secvisogram's standalone build** keeps its own slimmed-down fetch of the same endpoint, reading only `validatorUrl` and dropping the auth fields entirely — standalone mode has no host to hand it a `validatorUrl` property, so it still needs to source the value itself.

Full shape returned by the endpoint (unchanged):

```
{
  loginAvailable: boolean,
  loginUrl?: string,
  logoutUrl?: string,
  userInfoUrl?: string,
  validatorUrl?: string,
  keyBindings?: { ...keyboard-shortcut overrides }
}
```

secvisogram's own fetch never rejects — on network failure it resolves `{ loginAvailable: false }`, which drives its standalone fallback;
the standalone build's own slimmed-down fetch degrades the same way, simply treating a failed/empty response as "no validator configured".

csaf-cms-frontend has no standalone fallback. Its config loader throws if the fetch or parse fails, or if `loginUrl`, `logoutUrl` or `userInfoUrl` is missing or empty, and the root error boundary shows a fatal "configuration unavailable" page. The root `clientLoader` blocks rendering until the config is loaded, so no "config not loaded yet" guard is needed.

## Advisory data shapes

**List item** (`GET /advisories` → `advisories[]`):

| Field                 | Type     | Meaning                                                            |
| --------------------- | -------- | ------------------------------------------------------------------ |
| `advisoryId`          | string   | Identifier                                                         |
| `workflowState`       | string   | Current lifecycle state                                            |
| `documentTrackingId`  | string   | CSAF `document.tracking.id`                                        |
| `title`               | string   | Document title                                                     |
| `owner`               | string   | Owning user/group                                                  |
| `changeable`          | boolean  | Current user may edit                                              |
| `deletable`           | boolean  | Current user may delete                                            |
| `canCreateVersion`    | boolean  | True when `workflowState === 'Published'` and user has editor role |
| `allowedStateChanges` | string[] | Valid next workflow states                                         |
| `currentReleaseDate`  | string?  | ISO date, if applicable                                            |

**Detail** (`GET /advisories/{id}`): all of the above, plus:

| Field      | Type   | Meaning                                                                                             |
| ---------- | ------ | --------------------------------------------------------------------------------------------------- |
| `revision` | string | Optimistic-locking token, required on every mutating call                                           |
| `csaf`     | object | The full CSAF document — this is the only field passed into `<secvisogram-editor>`'s `doc` property |

All fields other than `csaf` are CMS/workflow concepts owned exclusively by csaf-cms-frontend; the embedded editor never sees or needs them.

## Permission model

| Permission          | Condition (as implemented today)                                      |
| ------------------- | --------------------------------------------------------------------- |
| `changeable`        | user is in the `editor` group                                         |
| `deletable`         | user is in the `editor` group                                         |
| `canCreateVersion`  | user is in the `editor` group **and** `workflowState === 'Published'` |
| create new advisory | `canCreateDocuments(groups)` (secvisogram's `permissions.js`)         |

These checks are implemented by csaf-cms-frontend, not by the embedded editor; see the "Permission gating" row in the [Feature list](features.md#feature-list).
