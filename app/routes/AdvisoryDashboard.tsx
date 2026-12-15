import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  href,
  Link,
  redirect,
  useFetcher,
  useNavigation,
  useRevalidator,
  useSearchParams,
} from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  createColumnHelper,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table'
import {
  createNewVersionWithFreshRevision,
  deleteAdvisoryWithFreshRevision,
  listAdvisoryPage,
  type AdvisoryPage,
  type AdvisoryPageItem,
} from '~/auth/backend'
import {
  CloseIcon,
  LockIcon,
  PencilIcon,
  SearchIcon,
  SortIcon,
  UnlockIcon,
} from '~/components/icons'
import {
  RowActionsMenu,
  type RowActionsMenuItem,
} from '~/components/RowActionsMenu'
import {
  WORKFLOW_STATES,
  WorkflowStateBadge,
} from '~/components/WorkflowStateBadge'
import { WorkflowStateDialog } from '~/components/WorkflowStateDialog'
import { useNotification } from '~/notifications/NotificationContext'
import type { Route } from './+types/AdvisoryDashboard'
import {
  PAGE_SIZES,
  parseListQuery,
  SORT_FIELDS,
  toPageParams,
  toSearchParams,
  type ListQuery,
  type SortField,
} from './advisoryListQuery'

type StateCounts = {
  /** All advisories matching the search, whatever their state. */
  all: number | undefined
  byState: Record<string, number | undefined>
}

export type DashboardLoaderData =
  | { loadFailed: false; page: AdvisoryPage; counts: StateCounts }
  | { loadFailed: true }

/** The number of advisories a view would show; undefined when the request fails. */
async function countAdvisories(query: ListQuery): Promise<number | undefined> {
  const result = await listAdvisoryPage({
    ...toPageParams({ ...query, page: 0, size: 1 }),
    sort: [],
  }).catch(() => undefined)
  return result?.ok ? result.data.totalElements : undefined
}

export const clientLoader = async ({
  request,
}: Route.ClientLoaderArgs): Promise<DashboardLoaderData> => {
  const url = new URL(request.url)
  const query = parseListQuery(url.searchParams)

  // The chips show how many advisories each state would reveal for the current search.
  const stateCounts = WORKFLOW_STATES.map((state) =>
    countAdvisories({ ...query, state }),
  )
  const allCount = query.state
    ? countAdvisories({ ...query, state: undefined })
    : undefined
  const result = await listAdvisoryPage(toPageParams(query)).catch(
    () => undefined,
  )
  if (!result?.ok) return { loadFailed: true }

  const { items, totalElements } = result.data
  // After deleting the last row of the last page, or with a page number typed into the URL.
  if (items.length === 0 && totalElements > 0 && query.page > 0) {
    const lastPage = Math.ceil(totalElements / query.size) - 1
    throw redirect(`?${toSearchParams({ ...query, page: lastPage })}`)
  }

  const byState: StateCounts['byState'] = {}
  const counts = await Promise.all(stateCounts)
  WORKFLOW_STATES.forEach((state, index) => {
    byState[state] = counts[index]
  })
  // A state the lifecycle does not know is only counted while it is the filter.
  if (query.state && !(query.state in byState))
    byState[query.state] = totalElements
  return {
    loadFailed: false,
    page: result.data,
    counts: { all: query.state ? await allCount : totalElements, byState },
  }
}

export type DeleteAdvisoryActionResult =
  | { ok: true }
  | { ok: false; error: string }

/**
 * Handles the dashboard's Delete action (currently the route's only action).
 * Expects POST form data with a string `advisoryId`; returns `{ ok: true }` or
 * `{ ok: false, error }`.
 */
export const clientAction = async ({
  request,
}: Route.ClientActionArgs): Promise<DeleteAdvisoryActionResult> => {
  const formData = await request.formData()
  const advisoryId = formData.get('advisoryId')
  if (typeof advisoryId !== 'string') {
    return { ok: false, error: 'Missing advisory ID' }
  }

  try {
    const result = await deleteAdvisoryWithFreshRevision(advisoryId)
    return result.ok ? { ok: true } : { ok: false, error: result.error.message }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature })

type Features = typeof features

const columnHelper = createColumnHelper<Features, AdvisoryPageItem>()

/** Date-only values are shown in UTC so the calendar day never shifts with the time zone. */
const formatDate = (value: string, locale: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(
    locale,
    value.includes('T')
      ? { dateStyle: 'medium', timeStyle: 'short' }
      : { dateStyle: 'medium', timeZone: 'UTC' },
  ).format(date)
}

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600'

/** The columns a stacked card on a narrow screen keeps. */
const CARD_COLUMNS = new Set([
  'title',
  'trackingId',
  'workflowState',
  'access',
  'lastUpdated',
  'actions',
])

const textCell = (value: string | null | undefined) =>
  value ? (
    <span className="text-sm whitespace-nowrap text-slate-700">{value}</span>
  ) : (
    <span className="text-slate-400">–</span>
  )

const AdvisoryDashboard = ({ loaderData }: Route.ComponentProps) => {
  const { t, i18n } = useTranslation()
  const { notify } = useNotification()
  const deleteFetcher = useFetcher<typeof clientAction>()
  const isDeleting = deleteFetcher.state !== 'idle'
  // Avoid showing the same toast again if an effect reruns for the same action result.
  const handledDeleteResult = useRef<DeleteAdvisoryActionResult | undefined>(
    undefined,
  )
  const [searchParams, setSearchParams] = useSearchParams()
  const query = useMemo(() => parseListQuery(searchParams), [searchParams])
  const navigation = useNavigation()
  const revalidator = useRevalidator()
  const isLoading =
    (navigation.state === 'loading' &&
      navigation.location.pathname === window.location.pathname) ||
    revalidator.state === 'loading'

  const [pendingVersionIds, setPendingVersionIds] = useState<string[]>([])
  const [stateDialogAdvisory, setStateDialogAdvisory] =
    useState<AdvisoryPageItem | null>(null)
  const [stateOverrides, setStateOverrides] = useState<Record<string, string>>(
    {},
  )

  // A failed reload keeps showing the last page that was loaded.
  const [loaded, setLoaded] = useState(loaderData)
  if (!loaderData.loadFailed && loaderData !== loaded) setLoaded(loaderData)
  const shown = loaderData.loadFailed ? loaded : loaderData

  // Fresh loader data already carries the changed states.
  useEffect(() => {
    setStateOverrides({})
  }, [loaderData])

  const items = useMemo(
    () =>
      shown.loadFailed
        ? []
        : shown.page.items.map((advisory) => ({
            ...advisory,
            workflowState:
              stateOverrides[advisory.advisoryId] ?? advisory.workflowState,
          })),
    [shown, stateOverrides],
  )
  const totalElements = shown.loadFailed ? 0 : shown.page.totalElements
  const counts = shown.loadFailed ? undefined : shown.counts

  const showQuery = useCallback(
    (next: ListQuery, options?: { replace?: boolean }) =>
      setSearchParams(toSearchParams(next), options),
    [setSearchParams],
  )

  const stateLabel = useCallback(
    (state: string) =>
      t(`dashboard.workflowStates.${state}`, { defaultValue: state }),
    [t],
  )

  const createVersion = useCallback(
    async (advisoryId: string) => {
      setPendingVersionIds((current) => [...current, advisoryId])
      const result = await createNewVersionWithFreshRevision(advisoryId).catch(
        () => undefined,
      )
      setPendingVersionIds((current) =>
        current.filter((id) => id !== advisoryId),
      )
      if (!result?.ok) {
        notify({ reason: 'dashboard.versionCreateFailed', variant: 'error' })
        return
      }
      notify({ reason: 'dashboard.versionCreated', variant: 'success' })
      void revalidator.revalidate()
    },
    [notify, revalidator],
  )

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor((advisory) => advisory.title, {
          id: 'title',
          header: t('dashboard.columns.title'),
          cell: ({ row }) => {
            const title = row.original.title || t('dashboard.untitled')
            return (
              <Link
                title={title}
                className="line-clamp-2 min-w-0 font-medium text-slate-900 after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-blue-600"
                to={href('/:advisoryId/edit', {
                  advisoryId: row.original.advisoryId,
                })}
              >
                {title}
              </Link>
            )
          },
        }),
        columnHelper.accessor((advisory) => advisory.documentTrackingId, {
          id: 'trackingId',
          header: t('dashboard.columns.trackingId'),
          cell: ({ row }) =>
            row.original.documentTrackingId ? (
              <span className="font-mono text-[13px] whitespace-nowrap text-slate-700">
                {row.original.documentTrackingId}
              </span>
            ) : (
              textCell(null)
            ),
        }),
        columnHelper.accessor((advisory) => advisory.trackingVersion, {
          id: 'trackingVersion',
          header: t('dashboard.columns.trackingVersion'),
          cell: ({ row }) => textCell(row.original.trackingVersion),
        }),
        columnHelper.accessor((advisory) => advisory.workflowState, {
          id: 'workflowState',
          header: t('dashboard.columns.workflowState'),
          cell: ({ row }) => (
            <WorkflowStateBadge
              state={row.original.workflowState}
              label={stateLabel(row.original.workflowState)}
            />
          ),
        }),
        columnHelper.accessor((advisory) => advisory.changeable, {
          id: 'access',
          header: t('dashboard.columns.access'),
          enableSorting: false,
          cell: ({ row }) =>
            row.original.changeable ? (
              <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-slate-700">
                <UnlockIcon className="text-slate-500" />
                {t('dashboard.access.editable')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap text-amber-800">
                <LockIcon />
                {t('dashboard.access.readOnly')}
              </span>
            ),
        }),
        columnHelper.accessor((advisory) => advisory.trackingStatus, {
          id: 'trackingStatus',
          header: t('dashboard.columns.trackingStatus'),
          cell: ({ row }) => textCell(row.original.trackingStatus),
        }),
        columnHelper.accessor((advisory) => advisory.owner, {
          id: 'owner',
          header: t('dashboard.columns.owner'),
          cell: ({ row }) => textCell(row.original.owner),
        }),
        columnHelper.accessor((advisory) => advisory.publisherName, {
          id: 'publisherName',
          header: t('dashboard.columns.publisherName'),
          cell: ({ row }) => textCell(row.original.publisherName),
        }),
        columnHelper.accessor((advisory) => advisory.critical, {
          id: 'critical',
          sortDescFirst: true,
          header: t('dashboard.columns.critical'),
          cell: ({ row }) =>
            typeof row.original.critical === 'number' ? (
              <span className="text-sm font-medium tabular-nums text-slate-800">
                {row.original.critical.toFixed(1)}
              </span>
            ) : (
              textCell(null)
            ),
        }),
        columnHelper.accessor((advisory) => advisory.currentReleaseDate, {
          id: 'currentReleaseDate',
          sortDescFirst: true,
          header: t('dashboard.columns.currentReleaseDate'),
          cell: ({ row }) => dateCell(row.original.currentReleaseDate),
        }),
        columnHelper.accessor((advisory) => advisory.lastUpdated, {
          id: 'lastUpdated',
          sortDescFirst: true,
          header: t('dashboard.columns.lastUpdated'),
          cell: ({ row }) => dateCell(row.original.lastUpdated),
        }),
        columnHelper.accessor((advisory) => advisory.lastUpdatedBy, {
          id: 'lastUpdatedBy',
          header: t('dashboard.columns.lastUpdatedBy'),
          cell: ({ row }) => textCell(row.original.lastUpdatedBy),
        }),
        columnHelper.accessor((advisory) => advisory.createdAt, {
          id: 'createdAt',
          sortDescFirst: true,
          header: t('dashboard.columns.createdAt'),
          cell: ({ row }) => dateCell(row.original.createdAt),
        }),
        columnHelper.display({
          id: 'actions',
          header: t('dashboard.columns.actions'),
          enableSorting: false,
          cell: ({ row }) => {
            const advisory = row.original
            const items: RowActionsMenuItem[] = []
            if (advisory.canCreateVersion) {
              items.push({
                key: 'createVersion',
                label: t('dashboard.actions.createVersion'),
                disabled: pendingVersionIds.includes(advisory.advisoryId),
                onSelect: () => void createVersion(advisory.advisoryId),
              })
            }
            if (advisory.allowedStateChanges.length > 0) {
              items.push({
                key: 'changeState',
                label: t('dashboard.actions.changeState'),
                onSelect: () => setStateDialogAdvisory(advisory),
              })
            }
            if (advisory.deletable) {
              items.push({
                key: 'delete',
                label: t('dashboard.actions.delete'),
                destructive: true,
                disabled: isDeleting,
                onSelect: () => {
                  const confirmed = window.confirm(
                    t('dashboard.deleteConfirmation', {
                      title: advisory.title || t('dashboard.untitled'),
                    }),
                  )
                  if (confirmed) {
                    deleteFetcher.submit(
                      { advisoryId: advisory.advisoryId },
                      { method: 'post' },
                    )
                  }
                },
              })
            }

            return (
              <div className="pointer-events-none flex items-center gap-1 md:justify-end">
                {advisory.changeable && (
                  <Link
                    aria-label={t('dashboard.actions.edit')}
                    title={t('dashboard.actions.edit')}
                    className={`pointer-events-auto relative z-10 grid size-8 place-items-center rounded-md border border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-100 ${focusRing}`}
                    to={href('/:advisoryId/edit', {
                      advisoryId: advisory.advisoryId,
                    })}
                  >
                    <PencilIcon />
                  </Link>
                )}
                {items.length > 0 && (
                  <div className="pointer-events-auto">
                    <RowActionsMenu
                      label={t('dashboard.rowActions', {
                        title: advisory.title || t('dashboard.untitled'),
                      })}
                      items={items}
                    />
                  </div>
                )}
              </div>
            )
          },
        }),
      ]),
    [
      t,
      i18n.language,
      stateLabel,
      createVersion,
      pendingVersionIds,
      deleteFetcher.submit,
      isDeleting,
    ],
  )

  useEffect(() => {
    if (loaderData.loadFailed) {
      notify({ reason: 'dashboard.loadFailed', variant: 'error' })
    }
  }, [loaderData, notify])

  useEffect(() => {
    if (
      !deleteFetcher.data ||
      deleteFetcher.data === handledDeleteResult.current
    ) {
      return
    }
    handledDeleteResult.current = deleteFetcher.data
    if (!deleteFetcher.data.ok) {
      notify({ reason: 'dashboard.deleteFailed', variant: 'error' })
      return
    }
    notify({ reason: 'dashboard.deleted', variant: 'success' })
  }, [deleteFetcher.data, notify])

  const sorting: SortingState = [
    { id: query.sort.field, desc: query.sort.desc },
  ]
  const pagination: PaginationState = {
    pageIndex: query.page,
    pageSize: query.size,
  }

  const table = useTable({
    features,
    columns,
    data: items,
    state: { sorting, pagination },
    manualSorting: true,
    manualPagination: true,
    rowCount: totalElements,
    enableMultiSort: false,
    enableSortingRemoval: false,
    sortDescFirst: false,
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater
      const field = next[0]?.id
      if (!field || !(SORT_FIELDS as readonly string[]).includes(field)) return
      showQuery({
        ...query,
        page: 0,
        sort: { field: field as SortField, desc: next[0]!.desc },
      })
    },
    onPaginationChange: (updater) => {
      const next = typeof updater === 'function' ? updater(pagination) : updater
      showQuery({
        ...query,
        page: next.pageIndex,
        size: next.pageSize,
      })
    },
  })

  // The search field follows what the user types; the list follows it after a pause.
  const [searchInput, setSearchInput] = useState(query.search)
  const shownSearch = useRef(query.search)
  useEffect(() => {
    // The URL changed by itself (back button, reset): take it over.
    if (query.search !== shownSearch.current) {
      shownSearch.current = query.search
      setSearchInput(query.search)
    }
  }, [query.search])
  useEffect(() => {
    if (searchInput === shownSearch.current) return
    const timer = setTimeout(() => {
      shownSearch.current = searchInput
      showQuery({ ...query, page: 0, search: searchInput }, { replace: true })
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput, query, showQuery])

  const clearSearch = () => {
    shownSearch.current = ''
    setSearchInput('')
    showQuery({ ...query, page: 0, search: '' }, { replace: true })
  }

  const showState = (state: string | undefined) =>
    showQuery({ ...query, page: 0, state })

  const resetFilters = () => {
    shownSearch.current = ''
    setSearchInput('')
    showQuery({ ...query, page: 0, search: '', state: undefined })
  }

  // A state in the URL that the lifecycle does not know still gets a chip, so it can be cleared.
  const chipStates: string[] = [...WORKFLOW_STATES]
  if (query.state && !chipStates.includes(query.state)) {
    chipStates.push(query.state)
  }

  const rows = table.getRowModel().rows
  const pageCount = table.getPageCount()
  const isFiltering = query.search !== '' || query.state !== undefined
  const showEmptyState =
    rows.length === 0 && !loaderData.loadFailed && !isLoading
  const first = totalElements === 0 ? 0 : query.page * query.size + 1
  const last = Math.min(totalElements, query.page * query.size + rows.length)

  const chipClass = (active: boolean) =>
    `inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm transition-colors motion-reduce:transition-none disabled:cursor-default disabled:opacity-45 ${focusRing} ${
      active
        ? 'border-slate-800 bg-slate-800 text-white'
        : 'border-slate-300 bg-white text-slate-700 enabled:hover:border-slate-400 enabled:hover:bg-slate-100'
    }`

  const pagerButtonClass = `rounded-md border border-slate-300 bg-white px-3 py-1 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:cursor-default disabled:opacity-45 disabled:hover:bg-white ${focusRing}`

  return (
    <div className="min-h-full bg-slate-50 px-4 py-6 md:px-8">
      <div className="mx-auto w-full max-w-[96rem]">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
          {t('dashboard.heading')}
        </h2>

        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="relative w-full max-w-sm">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              aria-label={t('dashboard.filterLabel')}
              placeholder={t('dashboard.filterLabel')}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className={`w-full rounded-md border border-slate-300 bg-white py-2 pr-9 pl-9 text-sm placeholder:text-slate-500 ${focusRing}`}
            />
            {searchInput !== '' && (
              <button
                type="button"
                aria-label={t('dashboard.clearFilter')}
                onClick={clearSearch}
                className={`absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-slate-600 hover:bg-slate-200 ${focusRing}`}
              >
                <CloseIcon />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label={t('dashboard.stateFilterLabel')}
            className="flex flex-wrap gap-2"
          >
            <button
              type="button"
              aria-pressed={query.state === undefined}
              onClick={() => showState(undefined)}
              className={chipClass(query.state === undefined)}
            >
              {t('dashboard.allStates')}
              <Count value={counts?.all} />
            </button>
            {chipStates.map((state) => {
              const count = counts?.byState[state]
              const active = query.state === state
              return (
                <button
                  key={state}
                  type="button"
                  aria-pressed={active}
                  disabled={count === 0 && !active}
                  onClick={() => showState(active ? undefined : state)}
                  className={chipClass(active)}
                >
                  {stateLabel(state)}
                  <Count value={count} />
                </button>
              )
            })}
          </div>
        </div>

        <p role="status" className="sr-only">
          {isLoading ? t('dashboard.loading') : ''}
        </p>

        <div
          aria-busy={isLoading}
          className={`@container mt-5 overflow-auto rounded-lg border border-slate-200 bg-white transition-opacity motion-reduce:transition-none md:max-h-[calc(100vh-17rem)] md:min-h-48 ${isLoading ? 'opacity-60' : ''}`}
        >
          <table className="w-full border-separate border-spacing-0 max-md:block">
            <thead className="max-md:sr-only">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const sorted = header.column.getIsSorted()
                    const isActions = header.column.id === 'actions'
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={
                          sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : undefined
                        }
                        className={`sticky top-0 border-b border-slate-200 bg-slate-100 px-4 py-2 text-left text-sm font-semibold whitespace-nowrap text-slate-700 ${
                          isActions ? 'right-0 z-30' : 'z-20'
                        }`}
                      >
                        {header.isPlaceholder ? null : !header.column.getCanSort() ? (
                          <span>
                            <table.FlexRender header={header} />
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={`flex w-full items-center gap-1 rounded text-left font-semibold ${focusRing}`}
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            <table.FlexRender header={header} />
                            <SortIcon direction={sorted} />
                          </button>
                        )}
                      </th>
                    )
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="max-md:block">
              {showEmptyState && (
                <tr className="max-md:block">
                  <td colSpan={columns.length} className="p-0 max-md:block">
                    <div className="sticky left-0 w-full px-6 py-10 text-center text-slate-600 md:w-[100cqw]">
                      <p>
                        {isFiltering
                          ? t('dashboard.noMatches')
                          : t('dashboard.empty')}
                      </p>
                      {isFiltering && (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className={`mt-3 rounded-md border border-slate-300 bg-white px-3 py-1 text-sm font-medium text-slate-800 hover:bg-slate-100 ${focusRing}`}
                        >
                          {t('dashboard.resetFilters')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="group relative max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-4 max-md:gap-y-1.5 max-md:border-b max-md:border-slate-200 max-md:p-4"
                >
                  {row.getAllCells().map((cell) => {
                    const header = cell.column.columnDef.header
                    const id = cell.column.id
                    const isTitle = id === 'title'
                    const isActions = id === 'actions'
                    return (
                      <td
                        key={cell.id}
                        data-label={
                          typeof header === 'string' && !isTitle && !isActions
                            ? header
                            : undefined
                        }
                        className={`border-b border-slate-200 bg-white group-hover:bg-slate-50 max-md:border-0 max-md:bg-transparent max-md:p-0 md:px-4 md:py-3 md:align-middle ${
                          CARD_COLUMNS.has(id) ? '' : 'max-md:hidden'
                        } ${
                          isTitle || isActions
                            ? ''
                            : 'max-md:before:mr-1.5 max-md:before:text-xs max-md:before:text-slate-500 max-md:before:content-[attr(data-label)]'
                        } ${
                          isTitle
                            ? 'min-w-64 max-md:w-full md:max-w-md'
                            : isActions
                              ? 'pointer-events-none max-md:mt-1 max-md:w-full md:sticky md:right-0 md:z-10 md:w-px md:whitespace-nowrap md:shadow-[-1px_0_0_0] md:shadow-slate-200'
                              : ''
                        }`}
                      >
                        <table.FlexRender cell={cell} />
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <nav
          aria-label={t('dashboard.pager.label')}
          className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-slate-700"
        >
          <p>
            {t('dashboard.pager.range', {
              from: first,
              to: last,
              total: totalElements,
            })}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              {t('dashboard.pager.pageSize')}
              <select
                value={query.size}
                onChange={(e) => table.setPageSize(Number(e.target.value))}
                className={`rounded-md border border-slate-300 bg-white px-2 py-1 ${focusRing}`}
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
              className={pagerButtonClass}
            >
              {t('dashboard.pager.previous')}
            </button>
            <span aria-live="polite" className="tabular-nums">
              {t('dashboard.pager.page', {
                page: Math.min(query.page + 1, Math.max(pageCount, 1)),
                count: Math.max(pageCount, 1),
              })}
            </span>
            <button
              type="button"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
              className={pagerButtonClass}
            >
              {t('dashboard.pager.next')}
            </button>
          </div>
        </nav>

        {stateDialogAdvisory && (
          <WorkflowStateDialog
            advisory={stateDialogAdvisory}
            onClose={() => setStateDialogAdvisory(null)}
            onChanged={(state) => {
              setStateOverrides((current) => ({
                ...current,
                [stateDialogAdvisory.advisoryId]: state,
              }))
              void revalidator.revalidate()
            }}
          />
        )}
      </div>
    </div>
  )

  function dateCell(value: string | null | undefined): ReactNode {
    return value ? (
      <time
        dateTime={value}
        title={value}
        className="text-sm whitespace-nowrap text-slate-700"
      >
        {formatDate(value, i18n.language)}
      </time>
    ) : (
      <span className="text-slate-400">{t('dashboard.noReleaseDate')}</span>
    )
  }
}

const Count: React.FC<{ value: number | undefined }> = ({ value }) => (
  <span className="tabular-nums opacity-70">{value ?? '–'}</span>
)

export default AdvisoryDashboard
