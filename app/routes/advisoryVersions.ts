import {
  CURRENT_VERSION,
  type AdvisoryVersionInfo,
  type DiffOperation,
} from '~/auth/backend'

/** `document.tracking.version` of a CSAF document, if it has one. */
export function trackingVersionOf(csaf: unknown): string | null {
  const version = (csaf as { document?: { tracking?: { version?: unknown } } })
    ?.document?.tracking?.version
  return typeof version === 'string' ? version : null
}

export type VersionOption = {
  /** The ID of a stored version, or `current`. */
  ref: string
  isCurrent: boolean
  trackingVersion: string | null
  workflowState: string
  currentReleaseDate: string | null
  owner: string | null
  /** When a stored version was replaced; unset for the current one. */
  storedAt: string | undefined
}

/** The current version first, then the stored ones as the backend sends them, newest first. */
export function toVersionOptions(
  current: Omit<VersionOption, 'ref' | 'isCurrent' | 'storedAt'>,
  stored: AdvisoryVersionInfo[],
): VersionOption[] {
  return [
    { ...current, ref: CURRENT_VERSION, isCurrent: true, storedAt: undefined },
    ...stored.map((version) => ({
      ref: version.versionId,
      isCurrent: false,
      trackingVersion: version.trackingVersion,
      workflowState: version.workflowState,
      currentReleaseDate: version.currentReleaseDate,
      owner: version.owner,
      storedAt: version.createdAt,
    })),
  ]
}

export type ComparedRefs = { from: string | undefined; to: string }

/**
 * The versions to compare. Without a choice that is the newest stored version
 * against the current one; an advisory without stored versions has nothing to
 * compare. A reference that is not a known version falls back to the default.
 */
export function chooseComparedRefs(
  params: URLSearchParams,
  options: VersionOption[],
): ComparedRefs {
  const known = (ref: string | null) =>
    ref !== null && options.some((option) => option.ref === ref) ? ref : null
  return {
    from: known(params.get('from')) ?? options[1]?.ref,
    to: known(params.get('to')) ?? CURRENT_VERSION,
  }
}

export type DiffRow = {
  kind: 'added' | 'removed' | 'changed' | 'other'
  /** The JSON pointer as sent. */
  path: string
  /** What the version on the left had; unset if there was nothing. */
  before: string | undefined
  /** What the version on the right has; unset if there is nothing. */
  after: string | undefined
}

/** A value for display: text as it is, everything else as indented JSON. */
export function formatValue(value: unknown): string {
  if (value === undefined) return ''
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

/** The operations of the backend's diff as rows to show, in the order they were sent. */
export function toDiffRows(operations: DiffOperation[]): DiffRow[] {
  return operations.map((operation): DiffRow => {
    const { op, path } = operation
    if (op === 'add') {
      return {
        kind: 'added',
        path,
        before: undefined,
        after: formatValue(operation.value),
      }
    }
    if (op === 'remove') {
      return {
        kind: 'removed',
        path,
        before: formatValue(operation.value),
        after: undefined,
      }
    }
    if (op === 'replace') {
      return {
        kind: 'changed',
        path,
        before: formatValue(operation.fromValue),
        after: formatValue(operation.value),
      }
    }
    return { kind: 'other', path, before: undefined, after: undefined }
  })
}
