import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test'
import {
  answerList,
  LIST_URL,
  mockAdvisoryList,
  pageRequests,
} from './advisoryList'

const advisories = [
  {
    advisoryId: 'advisory-1',
    workflowState: 'Draft',
    documentTrackingId: 'CSAFPX-2024-001',
    title: 'Buffer overflow in Foo',
    owner: 'alice',
    changeable: true,
    deletable: true,
    canCreateVersion: true,
    allowedStateChanges: [],
    currentReleaseDate: '2024-01-15',
    trackingVersion: '1.0.0',
    trackingStatus: 'interim',
    publisherName: 'Foo Inc.',
    critical: 9.8,
    lastUpdated: '2026-11-19T10:27:08.200971Z',
    lastUpdatedBy: 'editor1',
    createdAt: '2026-08-10T13:47:22.113435Z',
  },
  {
    advisoryId: 'advisory-2',
    workflowState: 'Approved',
    documentTrackingId: 'CSAFPX-2024-002',
    title: 'Authentication bypass in Bar',
    owner: 'bob',
    changeable: false,
    deletable: false,
    canCreateVersion: false,
    allowedStateChanges: [],
    currentReleaseDate: '2024-02-20',
    trackingVersion: '2.1.0',
    trackingStatus: 'final',
    publisherName: null,
    critical: null,
    lastUpdated: '2026-10-01T08:00:00Z',
    lastUpdatedBy: 'reviewer1',
    createdAt: '2026-09-01T08:00:00Z',
  },
]

/** Opens the row's overflow menu and returns the menu item with the given name. */
async function menuItem(row: Locator, name: string) {
  await row.getByRole('button', { name: /^More actions for/ }).click()
  return row.page().getByRole('menuitem', { name })
}

let list: Awaited<ReturnType<typeof mockAdvisoryList>>

test.beforeEach(async ({ page }) => {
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
  list = await mockAdvisoryList(page, advisories)
  await page.route('**/api/v1/advisories/advisory-1', (route) =>
    route.fulfill({
      json: {
        ...advisories[0],
        revision: 'rev-1',
        csaf: { document: { csaf_version: '2.1' } },
      },
    }),
  )
})

test('renders advisory rows with the expected columns, each linking to its edit page', async ({
  page,
}) => {
  await page.goto('/')

  for (const name of [
    'Title',
    'Tracking ID',
    'Version',
    'Workflow State',
    'Access',
    'Tracking Status',
    'Owner',
    'Publisher',
    'CVSS Score',
    'Current Release Date',
    'Last Modified',
    'Last Modified By',
    'Created',
    'Actions',
  ]) {
    await expect(
      page.getByRole('columnheader', { name, exact: true }),
    ).toBeVisible()
  }

  const row = page.getByRole('row', { name: /Buffer overflow in Foo/ })
  await expect(row.getByText('CSAFPX-2024-001')).toBeVisible()
  await expect(row.getByText('Draft')).toBeVisible()
  await expect(row.getByText('alice')).toBeVisible()
  await expect(row.getByText('Jan 15, 2024')).toBeVisible()

  await row.getByRole('link', { name: 'Buffer overflow in Foo' }).click()
  await expect(page).toHaveURL('/advisory-1/edit')
})

test('shows the additional columns, and a dash for missing values', async ({
  page,
}) => {
  await page.goto('/')

  const foo = page.getByRole('row', { name: /Buffer overflow in Foo/ })
  await expect(foo.getByText('1.0.0')).toBeVisible()
  await expect(foo.getByText('interim')).toBeVisible()
  await expect(foo.getByText('Foo Inc.')).toBeVisible()
  await expect(foo.getByText('9.8')).toBeVisible()
  await expect(foo.getByText('editor1')).toBeVisible()
  await expect(
    foo.locator('td[data-label="Last Modified"] time'),
  ).toHaveAttribute('datetime', '2026-11-19T10:27:08.200971Z')
  await expect(foo.locator('td[data-label="Created"] time')).toContainText(
    'Aug 10, 2026',
  )

  const bar = page.getByRole('row', { name: /Authentication bypass in Bar/ })
  await expect(bar.locator('td[data-label="Publisher"]')).toHaveText('–')
  await expect(bar.locator('td[data-label="CVSS Score"]')).toHaveText('–')
})

test('loads the first page sorted by the last change, newest first', async ({
  page,
}) => {
  await page.goto('/')

  await expect(page.getByRole('row')).toHaveCount(3)
  const [request] = pageRequests(list.requests)
  expect(request?.searchParams.get('page')).toBe('0')
  expect(request?.searchParams.get('size')).toBe('50')
  expect(request?.searchParams.getAll('sort')).toEqual(['lastUpdated,desc'])
  expect(request?.searchParams.has('expression')).toBe(false)
  await expect(
    page.getByRole('columnheader', { name: 'Last Modified', exact: true }),
  ).toHaveAttribute('aria-sort', 'descending')
})

test('searches on the server and keeps the text in the URL', async ({
  page,
}) => {
  await page.goto('/')

  await page.getByRole('textbox', { name: 'Filter advisories' }).fill('bob')

  await expect(
    page.getByRole('row', { name: /Authentication bypass in Bar/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('row', { name: /Buffer overflow in Foo/ }),
  ).not.toBeVisible()
  await expect(page).toHaveURL('/?q=bob')
  const request = pageRequests(list.requests).at(-1)!
  const expression = JSON.parse(request.searchParams.get('expression')!)
  expect(expression.type).toBe('OR')
  expect(expression.expressions.map((e: any) => e.selector)).toContainEqual([
    'csaf',
    'document',
    'title',
  ])
  expect(
    expression.expressions.every(
      (e: any) => e.operatorType === 'ContainsIgnoreCase' && e.value === 'bob',
    ),
  ).toBe(true)
})

test('searches in the CVE IDs, the aliases and the publisher too', async ({
  page,
}) => {
  await mockAdvisoryList(page, [
    { ...advisories[0]!, cves: ['CVE-2024-0001'] },
    { ...advisories[1]!, aliases: ['ALIAS-9'] },
  ])
  await page.goto('/')
  const search = page.getByRole('textbox', { name: 'Filter advisories' })

  await search.fill('cve-2024')
  await expect(page.getByRole('row')).toHaveCount(2)
  await expect(
    page.getByRole('row', { name: /Buffer overflow in Foo/ }),
  ).toBeVisible()

  await search.fill('alias-9')
  await expect(
    page.getByRole('row', { name: /Authentication bypass in Bar/ }),
  ).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(2)

  await search.fill('foo inc')
  await expect(
    page.getByRole('row', { name: /Buffer overflow in Foo/ }),
  ).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(2)
})

test('searches in the category, version, TLP, publisher and revision history too', async ({
  page,
}) => {
  await mockAdvisoryList(page, [
    {
      ...advisories[0]!,
      category: 'csaf_security_advisory',
      csafVersion: '2.1',
      tlp: 'AMBER',
      publisherCategory: 'vendor',
      publisherNamespace: 'https://foo.example',
      revisionNumbers: ['0.9.1', '1.0.0'],
      revisionSummaries: ['Initial text of the advisory'],
    },
    {
      ...advisories[1]!,
      category: 'csaf_vex',
      csafVersion: '2.0',
      tlp: 'WHITE',
      publisherCategory: 'coordinator',
      publisherNamespace: 'https://bar.example',
      revisionNumbers: ['7', '8'],
      revisionSummaries: ['Fixed typos', 'Added products'],
    },
  ])
  await page.goto('/')
  const search = page.getByRole('textbox', { name: 'Filter advisories' })
  const foo = page.getByRole('row', { name: /Buffer overflow in Foo/ })
  const bar = page.getByRole('row', { name: /Authentication bypass in Bar/ })

  for (const [text, row] of [
    ['security_advisory', foo],
    ['2.0', bar],
    ['amber', foo],
    ['vendor', foo],
    ['foo.example', foo],
    ['interim', foo],
    ['0.9.1', foo],
    ['initial text', foo],
    ['csaf_vex', bar],
    ['coordinator', bar],
    ['final', bar],
    ['8', bar],
    ['added products', bar],
  ] as const) {
    await search.fill(text)
    await expect(row, text).toBeVisible()
    await expect(page.getByRole('row'), text).toHaveCount(2)
  }
})

test('sends one request after the user stopped typing', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('row')).toHaveCount(3)
  const before = pageRequests(list.requests).length

  await page
    .getByRole('textbox', { name: 'Filter advisories' })
    .pressSequentially('alice', { delay: 40 })

  await expect(page).toHaveURL('/?q=alice')
  await expect(page.getByRole('row')).toHaveCount(2)
  expect(pageRequests(list.requests).length - before).toBe(1)
})

test('sorts rows on the server by clicking a column header', async ({
  page,
}) => {
  await page.goto('/')

  await page.getByRole('columnheader', { name: 'Title', exact: true }).click()

  const rows = page.getByRole('row')
  // rows.nth(0) is the header row
  await expect(rows.nth(1)).toContainText('Authentication bypass in Bar')
  await expect(rows.nth(2)).toContainText('Buffer overflow in Foo')
  await expect(page).toHaveURL('/?sort=title%2Casc')
  expect(
    pageRequests(list.requests).at(-1)?.searchParams.getAll('sort'),
  ).toEqual(['title,asc'])

  await page.getByRole('columnheader', { name: 'Title', exact: true }).click()

  await expect(rows.nth(1)).toContainText('Buffer overflow in Foo')
  await expect(rows.nth(2)).toContainText('Authentication bypass in Bar')
  await expect(
    page.getByRole('columnheader', { name: 'Title', exact: true }),
  ).toHaveAttribute('aria-sort', 'descending')
})

test('sorts the tracking ID by the API field trackingId, and dates newest first', async ({
  page,
}) => {
  await page.goto('/')

  await page.getByRole('button', { name: 'Tracking ID', exact: true }).click()
  await expect
    .poll(() => pageRequests(list.requests).at(-1)?.searchParams.get('sort'))
    .toBe('trackingId,asc')

  await page.getByRole('button', { name: 'Created', exact: true }).click()
  await expect
    .poll(() => pageRequests(list.requests).at(-1)?.searchParams.get('sort'))
    .toBe('createdAt,desc')
})

test('every other column except Access and Actions is sortable', async ({
  page,
}) => {
  await page.goto('/')

  for (const name of [
    'Title',
    'Tracking ID',
    'Version',
    'Workflow State',
    'Tracking Status',
    'Owner',
    'Publisher',
    'CVSS Score',
    'Current Release Date',
    'Last Modified',
    'Last Modified By',
    'Created',
  ]) {
    await expect(
      page.getByRole('columnheader', { name, exact: true }).getByRole('button'),
    ).toHaveCount(1)
  }
})

test.describe('workflow-state change', () => {
  const changeable = {
    ...advisories[0]!,
    allowedStateChanges: [
      'Review',
      'RfPublication',
      'AutoPublish',
      'Published',
    ],
  }

  /** The mocked list and detail reflect a state change once the PATCH succeeded, like the real backend. */
  async function mockWorkflowBackend(page: Page, patchStatus: number) {
    const calls: string[] = []
    let workflowState = 'Draft'
    await page
      .context()
      .addCookies([
        { name: 'XSRF-TOKEN', value: 'token', domain: 'localhost', path: '/' },
      ])
    const workflowList = await mockAdvisoryList(page, [
      { ...changeable, workflowState },
      advisories[1]!,
    ])
    await page.route('**/api/v1/advisories/advisory-1', (route) => {
      calls.push('GET detail')
      return route.fulfill({
        json: { ...changeable, workflowState, revision: 'rev-2', csaf: {} },
      })
    })
    await page.route(
      '**/api/v1/advisories/advisory-1/workflowstate/**',
      (route) => {
        const url = new URL(route.request().url())
        calls.push(`PATCH ${url.pathname}${url.search}`)
        if (patchStatus !== 200) {
          return route.fulfill({ status: patchStatus, json: { message: 'x' } })
        }
        workflowState = url.pathname.split('/').pop() ?? workflowState
        workflowList.items = [{ ...changeable, workflowState }, advisories[1]!]
        return route.fulfill({
          status: 200,
          contentType: 'text/plain',
          body: 'rev-3',
        })
      },
    )
    return calls
  }

  test('changes the state with a fresh revision and updates the row', async ({
    page,
  }) => {
    const calls = await mockWorkflowBackend(page, 200)
    await page.goto('/')

    const row = page.getByRole('row', { name: /Buffer overflow in Foo/ })
    await expect(row.getByText('Draft')).toBeVisible()
    await (await menuItem(row, 'Change state')).click()

    const dialog = page.getByRole('dialog', { name: 'Change workflow state' })
    const options = await dialog
      .getByLabel('New workflow state')
      .locator('option')
      .allTextContents()
    expect(options).toEqual([
      '-- Choose --',
      'Review',
      'RfPublication',
      'AutoPublish',
      'Published',
    ])

    await dialog.getByLabel('New workflow state').selectOption('Review')
    await dialog.getByRole('button', { name: 'Change', exact: true }).click()

    await expect(row.getByText('Review')).toBeVisible()
    await expect(row.getByText('Draft')).not.toBeVisible()
    await expect(
      page.getByRole('status').filter({ hasText: 'Workflow state changed' }),
    ).toBeVisible()
    await expect(dialog).not.toBeVisible()
    expect(calls.slice(0, 2)).toEqual([
      'GET detail',
      'PATCH /api/v1/advisories/advisory-1/workflowstate/Review?revision=rev-2',
    ])
  })

  test('sends the tracking status and the prefilled release date when publishing', async ({
    page,
  }) => {
    const calls = await mockWorkflowBackend(page, 200)
    await page.goto('/')

    await (
      await menuItem(
        page.getByRole('row', { name: /Buffer overflow in Foo/ }),
        'Change state',
      )
    ).click()
    const dialog = page.getByRole('dialog', { name: 'Change workflow state' })
    await dialog.getByLabel('New workflow state').selectOption('Published')
    await dialog.getByLabel('Document tracking status').selectOption('Final')
    await dialog.getByRole('button', { name: 'Change', exact: true }).click()

    await expect(dialog).not.toBeVisible()
    expect(calls[1]).toBe(
      'PATCH /api/v1/advisories/advisory-1/workflowstate/Published?revision=rev-2&documentTrackingStatus=Final&proposedTime=2024-01-15T00%3A00%3A00.000Z',
    )
  })

  test('sends the proposed time as an ISO UTC string for RfPublication', async ({
    page,
  }) => {
    const calls = await mockWorkflowBackend(page, 200)
    await page.goto('/')

    const row = page.getByRole('row', { name: /Buffer overflow in Foo/ })
    await (await menuItem(row, 'Change state')).click()
    const dialog = page.getByRole('dialog', { name: 'Change workflow state' })
    await dialog.getByLabel('New workflow state').selectOption('RfPublication')
    await dialog.getByLabel('Proposed time').fill('2030-05-06T07:08')
    await dialog.getByRole('button', { name: 'Change', exact: true }).click()

    await expect(row.getByText('Ready for publication')).toBeVisible()
    const proposedTime = encodeURIComponent(
      await page.evaluate(() => new Date('2030-05-06T07:08').toISOString()),
    )
    expect(calls[1]).toBe(
      `PATCH /api/v1/advisories/advisory-1/workflowstate/RfPublication?revision=rev-2&proposedTime=${proposedTime}`,
    )
  })

  test('prefills the proposed time with the current release date', async ({
    page,
  }) => {
    await mockWorkflowBackend(page, 200)
    await page.goto('/')

    await (
      await menuItem(
        page.getByRole('row', { name: /Buffer overflow in Foo/ }),
        'Change state',
      )
    ).click()
    const dialog = page.getByRole('dialog', { name: 'Change workflow state' })
    await dialog.getByLabel('New workflow state').selectOption('RfPublication')

    const expected = await page.evaluate(() => {
      const date = new Date('2024-01-15')
      const pad = (value: number) => String(value).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
    })
    await expect(dialog.getByLabel('Proposed time')).toHaveValue(expected)
  })

  test('offers no proposed time for AutoPublish', async ({ page }) => {
    await mockWorkflowBackend(page, 200)
    await page.goto('/')

    await (
      await menuItem(
        page.getByRole('row', { name: /Buffer overflow in Foo/ }),
        'Change state',
      )
    ).click()
    const dialog = page.getByRole('dialog', { name: 'Change workflow state' })
    await dialog.getByLabel('New workflow state').selectOption('AutoPublish')

    await expect(dialog.getByLabel('Document tracking status')).toHaveCount(0)
    await expect(dialog.getByLabel('Proposed time')).toHaveCount(0)
  })

  test('shows an error toast and keeps the state when the change fails', async ({
    page,
  }) => {
    await mockWorkflowBackend(page, 500)
    await page.goto('/')

    const row = page.getByRole('row', { name: /Buffer overflow in Foo/ })
    await (await menuItem(row, 'Change state')).click()
    const dialog = page.getByRole('dialog', { name: 'Change workflow state' })
    await dialog.getByLabel('New workflow state').selectOption('Review')
    await dialog.getByRole('button', { name: 'Change', exact: true }).click()

    await expect(
      page.getByRole('status').filter({ hasText: 'could not be changed' }),
    ).toBeVisible()
    await expect(row.getByText('Draft')).toBeVisible()
  })

  test('offers no action for an advisory without allowed state changes', async ({
    page,
  }) => {
    await mockWorkflowBackend(page, 200)
    await page.goto('/')

    await expect(
      page
        .getByRole('row', { name: /Authentication bypass in Bar/ })
        .getByRole('button', { name: /^More actions for/ }),
    ).toHaveCount(0)
  })
})

test('shows an error notification and an empty table when loading fails', async ({
  page,
}) => {
  await page.route(LIST_URL, (route) =>
    route.fulfill({ status: 500, json: { message: 'boom' } }),
  )
  await page.goto('/')

  await expect(
    page.getByRole('status').filter({ hasText: 'could not be loaded' }),
  ).toBeVisible()
  await expect(
    page.getByRole('columnheader', { name: 'Title', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(1)
})

const published = {
  advisoryId: 'advisory-3',
  workflowState: 'Published',
  documentTrackingId: 'CSAFPX-2024-003',
  title: 'Privilege escalation in Baz',
  owner: 'carol',
  changeable: false,
  deletable: false,
  canCreateVersion: true,
  allowedStateChanges: [],
  currentReleaseDate: '2024-03-10',
  lastUpdated: '2026-09-01T08:00:00Z',
}

async function mockPublishedAdvisory(
  page: Page,
  onCreateVersion: (route: Route, revision: string | null) => Promise<void>,
) {
  await page
    .context()
    .addCookies([
      { name: 'XSRF-TOKEN', value: 'token', domain: 'localhost', path: '/' },
    ])
  const publishedList = await mockAdvisoryList(page, [...advisories, published])
  await page.route('**/api/v1/advisories/advisory-3', (route) =>
    route.fulfill({
      json: { ...published, revision: 'rev-fresh', csaf: {} },
    }),
  )
  await page.route(
    '**/api/v1/advisories/advisory-3/createNewVersion**',
    (route) =>
      onCreateVersion(
        route,
        new URL(route.request().url()).searchParams.get('revision'),
      ),
  )
  return {
    get length() {
      return pageRequests(publishedList.requests).length
    },
  }
}

test('shows Create new version only for advisories with canCreateVersion', async ({
  page,
}) => {
  await mockPublishedAdvisory(page, (route) => route.fulfill({ body: 'x' }))
  await page.goto('/')

  await expect(
    await menuItem(
      page.getByRole('row', { name: /Privilege escalation in Baz/ }),
      'Create new version',
    ),
  ).toBeVisible()
  await expect(
    page
      .getByRole('row', { name: /Authentication bypass in Bar/ })
      .getByRole('button', { name: /^More actions for/ }),
  ).toHaveCount(0)
})

test('creates a new version with a freshly fetched revision, shows a success toast and refreshes the list', async ({
  page,
}) => {
  let patchedRevision: string | null = null
  const listRequests = await mockPublishedAdvisory(
    page,
    async (route, revision) => {
      patchedRevision = revision
      expect(route.request().method()).toBe('PATCH')
      await route.fulfill({
        status: 200,
        contentType: 'text/plain',
        body: '2-new',
      })
    },
  )
  await page.goto('/')
  await expect.poll(() => listRequests.length).toBe(1)

  await (
    await menuItem(
      page.getByRole('row', { name: /Privilege escalation in Baz/ }),
      'Create new version',
    )
  ).click()

  await expect(
    page.getByRole('status').filter({ hasText: 'New version created' }),
  ).toBeVisible()
  expect(patchedRevision).toBe('rev-fresh')
  await expect.poll(() => listRequests.length).toBe(2)
  await expect(page).toHaveURL('/')
})

test('shows an error toast and does not refresh the list when creating a new version fails', async ({
  page,
}) => {
  const listRequests = await mockPublishedAdvisory(page, (route) =>
    route.fulfill({ status: 409, json: { message: 'conflict' } }),
  )
  await page.goto('/')
  await expect.poll(() => listRequests.length).toBe(1)

  await (
    await menuItem(
      page.getByRole('row', { name: /Privilege escalation in Baz/ }),
      'Create new version',
    )
  ).click()

  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Could not create a new version' }),
  ).toBeVisible()
  await expect(
    page.getByRole('status').filter({ hasText: 'New version created' }),
  ).toHaveCount(0)
  expect(listRequests.length).toBe(1)
  await expect(page).toHaveURL('/')
  await expect(
    page.getByRole('row', { name: /Privilege escalation in Baz/ }),
  ).toBeVisible()
})

test('shows an Edit link in the Actions column only for changeable advisories', async ({
  page,
}) => {
  await page.goto('/')

  await expect(
    page.getByRole('columnheader', { name: 'Actions', exact: true }),
  ).toBeVisible()

  const editable = page.getByRole('row', { name: /Buffer overflow in Foo/ })
  const readOnly = page.getByRole('row', {
    name: /Authentication bypass in Bar/,
  })
  await expect(editable.getByRole('link', { name: 'Edit' })).toBeVisible()
  await expect(readOnly.getByRole('link', { name: 'Edit' })).toHaveCount(0)
})

test('shows Delete only for advisories marked deletable', async ({ page }) => {
  await page.goto('/')

  await expect(
    await menuItem(
      page.getByRole('row', { name: /Buffer overflow in Foo/ }),
      'Delete',
    ),
  ).toBeVisible()
  await expect(
    page
      .getByRole('row', { name: /Authentication bypass in Bar/ })
      .getByRole('button', { name: /^More actions for/ }),
  ).toHaveCount(0)
})

test.describe('delete advisory', () => {
  async function mockDeleteBackend(
    page: Page,
    onDelete: (route: Route, revision: string | null) => Promise<boolean>,
  ) {
    await page
      .context()
      .addCookies([
        { name: 'XSRF-TOKEN', value: 'token', url: 'http://localhost:5173' },
      ])
    const calls: string[] = []
    const deleteList = await mockAdvisoryList(page, advisories)
    await page.route('**/api/v1/advisories/advisory-1**', async (route) => {
      const request = route.request()
      if (request.method() === 'GET') {
        calls.push('GET detail')
        return route.fulfill({
          json: {
            ...advisories[0],
            revision: 'rev-fresh',
            csaf: {},
          },
        })
      }

      const revision = new URL(request.url()).searchParams.get('revision')
      calls.push(`DELETE ${revision}`)
      if (await onDelete(route, revision)) deleteList.items = [advisories[1]!]
    })
    return {
      calls,
      getListRequestCount: () => pageRequests(deleteList.requests).length,
    }
  }

  test('cancelling confirmation sends no delete-flow requests', async ({
    page,
  }) => {
    const backend = await mockDeleteBackend(page, (route) =>
      route.fulfill({ status: 204 }).then(() => true),
    )
    await page.goto('/')
    page.once('dialog', (dialog) => {
      expect(dialog.message()).toBe(
        'Delete “Buffer overflow in Foo”? Its comments and audit history will also be permanently deleted.',
      )
      void dialog.dismiss()
    })
    const deleteFlowRequest = page
      .waitForRequest(
        (request) => {
          const url = new URL(request.url())
          return (
            url.pathname === '/api/v1/advisories/advisory-1' &&
            ['GET', 'DELETE'].includes(request.method())
          )
        },
        { timeout: 1000 },
      )
      .catch(() => undefined)

    await (
      await menuItem(
        page.getByRole('row', { name: /Buffer overflow in Foo/ }),
        'Delete',
      )
    ).click()

    expect(await deleteFlowRequest).toBeUndefined()
    expect(backend.calls).toEqual([])
    await expect(
      page.getByRole('row', { name: /Buffer overflow in Foo/ }),
    ).toBeVisible()
  })

  test('deletes with a freshly fetched revision, shows success, and refreshes the list', async ({
    page,
  }) => {
    const backend = await mockDeleteBackend(page, (route) =>
      route.fulfill({ status: 204 }).then(() => true),
    )
    await page.goto('/')
    await expect.poll(backend.getListRequestCount).toBe(1)
    page.once('dialog', (dialog) => void dialog.accept())

    await (
      await menuItem(
        page.getByRole('row', { name: /Buffer overflow in Foo/ }),
        'Delete',
      )
    ).click()

    await expect(
      page.getByRole('status').filter({ hasText: 'Advisory deleted' }),
    ).toBeVisible()
    expect(backend.calls).toEqual(['GET detail', 'DELETE rev-fresh'])
    await expect.poll(backend.getListRequestCount).toBeGreaterThan(1)
    await expect(
      page.getByRole('row', { name: /Buffer overflow in Foo/ }),
    ).toHaveCount(0)
  })

  test('shows an error toast and keeps the row when deletion fails', async ({
    page,
  }) => {
    const backend = await mockDeleteBackend(page, (route) =>
      route
        .fulfill({ status: 409, json: { message: 'conflict' } })
        .then(() => false),
    )
    await page.goto('/')
    page.once('dialog', (dialog) => void dialog.accept())

    await (
      await menuItem(
        page.getByRole('row', { name: /Buffer overflow in Foo/ }),
        'Delete',
      )
    ).click()

    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Could not delete the advisory' }),
    ).toBeVisible()
    expect(backend.calls).toEqual(['GET detail', 'DELETE rev-fresh'])
    await expect(
      page.getByRole('row', { name: /Buffer overflow in Foo/ }),
    ).toBeVisible()
  })
})

test('the Edit link is an icon with an accessible name and a tooltip, and opens the advisory edit page', async ({
  page,
}) => {
  await page.goto('/')

  const edit = page
    .getByRole('row', { name: /Buffer overflow in Foo/ })
    .getByRole('link', { name: 'Edit' })
  await expect(edit).toHaveAttribute('title', 'Edit')
  await expect(edit).toHaveText('')
  await expect(edit.locator('svg')).toBeVisible()
  await edit.click()

  await expect(page).toHaveURL('/advisory-1/edit')
})

test('clicking a row opens its edit page for read-only advisories too', async ({
  page,
}) => {
  await page.route('**/api/v1/advisories/advisory-2', (route) =>
    route.fulfill({
      json: {
        ...advisories[1],
        revision: 'rev-1',
        csaf: { document: { csaf_version: '2.1' } },
      },
    }),
  )
  await page.goto('/')

  await page
    .getByRole('row', { name: /Authentication bypass in Bar/ })
    .getByRole('link', { name: 'Authentication bypass in Bar' })
    .click()

  await expect(page).toHaveURL('/advisory-2/edit')
})

test('the Actions column header is not a sort control', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('row')).toHaveCount(3)
  const before = pageRequests(list.requests).length

  const header = page.getByRole('columnheader', {
    name: 'Actions',
    exact: true,
  })
  await expect(header.getByRole('button')).toHaveCount(0)

  await header.click()
  await expect(page).toHaveURL('/')
  expect(pageRequests(list.requests)).toHaveLength(before)
})

test('hides the New button for users without the author group', async ({
  page,
}) => {
  await page.route('**/oauth2/userinfo', (route) =>
    route.fulfill({ json: { groups: [] } }),
  )
  await page.goto('/')

  await expect(
    page.getByRole('heading', { name: 'Advisory Dashboard' }),
  ).toBeVisible()
  await expect(page.getByTestId('new_document_button')).toHaveCount(0)
})

test('shows the New button for users in the author group', async ({ page }) => {
  await page.route('**/oauth2/userinfo', (route) =>
    route.fulfill({ json: { groups: ['author'] } }),
  )
  await page.goto('/')

  await expect(page.getByTestId('new_document_button')).toHaveText('New')
})

test('shows the access of each advisory as text, derived from changeable', async ({
  page,
}) => {
  await page.goto('/')

  await expect(page.getByRole('columnheader', { name: 'Access' })).toBeVisible()
  await expect(
    page
      .getByRole('row', { name: /Buffer overflow in Foo/ })
      .getByText('Editable'),
  ).toBeVisible()
  await expect(
    page
      .getByRole('row', { name: /Authentication bypass in Bar/ })
      .getByText('Read-only'),
  ).toBeVisible()
})

test('the Access column is neither sortable nor filterable', async ({
  page,
}) => {
  await page.goto('/')

  await expect(
    page.getByRole('columnheader', { name: 'Access' }).getByRole('button'),
  ).toHaveCount(0)
})

test('the state chips show counts and filter the table on the server', async ({
  page,
}) => {
  await page.goto('/')

  const group = page.getByRole('group', { name: 'Filter by workflow state' })
  await expect(group.getByRole('button', { name: 'All 2' })).toBeVisible()
  await expect(group.getByRole('button', { name: 'Draft 1' })).toBeVisible()
  await expect(group.getByRole('button', { name: 'Review 0' })).toBeDisabled()

  await group.getByRole('button', { name: 'Approved 1' }).click()

  await expect(
    page.getByRole('row', { name: /Authentication bypass in Bar/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('row', { name: /Buffer overflow in Foo/ }),
  ).toHaveCount(0)
  await expect(
    group.getByRole('button', { name: 'Approved 1' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL('/?state=Approved')
  const expression = JSON.parse(
    pageRequests(list.requests).at(-1)!.searchParams.get('expression')!,
  )
  expect(expression).toMatchObject({
    selector: ['workflowState'],
    operatorType: 'Equal',
    value: 'Approved',
  })
  // The other chips keep showing what they would reveal, and All the whole list.
  await expect(group.getByRole('button', { name: 'All 2' })).toBeVisible()
  await expect(group.getByRole('button', { name: 'Draft 1' })).toBeVisible()

  await group.getByRole('button', { name: 'All 2' }).click()
  await expect(page.getByRole('row')).toHaveCount(3)
  await expect(page).toHaveURL('/')
})

test('the state chip counts follow the search text', async ({ page }) => {
  await page.goto('/')

  await page.getByRole('textbox', { name: 'Filter advisories' }).fill('alice')

  const group = page.getByRole('group', { name: 'Filter by workflow state' })
  await expect(group.getByRole('button', { name: 'All 1' })).toBeVisible()
  await expect(group.getByRole('button', { name: 'Approved 0' })).toBeDisabled()
})

test('combines the state and the search text with AND', async ({ page }) => {
  await page.goto('/?state=Draft&q=alice')

  await expect(page.getByRole('row')).toHaveCount(2)
  const expression = JSON.parse(
    pageRequests(list.requests).at(-1)!.searchParams.get('expression')!,
  )
  expect(expression.type).toBe('AND')
  expect(expression.expressions[0]).toMatchObject({
    selector: ['workflowState'],
    value: 'Draft',
  })
  expect(expression.expressions[1].type).toBe('OR')
})

test('clears the search with the clear button', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('textbox', { name: 'Filter advisories' })

  await search.fill('bob')
  await expect(page.getByRole('row')).toHaveCount(2)
  await page.getByRole('button', { name: 'Clear filter' }).click()

  await expect(search).toHaveValue('')
  await expect(page.getByRole('row')).toHaveCount(3)
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('button', { name: 'Clear filter' })).toHaveCount(
    0,
  )
})

test('shows a no-match state with a reset button', async ({ page }) => {
  await page.goto('/')

  await page
    .getByRole('textbox', { name: 'Filter advisories' })
    .fill('does not exist')
  await expect(
    page.getByRole('table').getByText('No advisories match your filter.'),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Reset filters' }).click()
  await expect(page.getByRole('row')).toHaveCount(3)
  await expect(page.getByText('No advisories match your filter.')).toHaveCount(
    0,
  )
})

test('shows an empty state when there are no advisories', async ({ page }) => {
  await mockAdvisoryList(page, [])
  await page.goto('/')

  await expect(
    page.getByRole('table').getByText('There are no advisories yet.'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reset filters' })).toHaveCount(
    0,
  )
})

test('shows the empty state inside the table, in view when the table scrolls', async ({
  page,
}) => {
  await mockAdvisoryList(page, [])
  await page.setViewportSize({ width: 1000, height: 700 })
  await page.goto('/')

  const message = page
    .getByRole('row')
    .filter({ hasText: 'There are no advisories yet.' })
  await expect(message).toHaveCount(1)
  const container = page.locator('[aria-busy]')
  expect(
    await container.evaluate((el) => el.scrollWidth > el.clientWidth),
  ).toBe(true)
  await container.evaluate((el) => (el.scrollLeft = el.scrollWidth))

  await expect(page.getByText('There are no advisories yet.')).toBeInViewport({
    ratio: 1,
  })
})

test('shows the full date and time as ISO value, and a dash without a release date', async ({
  page,
}) => {
  await mockAdvisoryList(page, [
    {
      ...advisories[0]!,
      currentReleaseDate: '2026-11-02T14:17:30.890946107Z',
    },
    { ...advisories[1]!, currentReleaseDate: null },
  ])
  await page.goto('/')

  const time = page
    .getByRole('row', { name: /Buffer overflow in Foo/ })
    .locator('td[data-label="Current Release Date"] time')
  await expect(time).toHaveAttribute(
    'datetime',
    '2026-11-02T14:17:30.890946107Z',
  )
  await expect(time).toContainText('Nov 2, 2026')
  await expect(
    page
      .getByRole('row', { name: /Authentication bypass in Bar/ })
      .locator('td[data-label="Current Release Date"] time'),
  ).toHaveCount(0)
})

test('an unknown workflow state falls back to its raw value', async ({
  page,
}) => {
  await mockAdvisoryList(page, [{ ...advisories[0]!, workflowState: 'Frozen' }])
  await page.goto('/')

  await expect(
    page
      .getByRole('row', { name: /Buffer overflow in Foo/ })
      .getByText('Frozen'),
  ).toBeVisible()
})

test('an unknown workflow state in the URL gets a chip that clears it', async ({
  page,
}) => {
  await mockAdvisoryList(page, [{ ...advisories[0]!, workflowState: 'Frozen' }])
  await page.goto('/?state=Frozen')

  const chip = page
    .getByRole('group', { name: 'Filter by workflow state' })
    .getByRole('button', { name: 'Frozen 1' })
  await expect(chip).toHaveAttribute('aria-pressed', 'true')

  await chip.click()
  await expect(page).toHaveURL('/')
})

test('shows an advisory without a title with a fallback title that can be opened', async ({
  page,
}) => {
  await mockAdvisoryList(page, [{ ...advisories[0]!, title: null }])
  await page.route('**/api/v1/advisories/advisory-1', (route) =>
    route.fulfill({
      json: { ...advisories[0], revision: 'rev-1', csaf: {} },
    }),
  )
  await page.goto('/')

  const link = page.getByRole('link', { name: 'Untitled advisory' })
  await link.focus()
  await expect(link).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(page).toHaveURL('/advisory-1/edit')
})

test.describe('row overflow menu', () => {
  const menuButton = (page: Page) =>
    page
      .getByRole('row', { name: /Buffer overflow in Foo/ })
      .getByRole('button', { name: /^More actions for/ })

  test.beforeEach(async ({ page }) => {
    await mockAdvisoryList(page, [
      { ...advisories[0]!, allowedStateChanges: ['Review'] },
    ])
  })

  test('opens with the keyboard, moves with arrow keys and closes with Escape', async ({
    page,
  }) => {
    await page.goto('/')

    await menuButton(page).focus()
    await page.keyboard.press('Enter')
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'true')
    const items = page.getByRole('menuitem')
    await expect(items).toHaveText([
      'Create new version',
      'Change state',
      'Delete',
    ])
    await expect(items.nth(0)).toBeFocused()

    await page.keyboard.press('ArrowDown')
    await expect(items.nth(1)).toBeFocused()
    await page.keyboard.press('End')
    await expect(items.nth(2)).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(items.nth(0)).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).not.toBeVisible()
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(menuButton(page)).toBeFocused()
  })

  test('opening the menu does not open the advisory', async ({ page }) => {
    await page.goto('/')

    await menuButton(page).click()
    await expect(page.getByRole('menu')).toBeVisible()
    await expect(page).toHaveURL('/')
  })

  test('selecting an item closes the menu and runs the action', async ({
    page,
  }) => {
    await page.goto('/')

    await menuButton(page).click()
    await page.getByRole('menuitem', { name: 'Change state' }).click()

    await expect(page.getByRole('menu')).not.toBeVisible()
    await expect(
      page.getByRole('dialog', { name: 'Change workflow state' }),
    ).toBeVisible()
  })

  test('keeps Delete last, after a separator', async ({ page }) => {
    await page.goto('/')

    await menuButton(page).click()
    await expect(page.getByRole('separator')).toHaveCount(1)
    await expect(page.getByRole('menuitem').last()).toHaveText('Delete')
  })
})

test('clicking anywhere on a row opens the advisory', async ({ page }) => {
  await page.goto('/')

  const row = page.getByRole('row', { name: /Buffer overflow in Foo/ })
  const rowBox = await row.boundingBox()
  const ownerBox = await row.locator('td[data-label="Owner"]').boundingBox()
  // Over the owner cell, away from the title link and the actions.
  await row.click({
    position: {
      x: ownerBox!.x - rowBox!.x + ownerBox!.width / 2,
      y: rowBox!.height / 2,
    },
  })

  await expect(page).toHaveURL('/advisory-1/edit')
})

test('stacks rows as cards on narrow screens and keeps all actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/')

  const row = page.getByRole('row', { name: /Buffer overflow in Foo/ })
  await expect(row.getByText('Draft')).toBeVisible()
  await expect(row.getByText('Editable')).toBeVisible()
  await expect(row.getByRole('link', { name: 'Edit' })).toBeVisible()
  const box = await row.boundingBox()
  expect(box?.width).toBeLessThanOrEqual(390)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
})

test.describe('paging', () => {
  const many = Array.from({ length: 60 }, (_, index) => ({
    ...advisories[0]!,
    advisoryId: `many-${index}`,
    title: `Advisory ${String(index + 1).padStart(2, '0')}`,
    documentTrackingId: `ID-${String(index + 1).padStart(2, '0')}`,
    lastUpdated: `2026-01-${String(index + 1).padStart(2, '0')}T00:00:00Z`,
  }))

  test.beforeEach(async ({ page }) => {
    list = await mockAdvisoryList(page, many)
  })

  test('shows the first page with the range and the total', async ({
    page,
  }) => {
    await page.goto('/')

    await expect(page.getByRole('row')).toHaveCount(51)
    const pager = page.getByRole('navigation', { name: 'Pagination' })
    await expect(pager).toContainText('1–50 of 60')
    await expect(pager).toContainText('Page 1 of 2')
    await expect(pager.getByRole('button', { name: 'Previous' })).toBeDisabled()
    await expect(
      page.getByRole('group', { name: 'Filter by workflow state' }),
    ).toContainText('All60')
  })

  test('moves between the pages and keeps the page in the URL', async ({
    page,
  }) => {
    await page.goto('/')
    const pager = page.getByRole('navigation', { name: 'Pagination' })

    await pager.getByRole('button', { name: 'Next' }).click()

    await expect(page).toHaveURL('/?page=2')
    await expect(page.getByRole('row')).toHaveCount(11)
    await expect(pager).toContainText('51–60 of 60')
    await expect(pager).toContainText('Page 2 of 2')
    await expect(pager.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(pageRequests(list.requests).at(-1)?.searchParams.get('page')).toBe(
      '1',
    )

    await pager.getByRole('button', { name: 'Previous' }).click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('row')).toHaveCount(51)
  })

  test('changes the page size', async ({ page }) => {
    await page.goto('/')

    await page.getByLabel('Rows per page').selectOption('25')

    await expect(page).toHaveURL('/?size=25')
    await expect(page.getByRole('row')).toHaveCount(26)
    await expect(
      page.getByRole('navigation', { name: 'Pagination' }),
    ).toContainText('Page 1 of 3')
  })

  test('goes back to the first page when the sort, the search or the state changes', async ({
    page,
  }) => {
    await page.goto('/?page=2')
    await expect(page.getByRole('row')).toHaveCount(11)

    await page.getByRole('button', { name: 'Title', exact: true }).click()
    await expect(page).toHaveURL('/?sort=title%2Casc')

    await page.goto('/?page=2')
    await page
      .getByRole('textbox', { name: 'Filter advisories' })
      .fill('Advisory')
    await expect(page).toHaveURL('/?q=Advisory')

    await page.goto('/?page=2')
    await page
      .getByRole('group', { name: 'Filter by workflow state' })
      .getByRole('button', { name: /^Draft/ })
      .click()
    await expect(page).toHaveURL('/?state=Draft')
  })

  test('restores the whole view from the URL', async ({ page }) => {
    await page.goto('/?page=2&size=25&sort=title%2Cdesc&q=Advisory&state=Draft')

    await expect(
      page.getByRole('textbox', { name: 'Filter advisories' }),
    ).toHaveValue('Advisory')
    await expect(
      page
        .getByRole('group', { name: 'Filter by workflow state' })
        .getByRole('button', { name: /^Draft/ }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      page.getByRole('columnheader', { name: 'Title', exact: true }),
    ).toHaveAttribute('aria-sort', 'descending')
    await expect(page.getByLabel('Rows per page')).toHaveValue('25')
    await expect(
      page.getByRole('navigation', { name: 'Pagination' }),
    ).toContainText('Page 2 of 3')
    const request = pageRequests(list.requests).at(-1)!
    expect(request.searchParams.get('page')).toBe('1')
    expect(request.searchParams.get('size')).toBe('25')
    expect(request.searchParams.getAll('sort')).toEqual(['title,desc'])
  })

  test('keeps the view when coming back from the edit page', async ({
    page,
  }) => {
    await page.route('**/api/v1/advisories/many-**', (route) =>
      route.fulfill({
        json: { ...many[0], revision: 'rev-1', csaf: {} },
      }),
    )
    await page.goto('/?page=2&sort=title%2Casc')

    await page.getByRole('link', { name: 'Advisory 51' }).click()
    await expect(page).toHaveURL(/\/many-\d+\/edit/)
    await page.goBack()

    await expect(page).toHaveURL('/?page=2&sort=title%2Casc')
    await expect(page.getByRole('link', { name: 'Advisory 51' })).toBeVisible()
  })

  test('ignores invalid values in the URL', async ({ page }) => {
    await page.goto('/?page=abc&size=7&sort=bogus%2Casc')

    await expect(page.getByRole('row')).toHaveCount(51)
    const request = pageRequests(list.requests).at(-1)!
    expect(request.searchParams.get('page')).toBe('0')
    expect(request.searchParams.get('size')).toBe('50')
    expect(request.searchParams.getAll('sort')).toEqual(['lastUpdated,desc'])
  })

  test('moves to the last page when the page is beyond the end', async ({
    page,
  }) => {
    await page.goto('/?page=9')

    await expect(page).toHaveURL('/?page=2')
    await expect(page.getByRole('row')).toHaveCount(11)
  })

  test('moves to the previous page after deleting the only row of the last page', async ({
    page,
  }) => {
    const fifty1 = many.slice(0, 51)
    const listOf51 = await mockAdvisoryList(page, fifty1)
    await page
      .context()
      .addCookies([
        { name: 'XSRF-TOKEN', value: 'token', url: 'http://localhost:5173' },
      ])
    await page.route('**/api/v1/advisories/many-0**', (route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({
          json: { ...many[0], revision: 'rev-fresh', csaf: {} },
        })
      }
      listOf51.items = fifty1.slice(1)
      return route.fulfill({ status: 204 })
    })
    // Newest first: the only advisory on page 2 is the oldest one, many-0.
    await page.goto('/?page=2')
    await expect(page.getByRole('row')).toHaveCount(2)
    page.once('dialog', (dialog) => void dialog.accept())

    await (
      await menuItem(page.getByRole('row', { name: /Advisory 01/ }), 'Delete')
    ).click()

    await expect(
      page.getByRole('status').filter({ hasText: 'Advisory deleted' }),
    ).toBeVisible()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('row')).toHaveCount(51)
    await expect(
      page.getByRole('navigation', { name: 'Pagination' }),
    ).toContainText('1–50 of 50')
  })
})

test('keeps the rows and shows an error when reloading fails', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('row')).toHaveCount(3)

  await page.route(LIST_URL, (route) =>
    route.fulfill({ status: 500, json: { message: 'boom' } }),
  )
  await page.getByRole('textbox', { name: 'Filter advisories' }).fill('alice')

  await expect(
    page.getByRole('status').filter({ hasText: 'could not be loaded' }),
  ).toBeVisible()
  await expect(
    page.getByRole('row', { name: /Authentication bypass in Bar/ }),
  ).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(3)
})

test('keeps the previous rows, marked as busy, while a page is loading', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('row')).toHaveCount(3)

  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  await page.route(LIST_URL, async (route) => {
    await gate
    return route.fulfill({
      json: answerList(advisories, new URL(route.request().url())),
    })
  })
  await page.getByRole('button', { name: 'Title', exact: true }).click()

  const table = page.locator('[aria-busy]')
  await expect(table).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByRole('row')).toHaveCount(3)
  await expect(
    page.getByRole('status').filter({ hasText: 'Loading' }),
  ).toHaveCount(1)

  release()
  await expect(table).toHaveAttribute('aria-busy', 'false')
})

test('keeps the Actions column in view when the wide table scrolls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 })
  await page.goto('/')

  const edit = page
    .getByRole('row', { name: /Buffer overflow in Foo/ })
    .getByRole('link', { name: 'Edit' })
  await expect(edit).toBeInViewport()

  const container = page.locator('[aria-busy]')
  expect(
    await container.evaluate((el) => el.scrollWidth > el.clientWidth),
  ).toBe(true)
  await container.evaluate((el) => (el.scrollLeft = el.scrollWidth))

  await expect(edit).toBeInViewport()
  await expect(
    page.getByRole('columnheader', { name: 'Actions', exact: true }),
  ).toBeInViewport()
  await expect(
    page.getByRole('columnheader', { name: 'Created', exact: true }),
  ).toBeInViewport()
  await expect(
    page.getByRole('columnheader', { name: 'Title', exact: true }),
  ).not.toBeInViewport()
})
