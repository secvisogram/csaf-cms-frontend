import { fetchApiOrRedirect, type ApiResult } from './session'

export type AdvisoryListItem = {
  advisoryId: string
  workflowState: string
  documentTrackingId: string
  title: string
  owner: string
  changeable: boolean
  deletable: boolean
  canCreateVersion: boolean
  allowedStateChanges: string[]
  currentReleaseDate?: string
}

/** An entry of `GET /api/v2/advisories`; values missing in the CSAF document are `null`. */
export type AdvisoryPageItem = Omit<
  AdvisoryListItem,
  'title' | 'documentTrackingId' | 'currentReleaseDate'
> & {
  title: string | null
  documentTrackingId: string | null
  currentReleaseDate: string | null
  trackingVersion: string | null
  trackingStatus: string | null
  lastUpdated: string | null
  lastUpdatedBy: string | null
  createdAt: string | null
  initialReleaseDate: string | null
  publisherName: string | null
  /** The highest CVSS base score: v4, else v3, else v2. */
  critical: number | null
}

export type AdvisoryPage = {
  items: AdvisoryPageItem[]
  page: number
  size: number
  totalElements: number
}

export type AdvisoryPageParams = {
  /** Zero-based. */
  page: number
  /** At least 1, or -1 for all entries (then `page` must be 0). */
  size: number
  /** Each `field` or `field,asc|desc`. */
  sort?: string[]
  /** Filter expression as JSON. */
  expression?: string | undefined
}

export type AdvisoryDetail = AdvisoryListItem & {
  revision: string
  csaf: unknown
}

export type TemplateSummary = {
  templateId: string
  templateDescription: string
}

export type AboutInfo = { version: string }

/** `GET /api/v1/configuration`: the backend settings that are relevant for the frontend. */
export type FrontendConfiguration = {
  vulnId?: { infix?: string; digits?: number; autoassign?: boolean }
}

export type AdvisorySaveInput = {
  csaf: unknown
  summary: string
  legacyVersion?: string
}

export type WorkflowStateChangeOptions = {
  documentTrackingStatus?: string
  /** ISO-8601 UTC string. */
  proposedTime?: string
}

const API_BASE = '/api/v1'
const API_BASE_V2 = '/api/v2'

function withQuery(path: string, params: Record<string, string>): string {
  return `${path}?${new URLSearchParams(params)}`
}

/** The backend answers these endpoints with the new revision as a plain-text body. */
async function asRevision(
  result: Promise<ApiResult<unknown>>,
): Promise<ApiResult<string>> {
  const resolved = await result
  return resolved.ok ? { ok: true, data: String(resolved.data) } : resolved
}

const jsonHeaders = { 'Content-Type': 'application/json' }

export function listAdvisoryPage(
  params: AdvisoryPageParams,
): Promise<ApiResult<AdvisoryPage>> {
  const query = new URLSearchParams({
    page: String(params.page),
    size: String(params.size),
  })
  for (const sort of params.sort ?? []) query.append('sort', sort)
  if (params.expression) query.set('expression', params.expression)
  return fetchApiOrRedirect(`${API_BASE_V2}/advisories?${query}`)
}

export function getAdvisory(
  advisoryId: string,
): Promise<ApiResult<AdvisoryDetail>> {
  return fetchApiOrRedirect(
    `${API_BASE}/advisories/${encodeURIComponent(advisoryId)}`,
  )
}

export function createAdvisory(
  input: AdvisorySaveInput,
): Promise<ApiResult<{ id: string; revision: string }>> {
  return fetchApiOrRedirect(`${API_BASE}/advisories`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(input),
  })
}

export function updateAdvisory(
  advisoryId: string,
  revision: string,
  input: AdvisorySaveInput,
): Promise<ApiResult<{ revision: string }>> {
  return fetchApiOrRedirect(
    withQuery(`${API_BASE}/advisories/${encodeURIComponent(advisoryId)}`, {
      revision,
    }),
    {
      method: 'PATCH',
      headers: jsonHeaders,
      body: JSON.stringify(input),
    },
  )
}

export function deleteAdvisory(
  advisoryId: string,
  revision: string,
): Promise<ApiResult<null>> {
  return fetchApiOrRedirect(
    withQuery(`${API_BASE}/advisories/${encodeURIComponent(advisoryId)}`, {
      revision,
    }),
    { method: 'DELETE' },
  )
}

/** Re-fetches the advisory's revision immediately before deleting it. */
export async function deleteAdvisoryWithFreshRevision(
  advisoryId: string,
): Promise<ApiResult<null>> {
  const detail = await getAdvisory(advisoryId)
  if (!detail.ok) return detail
  return deleteAdvisory(advisoryId, detail.data.revision)
}

/** Resolves the new revision. */
export function changeWorkflowState(
  advisoryId: string,
  state: string,
  revision: string,
  options: WorkflowStateChangeOptions = {},
): Promise<ApiResult<string>> {
  const params: Record<string, string> = { revision }
  if (options.documentTrackingStatus) {
    params.documentTrackingStatus = options.documentTrackingStatus
  }
  if (options.proposedTime) params.proposedTime = options.proposedTime

  return asRevision(
    fetchApiOrRedirect(
      withQuery(
        `${API_BASE}/advisories/${encodeURIComponent(advisoryId)}/workflowstate/${encodeURIComponent(state)}`,
        params,
      ),
      { method: 'PATCH' },
    ),
  )
}

/**
 * Re-fetches the advisory's revision immediately before changing the workflow
 * state, so a revision that went stale since the list was loaded is not used.
 * Resolves the new revision.
 */
export async function changeWorkflowStateWithFreshRevision(
  advisoryId: string,
  state: string,
  options: WorkflowStateChangeOptions = {},
): Promise<ApiResult<string>> {
  const detail = await getAdvisory(advisoryId)
  if (!detail.ok) return detail
  return changeWorkflowState(advisoryId, state, detail.data.revision, options)
}

/** Resolves the new revision. */
export function createNewVersion(
  advisoryId: string,
  revision: string,
): Promise<ApiResult<string>> {
  return asRevision(
    fetchApiOrRedirect(
      withQuery(
        `${API_BASE}/advisories/${encodeURIComponent(advisoryId)}/createNewVersion`,
        { revision },
      ),
      { method: 'PATCH' },
    ),
  )
}

/**
 * Re-fetches the advisory's revision immediately before creating the new
 * version, so a revision that went stale since the list was loaded is not used.
 * Resolves the new revision.
 */
export async function createNewVersionWithFreshRevision(
  advisoryId: string,
): Promise<ApiResult<string>> {
  const detail = await getAdvisory(advisoryId)
  if (!detail.ok) return detail
  return createNewVersion(advisoryId, detail.data.revision)
}

export function listTemplates(): Promise<ApiResult<TemplateSummary[]>> {
  return fetchApiOrRedirect(`${API_BASE}/advisories/templates`)
}

/** Resolves the template's CSAF document. */
export function getTemplate(templateId: string): Promise<ApiResult<unknown>> {
  return fetchApiOrRedirect(
    `${API_BASE}/advisories/templates/${encodeURIComponent(templateId)}`,
  )
}

export function getAbout(): Promise<ApiResult<AboutInfo>> {
  return fetchApiOrRedirect(`${API_BASE}/about`)
}

const CONFIGURATION_TIMEOUT_MS = 5000

/**
 * Whether the backend wants the editor to assign a `dl_vuln_id` to each added
 * vulnerability (`vulnId.autoassign` of `GET /api/v1/configuration`).
 *
 * The setting is optional, so this never rejects, never redirects to login and
 * never waits long: anything but `autoassign === true` (an error status, an
 * HTML body, a timeout, a network error) is off and the editor stays usable.
 */
export async function isVulnIdAutoassignEnabled(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/configuration`, {
      signal: AbortSignal.timeout(CONFIGURATION_TIMEOUT_MS),
    })
    if (!response.ok) return false
    const configuration: FrontendConfiguration | null = await response.json()
    return configuration?.vulnId?.autoassign === true
  } catch {
    return false
  }
}
