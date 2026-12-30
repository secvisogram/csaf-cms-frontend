import { Form, href, Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  getAdvisory,
  getAdvisoryDiff,
  listAdvisoryVersions,
  type AdvisoryDiff,
} from '~/auth/backend'
import { WorkflowStateBadge } from '~/components/WorkflowStateBadge'
import { focusRing, formatDate } from '~/ui'
import type { Route } from './+types/AdvisoryVersions'
import {
  chooseComparedRefs,
  toDiffRows,
  toVersionOptions,
  trackingVersionOf,
  type DiffRow,
  type VersionOption,
} from './advisoryVersions'

export const clientLoader = async ({
  params,
  request,
}: Route.ClientLoaderArgs) => {
  const [detail, versions] = await Promise.all([
    getAdvisory(params.advisoryId),
    listAdvisoryVersions(params.advisoryId),
  ])
  if (!detail.ok) {
    throw new Response(detail.error.message, { status: detail.error.status })
  }
  if (!versions.ok) {
    throw new Response(versions.error.message, {
      status: versions.error.status,
    })
  }

  const options = toVersionOptions(
    {
      trackingVersion: trackingVersionOf(detail.data.csaf),
      workflowState: detail.data.workflowState,
      currentReleaseDate: detail.data.currentReleaseDate ?? null,
      owner: detail.data.owner,
    },
    versions.data,
  )
  const refs = chooseComparedRefs(new URL(request.url).searchParams, options)

  // A version the user may not view (401 with a message) or that is gone fails the diff only, not the page.
  let diff: AdvisoryDiff | undefined
  let diffFailed = false
  if (refs.from !== undefined) {
    const result = await getAdvisoryDiff(
      params.advisoryId,
      refs.from,
      refs.to,
    ).catch(() => undefined)
    if (result?.ok) diff = result.data
    else diffFailed = true
  }

  return {
    advisoryId: params.advisoryId,
    title: detail.data.title ?? null,
    options,
    refs,
    diff,
    diffFailed,
  }
}

const KIND_CLASS: Record<DiffRow['kind'], string> = {
  added: 'bg-emerald-50 text-emerald-900',
  removed: 'bg-red-50 text-red-900',
  changed: 'bg-amber-50 text-amber-900',
  other: 'bg-slate-50 text-slate-900',
}

const DiffValue: React.FC<{ value: string | undefined }> = ({ value }) =>
  value === undefined ? (
    <span className="text-slate-400">–</span>
  ) : (
    <pre className="max-h-64 overflow-auto font-mono text-xs whitespace-pre-wrap break-words">
      {value}
    </pre>
  )

const AdvisoryVersions = ({ loaderData }: Route.ComponentProps) => {
  const { t, i18n } = useTranslation()
  const { advisoryId, title, options, refs, diff, diffFailed } = loaderData
  const optionLabel = (option: VersionOption) =>
    option.isCurrent
      ? t('versions.currentOption', { version: option.trackingVersion ?? '–' })
      : t('versions.storedOption', {
          version: option.trackingVersion ?? '–',
          date: option.storedAt
            ? formatDate(option.storedAt, i18n.language)
            : '–',
        })
  const rows = diff ? toDiffRows(diff.operations) : []
  const linkClass = `rounded text-blue-700 underline ${focusRing}`

  return (
    <div className="min-h-full bg-slate-50 px-4 py-6 md:px-8">
      <div className="mx-auto w-full max-w-[96rem]">
        <p className="text-sm">
          <Link to={href('/')} className={linkClass}>
            {t('versions.backToDashboard')}
          </Link>
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
          {t('versions.heading', { title: title || t('dashboard.untitled') })}
        </h2>

        <div className="mt-5 overflow-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full border-separate border-spacing-0">
            <caption className="sr-only">{t('versions.listLabel')}</caption>
            <thead>
              <tr>
                {[
                  'trackingVersion',
                  'workflowState',
                  'currentReleaseDate',
                  'owner',
                  'storedAt',
                  'actions',
                ].map((column) => (
                  <th
                    key={column}
                    scope="col"
                    className="border-b border-slate-200 bg-slate-100 px-4 py-2 text-left text-sm font-semibold whitespace-nowrap text-slate-700"
                  >
                    {t(`versions.columns.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {options.map((option) => (
                <tr key={option.ref} className="hover:bg-slate-50">
                  <td className="border-b border-slate-200 px-4 py-3 text-sm text-slate-800">
                    {option.trackingVersion ?? '–'}
                    {option.isCurrent && (
                      <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 text-xs text-white">
                        {t('versions.current')}
                      </span>
                    )}
                  </td>
                  <td className="border-b border-slate-200 px-4 py-3">
                    <WorkflowStateBadge
                      state={option.workflowState}
                      label={t(
                        `dashboard.workflowStates.${option.workflowState}`,
                        {
                          defaultValue: option.workflowState,
                        },
                      )}
                    />
                  </td>
                  <td className="border-b border-slate-200 px-4 py-3 text-sm whitespace-nowrap text-slate-700">
                    {option.currentReleaseDate
                      ? formatDate(option.currentReleaseDate, i18n.language)
                      : '–'}
                  </td>
                  <td className="border-b border-slate-200 px-4 py-3 text-sm text-slate-700">
                    {option.owner ?? '–'}
                  </td>
                  <td className="border-b border-slate-200 px-4 py-3 text-sm whitespace-nowrap text-slate-700">
                    {option.storedAt
                      ? formatDate(option.storedAt, i18n.language)
                      : '–'}
                  </td>
                  <td className="border-b border-slate-200 px-4 py-3 text-sm">
                    {option.isCurrent ? (
                      <span className="text-slate-400">–</span>
                    ) : (
                      <Link
                        to={href('/:advisoryId/versions/:versionId', {
                          advisoryId,
                          versionId: option.ref,
                        })}
                        className={linkClass}
                      >
                        {t('versions.view')}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {options.length === 1 && (
          <p className="mt-3 text-sm text-slate-600">{t('versions.noOlder')}</p>
        )}

        {options.length > 1 && (
          <section aria-labelledby="compare-heading" className="mt-8">
            <h3
              id="compare-heading"
              className="text-lg font-semibold text-slate-900"
            >
              {t('versions.compare')}
            </h3>
            <Form
              method="get"
              className="mt-3 flex flex-wrap items-end gap-4 text-sm"
            >
              {(['from', 'to'] as const).map((name) => (
                <label key={name} className="flex flex-col gap-1">
                  {t(`versions.${name}`)}
                  <select
                    name={name}
                    defaultValue={refs[name]}
                    key={`${name}-${refs[name]}`}
                    className={`rounded-md border border-slate-300 bg-white px-3 py-1.5 ${focusRing}`}
                  >
                    {options.map((option) => (
                      <option key={option.ref} value={option.ref}>
                        {optionLabel(option)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button
                type="submit"
                className={`rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-100 ${focusRing}`}
              >
                {t('versions.showChanges')}
              </button>
            </Form>

            {diffFailed && (
              <p role="alert" className="mt-4 text-sm text-red-700">
                {t('versions.diffFailed')}
              </p>
            )}
            {diff && rows.length === 0 && (
              <p className="mt-4 text-sm text-slate-600">
                {t('versions.noChanges')}
              </p>
            )}
            {rows.length > 0 && (
              <div className="mt-4 overflow-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full border-separate border-spacing-0">
                  <caption className="sr-only">
                    {t('versions.changesLabel')}
                  </caption>
                  <thead>
                    <tr>
                      {['change', 'path', 'before', 'after'].map((column) => (
                        <th
                          key={column}
                          scope="col"
                          className="border-b border-slate-200 bg-slate-100 px-4 py-2 text-left text-sm font-semibold text-slate-700"
                        >
                          {t(`versions.diffColumns.${column}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={`${row.path}-${index}`}>
                        <td
                          className={`border-b border-slate-200 px-4 py-2 align-top text-sm font-medium whitespace-nowrap ${KIND_CLASS[row.kind]}`}
                        >
                          {t(`versions.kinds.${row.kind}`)}
                        </td>
                        <td className="border-b border-slate-200 px-4 py-2 align-top font-mono text-xs break-all text-slate-800">
                          {row.path}
                        </td>
                        <td className="border-b border-slate-200 px-4 py-2 align-top">
                          <DiffValue value={row.before} />
                        </td>
                        <td className="border-b border-slate-200 px-4 py-2 align-top">
                          <DiffValue value={row.after} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

export default AdvisoryVersions
