import { expect, test, type Page } from '@playwright/test'

const csaf = (version: string, title = 'Buffer overflow in Foo') => ({
  document: {
    csaf_version: '2.1',
    title,
    tracking: { version },
  },
})

const stored = (
  versionId: string,
  trackingVersion: string,
  createdAt: string,
) => ({
  versionId,
  advisoryId: 'advisory-1',
  trackingVersion,
  documentTrackingId: 'CSAFPX-2024-001',
  title: 'Buffer overflow in Foo',
  workflowState: 'Published',
  owner: 'bob',
  currentReleaseDate: '2024-01-15T08:00:00.000Z',
  createdAt,
})

const versions = [
  stored('version-2', '2.0.0', '2024-03-01T10:00:00.000000Z'),
  stored('version-1', '1.0.0', '2024-02-01T10:00:00.000000Z'),
]

async function mockBackend(
  page: Page,
  options: {
    versions?: unknown[]
    onDiff?: (url: URL) => { status: number; json: unknown }
  } = {},
) {
  await page.route(
    '**/.well-known/appspecific/de.bsi.secvisogram.json',
    (route) =>
      route.fulfill({
        json: {
          loginUrl: '/oauth2/sign_in',
          logoutUrl: '/oauth2/sign_out',
          userInfoUrl: '/oauth2/userinfo',
        },
      }),
  )
  await page.route('**/oauth2/userinfo', (route) =>
    route.fulfill({ json: { groups: [] } }),
  )
  await page.route('**/api/v1/advisories/advisory-1', (route) =>
    route.fulfill({
      json: {
        advisoryId: 'advisory-1',
        workflowState: 'Draft',
        title: 'Buffer overflow in Foo',
        owner: 'alice',
        currentReleaseDate: '2024-03-15T08:00:00.000Z',
        revision: 'rev-1',
        csaf: csaf('3.0.0'),
      },
    }),
  )
  await page.route(
    '**/api/v2/advisories/advisory-1/advisoryVersions',
    (route) => route.fulfill({ json: options.versions ?? versions }),
  )
  const diffRequests: URL[] = []
  await page.route('**/api/v2/advisories/advisory-1/diff?*', (route) => {
    const url = new URL(route.request().url())
    diffRequests.push(url)
    const answer = options.onDiff?.(url) ?? {
      status: 200,
      json: {
        advisoryId: 'advisory-1',
        from: { ref: url.searchParams.get('from'), trackingVersion: '2.0.0' },
        to: { ref: url.searchParams.get('to'), trackingVersion: '3.0.0' },
        operations: [
          {
            op: 'replace',
            path: '/document/tracking/version',
            fromValue: '2.0.0',
            value: '3.0.0',
          },
          { op: 'add', path: '/document/lang', value: 'de' },
          {
            op: 'remove',
            path: '/document/notes',
            value: [{ category: 'summary', text: 'Gone' }],
          },
        ],
      },
    }
    return route.fulfill(answer)
  })
  await page.route('**/api/v2/advisories/advisoryVersions/*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!
    const version = versions.find((v) => v.versionId === id)
    // The backend sends the advisory as it was: no versionId, no trackingVersion.
    const {
      versionId: _versionId,
      trackingVersion,
      ...advisory
    } = version ?? {}
    return version
      ? route.fulfill({
          json: { ...advisory, csaf: csaf(trackingVersion!) },
        })
      : route.fulfill({
          status: id === 'forbidden-version' ? 401 : 404,
          json: { message: 'Version not found' },
        })
  })
  return { diffRequests }
}

test('lists the current version first and the stored versions newest first', async ({
  page,
}) => {
  await mockBackend(page)

  await page.goto('/advisory-1/versions')

  const rows = page
    .getByRole('table', { name: 'Versions', exact: true })
    .getByRole('row')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(1)).toContainText('3.0.0')
  await expect(rows.nth(1)).toContainText('Current')
  await expect(rows.nth(1)).toContainText('Draft')
  await expect(rows.nth(2)).toContainText('2.0.0')
  await expect(rows.nth(2)).toContainText('Published')
  await expect(rows.nth(2)).toContainText('bob')
  await expect(rows.nth(3)).toContainText('1.0.0')
  await expect(
    page.getByRole('heading', { name: 'Versions of “Buffer overflow in Foo”' }),
  ).toBeVisible()
})

test('compares the newest stored version with the current one by default', async ({
  page,
}) => {
  const { diffRequests } = await mockBackend(page)

  await page.goto('/advisory-1/versions')

  const changes = page.getByRole('table', {
    name: 'Changes between the versions',
  })
  await expect(changes.getByRole('row')).toHaveCount(4)
  const changed = changes.getByRole('row').nth(1)
  await expect(changed).toContainText('Changed')
  await expect(changed).toContainText('/document/tracking/version')
  await expect(changed).toContainText('2.0.0')
  await expect(changed).toContainText('3.0.0')
  await expect(changes.getByRole('row').nth(2)).toContainText('Added')
  await expect(changes.getByRole('row').nth(3)).toContainText('Removed')
  await expect(changes.getByRole('row').nth(3)).toContainText('"text": "Gone"')
  expect(diffRequests.at(-1)?.searchParams.get('from')).toBe('version-2')
  expect(diffRequests.at(-1)?.searchParams.get('to')).toBe('current')
})

test('compares the two versions that were chosen and keeps them in the URL', async ({
  page,
}) => {
  const { diffRequests } = await mockBackend(page)
  await page.goto('/advisory-1/versions')

  await page.getByLabel('From').selectOption('version-1')
  await page.getByLabel('To').selectOption('version-2')
  await page.getByRole('button', { name: 'Show changes' }).click()

  await expect(page).toHaveURL(/from=version-1&to=version-2/)
  await expect
    .poll(() => diffRequests.at(-1)?.search)
    .toBe('?from=version-1&to=version-2')
  await expect(page.getByLabel('From')).toHaveValue('version-1')
  await expect(page.getByLabel('To')).toHaveValue('version-2')
})

test('says so if the two versions do not differ', async ({ page }) => {
  await mockBackend(page, {
    onDiff: () => ({
      status: 200,
      json: { advisoryId: 'advisory-1', operations: [] },
    }),
  })

  await page.goto('/advisory-1/versions')

  await expect(page.getByText('The two versions do not differ.')).toBeVisible()
  await expect(
    page.getByRole('table', { name: 'Changes between the versions' }),
  ).toHaveCount(0)
})

test('keeps the list if the changes can not be loaded', async ({ page }) => {
  await mockBackend(page, {
    onDiff: () => ({ status: 404, json: { message: 'no such version' } }),
  })

  await page.goto('/advisory-1/versions')

  await expect(page.getByRole('alert')).toHaveText(
    'The changes could not be loaded.',
  )
  await expect(
    page.getByRole('table', { name: 'Versions', exact: true }).getByRole('row'),
  ).toHaveCount(4)
})

test('keeps the list and stays logged in if the user may not view a version', async ({
  page,
}) => {
  await mockBackend(page, {
    onDiff: () => ({
      status: 401,
      json: {
        message: 'The user has no permission to view this advisory version',
      },
    }),
  })

  await page.goto('/advisory-1/versions')

  await expect(page.getByRole('alert')).toHaveText(
    'The changes could not be loaded.',
  )
  await expect(page).toHaveURL('/advisory-1/versions')
})

test('shows only the current version and no comparison if none was replaced yet', async ({
  page,
}) => {
  const { diffRequests } = await mockBackend(page, { versions: [] })

  await page.goto('/advisory-1/versions')

  await expect(page.getByText('There is no older version yet.')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Compare versions' }),
  ).toHaveCount(0)
  expect(diffRequests).toEqual([])
})

test('shows the document of a stored version, read-only', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/advisory-1/versions')

  await page
    .getByRole('row', { name: /2\.0\.0/ })
    .getByRole('link', { name: 'View' })
    .click()

  await expect(page).toHaveURL('/advisory-1/versions/version-2')
  await expect(
    page.getByRole('heading', {
      name: '“Buffer overflow in Foo”, version 2.0.0',
    }),
  ).toBeVisible()
  await expect(page.getByText('Read-only')).toBeVisible()
  await expect(page.getByLabel('CSAF document of this version')).toContainText(
    '"version": "2.0.0"',
  )
  await expect(page.locator('secvisogram-editor')).toHaveCount(0)

  await page.getByRole('link', { name: 'Back to the versions' }).click()
  await expect(page).toHaveURL('/advisory-1/versions')
})

test('shows an error and stays logged in if the user may not view the version', async ({
  page,
}) => {
  await mockBackend(page)

  await page.goto('/advisory-1/versions/forbidden-version')

  await expect(page.getByRole('heading', { name: 'Error' })).toBeVisible()
  await expect(page).toHaveURL('/advisory-1/versions/forbidden-version')
})

test('does not show a version under the URL of another advisory', async ({
  page,
}) => {
  await mockBackend(page)

  await page.goto('/other-advisory/versions/version-1')

  await expect(page.getByRole('heading', { name: '404' })).toBeVisible()
  await expect(page.getByLabel('CSAF document of this version')).toHaveCount(0)
})

test('opens the versions from the row menu of the dashboard', async ({
  page,
}) => {
  await mockBackend(page)
  await page.route(/\/api\/v2\/advisories(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        items: [
          {
            advisoryId: 'advisory-1',
            workflowState: 'Draft',
            documentTrackingId: 'CSAFPX-2024-001',
            title: 'Buffer overflow in Foo',
            owner: 'alice',
            changeable: false,
            deletable: false,
            canCreateVersion: false,
            allowedStateChanges: [],
          },
        ],
        page: 0,
        size: 50,
        totalElements: 1,
      },
    }),
  )
  await page.goto('/')

  await page
    .getByRole('row', { name: /Buffer overflow in Foo/ })
    .getByRole('button', { name: /^More actions for/ })
    .click()
  await page.getByRole('menuitem', { name: 'Show versions' }).click()

  await expect(page).toHaveURL('/advisory-1/versions')
  await expect(
    page.getByRole('heading', { name: 'Versions of “Buffer overflow in Foo”' }),
  ).toBeVisible()
})
