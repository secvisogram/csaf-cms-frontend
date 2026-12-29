import React, { useEffect, useMemo, useState } from 'react'
import { href, redirect, useLoaderData, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { getAppConfig } from '~/auth/appConfig'
import {
  createAdvisory,
  getTemplate,
  isVulnIdAutoassignEnabled,
} from '~/auth/backend'
import { canCreateDocuments, getUserInfo } from '~/auth/userInfo'
import { BLANK_DOCUMENT } from '~/blankDocument'
import { EditorPageLayout } from '~/components/EditorPageLayout'
import { SaveFooter, type SaveFields } from '~/components/SaveFooter'
import { useNotification } from '~/notifications/NotificationContext'
import { useEditorHost } from '~/useEditorHost'
import {
  isDocumentDirty,
  useUnsavedChangesGuard,
} from '~/useUnsavedChangesGuard'
import type { Route } from './+types/NewPage'

export const clientLoader = async ({ request }: Route.ClientLoaderArgs) => {
  const [userInfo, appConfig, autoAssignVulnId] = await Promise.all([
    getUserInfo(),
    getAppConfig(),
    isVulnIdAutoassignEnabled(),
  ])
  if (!canCreateDocuments(userInfo)) throw redirect(href('/'))

  const templateId = new URL(request.url).searchParams.get('template')
  let seed: unknown = structuredClone(BLANK_DOCUMENT)
  if (templateId) {
    const template = await getTemplate(templateId)
    if (!template.ok) {
      throw new Response(template.error.message, {
        status: template.error.status,
      })
    }
    seed = template.data
  }
  return { seed, validatorUrl: appConfig.validatorUrl, autoAssignVulnId }
}

const NewPage: React.FC = () => {
  const data = useLoaderData<typeof clientLoader>()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { notify } = useNotification()
  const { editorRef, doc, valid } = useEditorHost(
    data.seed,
    data.validatorUrl,
    data.autoAssignVulnId,
  )
  const [savedDoc, setSavedDoc] = useState(data.seed)
  const isDirty = useMemo(() => isDocumentDirty(doc, savedDoc), [doc, savedDoc])
  const { bypassNavigationTo } = useUnsavedChangesGuard(isDirty)
  const heading = t('newPage.heading')

  useEffect(() => {
    setSavedDoc(data.seed)
  }, [data.seed])

  const save = async ({ summary, legacyVersion }: SaveFields) => {
    const result = await createAdvisory({
      csaf: doc,
      summary,
      ...(legacyVersion.trim() ? { legacyVersion } : {}),
    }).catch(() => undefined)
    if (!result?.ok) {
      notify({ reason: 'newPage.saveFailed', variant: 'error' })
      return false
    }
    notify({ reason: 'newPage.saved', variant: 'success' })
    setSavedDoc(doc)
    const editPath = href('/:advisoryId/edit', {
      advisoryId: result.data.id,
    })
    bypassNavigationTo(editPath)
    await navigate(editPath, {
      replace: true,
    })
    return true
  }

  return (
    <EditorPageLayout editorRef={editorRef} heading={heading}>
      <pre data-testid="new_page_tracked_doc" hidden>
        {JSON.stringify(doc)}
      </pre>
      <SaveFooter heading={heading} valid={valid} onSave={save} />
    </EditorPageLayout>
  )
}

export function ErrorBoundary() {
  const { t } = useTranslation()
  return (
    <main className="pt-4 p-4 container mx-auto">
      <p role="alert">{t('newPage.loadFailed')}</p>
    </main>
  )
}

export default NewPage
