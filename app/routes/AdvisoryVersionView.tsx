import { href, Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { getAdvisoryVersion } from '~/auth/backend'
import { WorkflowStateBadge } from '~/components/WorkflowStateBadge'
import { focusRing, formatDate } from '~/ui'
import type { Route } from './+types/AdvisoryVersionView'
import { trackingVersionOf } from './advisoryVersions'

export const clientLoader = async ({ params }: Route.ClientLoaderArgs) => {
  const version = await getAdvisoryVersion(params.versionId)
  if (!version.ok) {
    throw new Response(version.error.message, { status: version.error.status })
  }
  // The version belongs to one advisory only; another one in the URL is a wrong link.
  if (version.data.advisoryId !== params.advisoryId) {
    throw new Response('Version not found', { status: 404 })
  }
  return { advisoryId: params.advisoryId, version: version.data }
}

const AdvisoryVersionView = ({ loaderData }: Route.ComponentProps) => {
  const { t, i18n } = useTranslation()
  const { advisoryId, version } = loaderData

  return (
    <div className="min-h-full bg-slate-50 px-4 py-6 md:px-8">
      <div className="mx-auto w-full max-w-[96rem]">
        <p className="text-sm">
          <Link
            to={href('/:advisoryId/versions', { advisoryId })}
            className={`rounded text-blue-700 underline ${focusRing}`}
          >
            {t('versions.backToVersions')}
          </Link>
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
          {t('versions.versionHeading', {
            title: version.title || t('dashboard.untitled'),
            version: trackingVersionOf(version.csaf) ?? '–',
          })}
        </h2>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-700">
          <WorkflowStateBadge
            state={version.workflowState}
            label={t(`dashboard.workflowStates.${version.workflowState}`, {
              defaultValue: version.workflowState,
            })}
          />
          <span>{t('versions.readOnly')}</span>
          <span>
            {t('versions.storedAt', {
              date: formatDate(version.createdAt, i18n.language),
            })}
          </span>
        </p>
        <pre
          aria-label={t('versions.documentLabel')}
          tabIndex={0}
          className={`mt-5 max-h-[calc(100vh-14rem)] overflow-auto rounded-lg border border-slate-200 bg-white p-4 font-mono text-xs ${focusRing}`}
        >
          {JSON.stringify(version.csaf, null, 2)}
        </pre>
      </div>
    </div>
  )
}

export default AdvisoryVersionView
