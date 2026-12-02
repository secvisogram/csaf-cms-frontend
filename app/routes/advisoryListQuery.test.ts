import { describe, expect, it } from 'vitest'
import {
  buildExpression,
  DEFAULT_SORT,
  parseListQuery,
  toPageParams,
  toSearchParams,
  type ListQuery,
} from './advisoryListQuery'

const defaults: ListQuery = {
  page: 0,
  size: 50,
  sort: DEFAULT_SORT,
  search: '',
  state: undefined,
}

describe('parseListQuery', () => {
  it('returns the defaults for an empty URL', () => {
    expect(parseListQuery(new URLSearchParams())).toEqual(defaults)
  })

  it('reads the page one-based, and the other values', () => {
    const query = parseListQuery(
      new URLSearchParams('page=3&size=25&sort=title,asc&q=foo&state=Draft'),
    )

    expect(query).toEqual({
      page: 2,
      size: 25,
      sort: { field: 'title', desc: false },
      search: 'foo',
      state: 'Draft',
    })
  })

  it.each([
    ['page=0'],
    ['page=-2'],
    ['page=abc'],
    ['page=1.5'],
    ['size=7'],
    ['size=-1'],
    ['sort=bogus,asc'],
    ['sort='],
  ])('falls back to the defaults for %s', (search) => {
    expect(parseListQuery(new URLSearchParams(search))).toEqual(defaults)
  })

  it('sorts ascending unless the direction is desc', () => {
    expect(parseListQuery(new URLSearchParams('sort=owner')).sort).toEqual({
      field: 'owner',
      desc: false,
    })
    expect(parseListQuery(new URLSearchParams('sort=owner,desc')).sort).toEqual(
      { field: 'owner', desc: true },
    )
  })
})

describe('toSearchParams', () => {
  it('leaves out the defaults', () => {
    expect(toSearchParams(defaults).toString()).toBe('')
  })

  it('writes the page one-based', () => {
    const query = {
      ...defaults,
      page: 2,
      size: 100,
      search: 'a b',
      state: 'Draft',
    }
    const params = toSearchParams({
      ...query,
      sort: { field: 'critical', desc: false },
    })

    expect(Object.fromEntries(params)).toEqual({
      page: '3',
      size: '100',
      sort: 'critical,asc',
      q: 'a b',
      state: 'Draft',
    })
  })

  it('round-trips through parseListQuery', () => {
    const query: ListQuery = {
      page: 4,
      size: 25,
      sort: { field: 'trackingId', desc: true },
      search: 'x&y=z',
      state: 'RfPublication',
    }

    expect(parseListQuery(toSearchParams(query))).toEqual(query)
  })
})

describe('buildExpression', () => {
  it('is undefined without a search and a state', () => {
    expect(buildExpression('', undefined)).toBeUndefined()
  })

  it('filters by the state alone', () => {
    expect(JSON.parse(buildExpression('', 'Draft')!)).toEqual({
      type: 'Operator',
      selector: ['workflowState'],
      operatorType: 'Equal',
      valueType: 'Text',
      value: 'Draft',
    })
  })

  it('looks the search text up in all search fields with OR', () => {
    const expression = JSON.parse(buildExpression('mocha', undefined)!)

    expect(expression.type).toBe('OR')
    expect(expression.expressions.map((e: any) => e.selector)).toEqual([
      ['csaf', 'document', 'title'],
      ['csaf', 'document', 'tracking', 'id'],
      ['owner'],
      ['csaf', 'document', 'publisher', 'name'],
      ['csaf', 'document', 'tracking', 'aliases'],
      ['csaf', 'vulnerabilities', 'cve'],
      ['csaf', 'vulnerabilities', 'ids', 'text'],
    ])
    for (const part of expression.expressions) {
      expect(part).toMatchObject({
        type: 'Operator',
        operatorType: 'ContainsIgnoreCase',
        valueType: 'Text',
        value: 'mocha',
      })
    }
  })

  it('combines the state and the search with AND', () => {
    const expression = JSON.parse(buildExpression('mocha', 'Draft')!)

    expect(expression.type).toBe('AND')
    expect(expression.expressions[0].selector).toEqual(['workflowState'])
    expect(expression.expressions[1].type).toBe('OR')
  })
})

describe('toPageParams', () => {
  it('maps the view to the API request', () => {
    expect(
      toPageParams({
        ...defaults,
        page: 1,
        sort: { field: 'trackingId', desc: false },
      }),
    ).toEqual({
      page: 1,
      size: 50,
      sort: ['trackingId,asc'],
      expression: undefined,
    })
  })
})
