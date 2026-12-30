import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  changeWorkflowState,
  changeWorkflowStateWithFreshRevision,
  createAdvisory,
  createNewVersion,
  createNewVersionWithFreshRevision,
  deleteAdvisory,
  deleteAdvisoryWithFreshRevision,
  getAbout,
  getAdvisory,
  getAdvisoryDiff,
  getAdvisoryVersion,
  getTemplate,
  listAdvisoryVersions,
  listAdvisoryPage,
  listTemplates,
  updateAdvisory,
} from './backend'

function mockFetchResolving(status: number, body: unknown) {
  const fetchMock = vi.fn(
    async () => new Response(JSON.stringify(body), { status }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function mockFetchResolvingText(status: number, body: string) {
  const fetchMock = vi.fn(
    async () =>
      new Response(body, {
        status,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('typed backend client', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('listAdvisoryPage GETs /api/v2/advisories with page, size and sort', async () => {
    const page = {
      items: [{ advisoryId: '1' }],
      page: 0,
      size: 50,
      totalElements: 1,
    }
    const fetchMock = mockFetchResolving(200, page)

    const result = await listAdvisoryPage({
      page: 2,
      size: 25,
      sort: ['title,asc'],
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v2/advisories?page=2&size=25&sort=title%2Casc',
      undefined,
    )
    expect(result).toEqual({ ok: true, data: page })
  })

  it('listAdvisoryPage sends the filter expression as one encoded parameter', async () => {
    const fetchMock = mockFetchResolving(200, { items: [] })
    const expression = '{"type":"Operator","value":"a&b"}'

    await listAdvisoryPage({ page: 0, size: -1, expression })

    const url = new URL(
      (fetchMock.mock.calls[0] as unknown as [string])[0],
      'http://localhost',
    )
    expect(url.pathname).toBe('/api/v2/advisories')
    expect(url.searchParams.get('size')).toBe('-1')
    expect(url.searchParams.get('expression')).toBe(expression)
    expect(url.searchParams.has('sort')).toBe(false)
  })

  it('getAdvisory GETs /api/v1/advisories/{id}', async () => {
    const fetchMock = mockFetchResolving(200, {
      advisoryId: '1',
      revision: 'rev-1',
    })

    await getAdvisory('1')

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/advisories/1', undefined)
  })

  it('listAdvisoryVersions GETs /api/v2/advisories/{id}/advisoryVersions', async () => {
    const versions = [{ versionId: 'v1', advisoryId: 'a/1' }]
    const fetchMock = mockFetchResolving(200, versions)

    const result = await listAdvisoryVersions('a/1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v2/advisories/a%2F1/advisoryVersions',
      undefined,
    )
    expect(result).toEqual({ ok: true, data: versions })
  })

  it('getAdvisoryVersion GETs /api/v2/advisories/advisoryVersions/{versionId}', async () => {
    const version = { versionId: 'v1', csaf: {} }
    const fetchMock = mockFetchResolving(200, version)

    const result = await getAdvisoryVersion('v1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v2/advisories/advisoryVersions/v1',
      undefined,
    )
    expect(result).toEqual({ ok: true, data: version })
  })

  it('getAdvisoryDiff GETs the diff with from and to as query parameters', async () => {
    const diff = { advisoryId: 'a1', operations: [] }
    const fetchMock = mockFetchResolving(200, diff)

    const result = await getAdvisoryDiff('a1', 'v1', 'current')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v2/advisories/a1/diff?from=v1&to=current',
      undefined,
    )
    expect(result).toEqual({ ok: true, data: diff })
  })

  it('getAdvisoryDiff surfaces a version the user may not view as an error result', async () => {
    mockFetchResolving(404, {
      message: 'Advisory a1 has no version with ID v9',
    })

    const result = await getAdvisoryDiff('a1', 'v9', 'current')

    expect(result).toMatchObject({
      ok: false,
      error: { status: 404, message: 'Advisory a1 has no version with ID v9' },
    })
  })

  it('createAdvisory POSTs the csaf/summary/legacyVersion payload', async () => {
    const fetchMock = mockFetchResolving(200, { id: '1', revision: 'rev-1' })

    const result = await createAdvisory({
      csaf: { title: 'doc' },
      summary: 'first',
      legacyVersion: '1.0',
    })

    expect(result).toEqual({ ok: true, data: { id: '1', revision: 'rev-1' } })
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/advisories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csaf: { title: 'doc' },
        summary: 'first',
        legacyVersion: '1.0',
      }),
    })
  })

  it('updateAdvisory PATCHes with the revision threaded as a query param', async () => {
    const fetchMock = mockFetchResolving(200, { revision: 'rev-2' })

    await updateAdvisory('1', 'rev-1', {
      csaf: { title: 'doc' },
      summary: 'update',
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/advisories/1?revision=rev-1',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csaf: { title: 'doc' }, summary: 'update' }),
      },
    )
  })

  it('deleteAdvisory DELETEs with the revision as a query param', async () => {
    const fetchMock = mockFetchResolving(200, null)

    await deleteAdvisory('1', 'rev-1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/advisories/1?revision=rev-1',
      {
        method: 'DELETE',
      },
    )
  })

  it('deleteAdvisoryWithFreshRevision fetches the revision before DELETEing with it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ advisoryId: '1', revision: 'rev-9' }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await deleteAdvisoryWithFreshRevision('1')

    expect(result).toEqual({ ok: true, data: null })
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/advisories/1',
      undefined,
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/advisories/1?revision=rev-9',
      { method: 'DELETE' },
    )
  })

  it('deleteAdvisoryWithFreshRevision does not DELETE when the revision fetch fails', async () => {
    const fetchMock = mockFetchResolving(404, { message: 'gone' })

    const result = await deleteAdvisoryWithFreshRevision('1')

    expect(result.ok).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('changeWorkflowState PATCHes with options as query params and resolves the new revision', async () => {
    const fetchMock = mockFetchResolvingText(200, '2-def')

    const result = await changeWorkflowState('1', 'Published', 'rev-1', {
      documentTrackingStatus: 'Final',
      proposedTime: '2026-01-01T00:00:00Z',
    })

    expect(result).toEqual({ ok: true, data: '2-def' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/advisories/1/workflowstate/Published?revision=rev-1&documentTrackingStatus=Final&proposedTime=2026-01-01T00%3A00%3A00Z',
      { method: 'PATCH' },
    )
  })

  it('changeWorkflowState sends only the revision when no options are given', async () => {
    const fetchMock = mockFetchResolvingText(200, '2-def')

    await changeWorkflowState('1', 'Review', 'rev-1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/advisories/1/workflowstate/Review?revision=rev-1',
      { method: 'PATCH' },
    )
  })

  it('changeWorkflowStateWithFreshRevision fetches the revision before PATCHing with it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ advisoryId: '1', revision: 'rev-9' }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response('10-xyz', {
          status: 200,
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    const result = await changeWorkflowStateWithFreshRevision('1', 'Review')

    expect(result).toEqual({ ok: true, data: '10-xyz' })
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/advisories/1',
      undefined,
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/advisories/1/workflowstate/Review?revision=rev-9',
      { method: 'PATCH' },
    )
  })

  it('changeWorkflowStateWithFreshRevision does not PATCH when the revision fetch fails', async () => {
    const fetchMock = mockFetchResolving(404, { message: 'gone' })

    const result = await changeWorkflowStateWithFreshRevision('1', 'Review')

    expect(result.ok).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('createNewVersion PATCHes with the revision as a query param and resolves the new revision', async () => {
    const fetchMock = mockFetchResolvingText(200, '3-ghi')

    const result = await createNewVersion('1', 'rev-1')

    expect(result).toEqual({ ok: true, data: '3-ghi' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/advisories/1/createNewVersion?revision=rev-1',
      {
        method: 'PATCH',
      },
    )
  })

  it('createNewVersionWithFreshRevision fetches the revision before PATCHing with it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ advisoryId: '1', revision: 'rev-9' }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response('10-xyz', {
          status: 200,
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    const result = await createNewVersionWithFreshRevision('1')

    expect(result).toEqual({ ok: true, data: '10-xyz' })
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/advisories/1',
      undefined,
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/advisories/1/createNewVersion?revision=rev-9',
      { method: 'PATCH' },
    )
  })

  it('createNewVersionWithFreshRevision does not PATCH when the revision fetch fails', async () => {
    const fetchMock = mockFetchResolving(404, { message: 'gone' })

    const result = await createNewVersionWithFreshRevision('1')

    expect(result.ok).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('listTemplates GETs /api/v1/advisories/templates', async () => {
    const fetchMock = mockFetchResolving(200, [{ templateId: 't1' }])

    await listTemplates()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/advisories/templates',
      undefined,
    )
  })

  it('getTemplate GETs /api/v1/advisories/templates/{id}', async () => {
    const fetchMock = mockFetchResolving(200, { csaf: {} })

    await getTemplate('t1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/advisories/templates/t1',
      undefined,
    )
  })

  it('getAbout GETs /api/v1/about', async () => {
    const fetchMock = mockFetchResolving(200, { version: '1.0.0' })

    await getAbout()

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/about', undefined)
  })

  it('surfaces a non-2xx response as a typed { ok: false, error } result', async () => {
    mockFetchResolving(409, { message: 'stale revision' })

    const result = await updateAdvisory('1', 'rev-1', {
      csaf: {},
      summary: 'x',
    })

    expect(result).toEqual({
      ok: false,
      error: {
        status: 409,
        message: 'stale revision',
        body: { message: 'stale revision' },
      },
    })
  })
})
