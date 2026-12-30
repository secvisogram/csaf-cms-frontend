import { describe, expect, it } from 'vitest'
import type { AdvisoryVersionInfo } from '~/auth/backend'
import {
  chooseComparedRefs,
  formatValue,
  toDiffRows,
  toVersionOptions,
} from './advisoryVersions'

const current = {
  trackingVersion: '3.0.0',
  workflowState: 'Draft',
  currentReleaseDate: '2024-03-01T00:00:00.000Z',
  owner: 'alice',
}

const stored = (versionId: string, trackingVersion: string) =>
  ({
    versionId,
    advisoryId: 'a1',
    trackingVersion,
    documentTrackingId: 'ID-1',
    title: 'T',
    workflowState: 'Published',
    owner: 'bob',
    currentReleaseDate: '2024-02-01T00:00:00.000Z',
    createdAt: '2024-03-01T10:00:00.000000Z',
  }) satisfies AdvisoryVersionInfo

describe('toVersionOptions', () => {
  it('puts the current version first and keeps the order of the stored ones', () => {
    const options = toVersionOptions(current, [
      stored('v2', '2.0.0'),
      stored('v1', '1.0.0'),
    ])

    expect(options.map((o) => [o.ref, o.trackingVersion])).toEqual([
      ['current', '3.0.0'],
      ['v2', '2.0.0'],
      ['v1', '1.0.0'],
    ])
    expect(options[0]!.storedAt).toBeUndefined()
    expect(options[1]).toMatchObject({
      owner: 'bob',
      storedAt: '2024-03-01T10:00:00.000000Z',
    })
  })

  it('has only the current version if none was replaced yet', () => {
    expect(toVersionOptions(current, []).map((o) => o.ref)).toEqual(['current'])
  })
})

describe('chooseComparedRefs', () => {
  const options = toVersionOptions(current, [
    stored('v2', '2.0.0'),
    stored('v1', '1.0.0'),
  ])
  const choose = (query: string) =>
    chooseComparedRefs(new URLSearchParams(query), options)

  it('compares the newest stored version with the current one by default', () => {
    expect(choose('')).toEqual({ from: 'v2', to: 'current' })
  })

  it('takes the versions from the URL', () => {
    expect(choose('from=v1&to=v2')).toEqual({ from: 'v1', to: 'v2' })
  })

  it('falls back to the default for a version that is not in the list', () => {
    expect(choose('from=nope&to=also-nope')).toEqual({
      from: 'v2',
      to: 'current',
    })
  })

  it('has nothing to compare without a stored version', () => {
    const onlyCurrent = toVersionOptions(current, [])

    expect(chooseComparedRefs(new URLSearchParams(), onlyCurrent).from).toBe(
      undefined,
    )
  })
})

describe('toDiffRows', () => {
  it('shows an added value only on the right', () => {
    expect(
      toDiffRows([{ op: 'add', path: '/document/lang', value: 'de' }]),
    ).toEqual([
      { kind: 'added', path: '/document/lang', before: undefined, after: 'de' },
    ])
  })

  it('shows a removed value only on the left', () => {
    expect(
      toDiffRows([{ op: 'remove', path: '/document/lang', value: 'de' }]),
    ).toEqual([
      {
        kind: 'removed',
        path: '/document/lang',
        before: 'de',
        after: undefined,
      },
    ])
  })

  it('shows the old and the new value of a replace', () => {
    expect(
      toDiffRows([
        {
          op: 'replace',
          path: '/document/title',
          fromValue: 'Old',
          value: 'New',
        },
      ]),
    ).toEqual([
      {
        kind: 'changed',
        path: '/document/title',
        before: 'Old',
        after: 'New',
      },
    ])
  })

  it('keeps the order and shows an operation it does not know without values', () => {
    const rows = toDiffRows([
      { op: 'add', path: '/b', value: 1 },
      { op: 'move', path: '/a', value: 1 },
    ])

    expect(rows.map((r) => [r.kind, r.path])).toEqual([
      ['added', '/b'],
      ['other', '/a'],
    ])
    expect(rows[1]).toMatchObject({ before: undefined, after: undefined })
  })

  it('has no rows for no operations', () => {
    expect(toDiffRows([])).toEqual([])
  })
})

describe('formatValue', () => {
  it('shows text as it is and everything else as indented JSON', () => {
    expect(formatValue('Title')).toBe('Title')
    expect(formatValue(7)).toBe('7')
    expect(formatValue(false)).toBe('false')
    expect(formatValue(null)).toBe('null')
    expect(formatValue({ a: [1] })).toBe('{\n  "a": [\n    1\n  ]\n}')
  })

  it('shows a missing value as empty text', () => {
    expect(formatValue(undefined)).toBe('')
  })
})
