import type { SupabaseClient } from '@supabase/supabase-js'
import { createEmptyState, mergeStudyStates } from '../domain/state'
import type { StudyState } from '../domain/types'
import { getSupabaseClient } from '../lib/supabase'

export const SYNC_CODE = 'YDC'
const MAX_CONFLICTS = 3

export interface LoadedState {
  state: StudyState
  version: number
}

export type StoredStudyState = LoadedState

export interface StudyRepository {
  load(): Promise<LoadedState>
  save(current: LoadedState, next: StudyState): Promise<LoadedState>
  reset(): Promise<LoadedState>
}

export interface StudyStateDataSource {
  read(syncCode: string): Promise<StoredStudyState | null>
  save(
    syncCode: string,
    expectedVersion: number,
    nextState: StudyState,
  ): Promise<StoredStudyState>
}

export class SyncError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'SyncError'
  }
}

export class SyncConflictError extends SyncError {
  constructor(options?: ErrorOptions) {
    super('Study state could not be saved after 3 version conflicts.', options)
    this.name = 'SyncConflictError'
  }
}

export function createStudyRepository(
  dataSource: StudyStateDataSource,
  clock: () => string = () => new Date().toISOString(),
): StudyRepository {
  return {
    async load(): Promise<LoadedState> {
      const existing = await readOrThrow(dataSource)
      if (existing !== null) {
        return existing
      }

      try {
        return await dataSource.save(SYNC_CODE, 0, createEmptyState(clock()))
      } catch (error) {
        if (!isVersionConflict(error)) {
          throw toSyncError(error)
        }

        const concurrentlyCreated = await readOrThrow(dataSource)
        if (concurrentlyCreated !== null) {
          return concurrentlyCreated
        }
        throw new SyncConflictError({ cause: error })
      }
    },

    async save(current: LoadedState, next: StudyState): Promise<LoadedState> {
      let expectedVersion = current.version
      let candidate = next

      for (let conflictCount = 0; conflictCount < MAX_CONFLICTS; conflictCount += 1) {
        try {
          return await dataSource.save(SYNC_CODE, expectedVersion, candidate)
        } catch (error) {
          if (!isVersionConflict(error)) {
            throw toSyncError(error)
          }
          if (conflictCount === MAX_CONFLICTS - 1) {
            throw new SyncConflictError({ cause: error })
          }

          const remote = await readOrThrow(dataSource)
          if (remote === null) {
            expectedVersion = 0
          } else {
            candidate = mergeStudyStates(candidate, remote.state)
            expectedVersion = remote.version
          }
        }
      }

      throw new SyncConflictError()
    },

    async reset(): Promise<LoadedState> {
      const empty = createEmptyState(clock())
      const existing = await readOrThrow(dataSource)
      let expectedVersion = existing?.version ?? 0

      for (let conflictCount = 0; conflictCount < MAX_CONFLICTS; conflictCount += 1) {
        try {
          return await dataSource.save(SYNC_CODE, expectedVersion, empty)
        } catch (error) {
          if (!isVersionConflict(error)) {
            throw toSyncError(error)
          }
          if (conflictCount === MAX_CONFLICTS - 1) {
            throw new SyncConflictError({ cause: error })
          }

          const remote = await readOrThrow(dataSource)
          expectedVersion = remote?.version ?? 0
        }
      }

      throw new SyncConflictError()
    },
  }
}

export function createSupabaseStudyDataSource(
  supabase: SupabaseClient = getSupabaseClient(),
): StudyStateDataSource {
  return {
    async read(syncCode: string): Promise<StoredStudyState | null> {
      const { data, error } = await supabase
        .from('study_states')
        .select('state, version')
        .eq('sync_code', syncCode)
        .maybeSingle()

      if (error !== null) {
        throw error
      }
      return data === null ? null : parseStoredState(data)
    },

    async save(
      syncCode: string,
      expectedVersion: number,
      nextState: StudyState,
    ): Promise<StoredStudyState> {
      if (syncCode !== SYNC_CODE) {
        throw new SyncError(`Unsupported sync code: ${syncCode}`)
      }

      const { data, error } = await supabase
        .rpc('save_study_state', {
          expected_version: expectedVersion,
          next_state: nextState,
        })
        .single()

      if (error !== null) {
        throw error
      }
      return parseStoredState(data)
    },
  }
}

export function createSupabaseStudyRepository(
  clock?: () => string,
): StudyRepository {
  return createStudyRepository(createSupabaseStudyDataSource(), clock)
}

async function readOrThrow(
  dataSource: StudyStateDataSource,
): Promise<StoredStudyState | null> {
  try {
    return await dataSource.read(SYNC_CODE)
  } catch (error) {
    throw toSyncError(error)
  }
}

function parseStoredState(value: unknown): StoredStudyState {
  if (typeof value !== 'object' || value === null) {
    throw new SyncError('Supabase returned an invalid study-state row.')
  }

  const row = value as Record<string, unknown>
  if (typeof row.version !== 'number' || typeof row.state !== 'object' || row.state === null) {
    throw new SyncError('Supabase returned an invalid study-state row.')
  }

  return { state: row.state as StudyState, version: row.version }
}

function isVersionConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '40001'
  )
}

function toSyncError(error: unknown): SyncError {
  if (error instanceof SyncError) {
    return error
  }

  const message =
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
      ? error.message
      : String(error)
  return new SyncError(`Study state synchronization failed: ${message}`, { cause: error })
}
