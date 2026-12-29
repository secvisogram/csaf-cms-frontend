import React, { useEffect, useMemo, useState } from 'react'
import { useLoaderData } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  getAdvisory,
  isVulnIdAutoassignEnabled,
  updateAdvisory,
} from '~/auth/backend'
import { getAppConfig } from '~/auth/appConfig'
import { EditorPageLayout } from '~/components/EditorPageLayout'
import { SaveFooter, type SaveFields } from '~/components/SaveFooter'
import { useNotification } from '~/notifications/NotificationContext'
import { useEditorHost } from '~/useEditorHost'
import {
  isDocumentDirty,
  useUnsavedChangesGuard,
} from '~/useUnsavedChangesGuard'
import type { Route } from './+types/EditPage'

export const clientLoader = async ({ params }: Route.ClientLoaderArgs) => {
  const [detail, appConfig, autoAssignVulnId] = await Promise.all([
    getAdvisory(params.advisoryId),
    getAppConfig(),
    isVulnIdAutoassignEnabled(),
  ])
  if (!detail.ok) {
    throw new Response(detail.error.message, { status: detail.error.status })
  }
  return {
    advisoryId: params.advisoryId,
    revision: detail.data.revision,
    csaf: detail.data.csaf,
    validatorUrl: appConfig.validatorUrl,
    autoAssignVulnId,
  }
}

const EditPage: React.FC = () => {
  const data = useLoaderData<typeof clientLoader>()
  const { t } = useTranslation()
  const { editorRef, doc, valid } = useEditorHost(
    data.csaf,
    data.validatorUrl,
    data.autoAssignVulnId,
  )
  const [savedDoc, setSavedDoc] = useState(data.csaf)
  const isDirty = useMemo(() => isDocumentDirty(doc, savedDoc), [doc, savedDoc])
  useUnsavedChangesGuard(isDirty)
  const heading = `${t('editPage.heading')} ${data.advisoryId}`
  const [revision, setRevision] = useState(data.revision)
  const { notify } = useNotification()

  useEffect(() => {
    setRevision(data.revision)
    setSavedDoc(data.csaf)
  }, [data.csaf, data.revision])

  const save = async ({ summary, legacyVersion }: SaveFields) => {
    const result = await updateAdvisory(data.advisoryId, revision, {
      csaf: doc,
      summary,
      ...(legacyVersion.trim() ? { legacyVersion } : {}),
    }).catch(() => undefined)
    if (!result?.ok) {
      notify({ reason: 'saveFooter.saveFailed', variant: 'error' })
      return false
    }
    setRevision(result.data.revision)
    setSavedDoc(doc)
    notify({ reason: 'saveFooter.saved', variant: 'success' })
    return true
  }

  return (
    <EditorPageLayout editorRef={editorRef} heading={heading}>
      {/* Test-only seam for the tracked doc/validity state; ticket 18 reads this for Save. */}
      <pre data-testid="edit_page_tracked_doc" hidden>
        {JSON.stringify(doc)}
      </pre>
      <p data-testid="edit_page_tracked_valid" hidden>
        {String(valid)}
      </p>
      <SaveFooter heading={heading} valid={valid} onSave={save} />
    </EditorPageLayout>
  )
}

export default EditPage
