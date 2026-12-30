import type { Page, Route } from '@playwright/test'

/** An advisory as the list answers it; fields left out are treated as missing. */
export type ListedAdvisory = Record<string, unknown> & { advisoryId: string }

export const emptyPage = {
  items: [],
  page: 0,
  size: 50,
  totalElements: 0,
}

export const LIST_URL = /\/api\/v2\/advisories(\?.*)?$/

const FIELD_OF_SELECTOR: Record<string, string> = {
  workflowState: 'workflowState',
  owner: 'owner',
  'csaf.document.title': 'title',
  'csaf.document.tracking.id': 'documentTrackingId',
  'csaf.document.publisher.name': 'publisherName',
  'csaf.document.tracking.aliases': 'aliases',
  'csaf.vulnerabilities.cve': 'cves',
  'csaf.vulnerabilities.ids.text': 'vulnerabilityIds',
  'csaf.document.category': 'category',
  'csaf.document.csaf_version': 'csafVersion',
  'csaf.document.distribution.tlp.label': 'tlp',
  'csaf.document.publisher.category': 'publisherCategory',
  'csaf.document.publisher.namespace': 'publisherNamespace',
  'csaf.document.tracking.status': 'trackingStatus',
  'csaf.document.tracking.version': 'trackingVersion',
  // not part of the list items: the mock keeps them next to the row for the filter
  'csaf.document.tracking.revision_history.number': 'revisionNumbers',
  'csaf.document.tracking.revision_history.summary': 'revisionSummaries',
}

const FIELD_OF_SORT: Record<string, string> = {
  trackingId: 'documentTrackingId',
}

type Expression = {
  type: 'AND' | 'OR' | 'Operator'
  expressions?: Expression[]
  selector?: string[]
  operatorType?: 'Equal' | 'ContainsIgnoreCase'
  value?: string
}

function matches(item: ListedAdvisory, expression: Expression): boolean {
  if (expression.type === 'AND') {
    return (expression.expressions ?? []).every((e) => matches(item, e))
  }
  if (expression.type === 'OR') {
    return (expression.expressions ?? []).some((e) => matches(item, e))
  }
  const field = FIELD_OF_SELECTOR[(expression.selector ?? []).join('.')]
  if (!field) throw new Error(`unsupported selector ${expression.selector}`)
  const values = [item[field]].flat().filter((v) => typeof v === 'string')
  const wanted = String(expression.value)
  return values.some((value) =>
    expression.operatorType === 'Equal'
      ? value === wanted
      : value.toLowerCase().includes(wanted.toLowerCase()),
  )
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b))
}

/** What the paged list does with a request: filter, sort and page, like the backend. */
export function answerList(items: ListedAdvisory[], url: URL) {
  const params = url.searchParams
  const expression = params.get('expression')
  let result = expression
    ? items.filter((item) => matches(item, JSON.parse(expression)))
    : [...items]

  const [field, direction] = (params.get('sort') ?? '').split(',')
  if (field) {
    const key = FIELD_OF_SORT[field] ?? field
    const factor = direction === 'desc' ? -1 : 1
    // Empty values sort last, whatever the direction.
    result.sort((a, b) => {
      const left = a[key] ?? null
      const right = b[key] ?? null
      if (left === null || right === null) {
        return left === right ? 0 : left === null ? 1 : -1
      }
      return factor * compare(left, right)
    })
  }

  const page = Number(params.get('page') ?? 0)
  const size = Number(params.get('size') ?? 50)
  const totalElements = result.length
  if (size !== -1) result = result.slice(page * size, page * size + size)
  return { items: result, page, size, totalElements }
}

/**
 * Serves `GET /api/v2/advisories` from the given advisories, which a test can change.
 * `requests` collects the URL of every list request.
 */
export async function mockAdvisoryList(
  page: Page,
  items: ListedAdvisory[],
  options: { onRequest?: (route: Route) => boolean | void } = {},
) {
  const state = { items, requests: [] as URL[] }
  await page.route(LIST_URL, (route) => {
    const url = new URL(route.request().url())
    state.requests.push(url)
    if (options.onRequest?.(route)) return
    return route.fulfill({ json: answerList(state.items, url) })
  })
  return state
}

/** The requests that fetch the rows; the state counts are asked without a sort. */
export const pageRequests = (requests: URL[]) =>
  requests.filter((url) => url.searchParams.has('sort'))
