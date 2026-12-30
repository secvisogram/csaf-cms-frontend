import type { AdvisoryPageParams } from '~/auth/backend'

export const PAGE_SIZES = [25, 50, 100]
export const DEFAULT_PAGE_SIZE = 50

/** The API fields the dashboard offers sorting for, one per sortable column. */
export const SORT_FIELDS = [
  'title',
  'trackingId',
  'trackingVersion',
  'workflowState',
  'trackingStatus',
  'owner',
  'publisherName',
  'critical',
  'currentReleaseDate',
  'lastUpdated',
  'lastUpdatedBy',
  'createdAt',
] as const

export type SortField = (typeof SORT_FIELDS)[number]

export type ListSort = { field: SortField; desc: boolean }

export const DEFAULT_SORT: ListSort = { field: 'lastUpdated', desc: true }

export type ListQuery = {
  /** Zero-based. */
  page: number
  size: number
  sort: ListSort
  search: string
  /** The workflow state to show only; unset for all. */
  state: string | undefined
}

const isSortField = (value: string): value is SortField =>
  (SORT_FIELDS as readonly string[]).includes(value)

const toPositiveInt = (value: string | null) => {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

/** Reads the dashboard view from the URL; anything invalid falls back to the default. */
export function parseListQuery(params: URLSearchParams): ListQuery {
  const page = toPositiveInt(params.get('page'))
  const size = toPositiveInt(params.get('size'))
  const [field = '', direction] = (params.get('sort') ?? '').split(',')
  return {
    // The URL counts pages from 1.
    page: page === undefined ? 0 : page - 1,
    size:
      size !== undefined && PAGE_SIZES.includes(size)
        ? size
        : DEFAULT_PAGE_SIZE,
    sort: isSortField(field)
      ? { field, desc: direction === 'desc' }
      : DEFAULT_SORT,
    search: params.get('q') ?? '',
    state: params.get('state') || undefined,
  }
}

/** The URL of a view; values equal to the defaults are left out. */
export function toSearchParams(query: ListQuery): URLSearchParams {
  const params = new URLSearchParams()
  if (query.page > 0) params.set('page', String(query.page + 1))
  if (query.size !== DEFAULT_PAGE_SIZE) params.set('size', String(query.size))
  if (
    query.sort.field !== DEFAULT_SORT.field ||
    query.sort.desc !== DEFAULT_SORT.desc
  ) {
    params.set(
      'sort',
      `${query.sort.field},${query.sort.desc ? 'desc' : 'asc'}`,
    )
  }
  if (query.search !== '') params.set('q', query.search)
  if (query.state) params.set('state', query.state)
  return params
}

type Selector = string[]

/**
 * The fields the search text is looked up in. The date fields are left out:
 * the backend takes only an exact date-time for them and rejects a text search.
 */
const SEARCH_SELECTORS: Selector[] = [
  ['csaf', 'document', 'title'],
  ['csaf', 'document', 'tracking', 'id'],
  ['owner'],
  ['csaf', 'document', 'publisher', 'name'],
  ['csaf', 'document', 'tracking', 'aliases'],
  ['csaf', 'vulnerabilities', 'cve'],
  ['csaf', 'vulnerabilities', 'ids', 'text'],
  ['csaf', 'document', 'category'],
  ['csaf', 'document', 'csaf_version'],
  ['csaf', 'document', 'distribution', 'tlp', 'label'],
  ['csaf', 'document', 'publisher', 'category'],
  ['csaf', 'document', 'publisher', 'namespace'],
  ['csaf', 'document', 'tracking', 'status'],
  ['csaf', 'document', 'tracking', 'version'],
  ['csaf', 'document', 'tracking', 'revision_history', 'number'],
  ['csaf', 'document', 'tracking', 'revision_history', 'summary'],
]

const textOperator = (
  selector: Selector,
  operatorType: 'Equal' | 'ContainsIgnoreCase',
  value: string,
) => ({ type: 'Operator', selector, operatorType, valueType: 'Text', value })

/** The filter expression for the search text and the state, or undefined when nothing is filtered. */
export function buildExpression(
  search: string,
  state: string | undefined,
): string | undefined {
  const expressions = []
  if (state) expressions.push(textOperator(['workflowState'], 'Equal', state))
  if (search !== '') {
    expressions.push({
      type: 'OR',
      expressions: SEARCH_SELECTORS.map((selector) =>
        textOperator(selector, 'ContainsIgnoreCase', search),
      ),
    })
  }
  if (expressions.length === 0) return undefined
  return JSON.stringify(
    expressions.length === 1 ? expressions[0] : { type: 'AND', expressions },
  )
}

/** The API request for a view. */
export function toPageParams(query: ListQuery): AdvisoryPageParams {
  return {
    page: query.page,
    size: query.size,
    sort: [`${query.sort.field},${query.sort.desc ? 'desc' : 'asc'}`],
    expression: buildExpression(query.search, query.state),
  }
}
