import type { SupabaseClient } from '@supabase/supabase-js'
import { createEmptyState, mergeStudyStatesFromBase } from '../domain/state'
import { InvalidStudyStateError, decodeStudyState } from '../domain/studyStateCodec'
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
  mutate(current: LoadedState, recipe: StudyMutation): Promise<LoadedState>
  reset(): Promise<LoadedState>
}

export type StudyMutation = (current: StudyState) => StudyState

export interface StudyStateDataSource {
  read(syncCode: string): Promise<StoredStudyState | null>
  save(
    syncCode: string,
    expectedVersion: number,
    nextState: StudyState,
  ): Promise<StoredStudyState>
}

export interface SupabaseStudyResult {
  data: unknown
  error: unknown | null
}

export interface SupabaseStudyClient {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): {
        maybeSingle(): PromiseLike<SupabaseStudyResult>
      }
    }
  }
  rpc(functionName: string, args: Record<string, unknown>): {
    single(): PromiseLike<SupabaseStudyResult>
  }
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

export class InvalidExpectedVersionError extends SyncError {
  constructor(version: unknown) {
    super(`Invalid expected version: ${String(version)}`)
    this.name = 'InvalidExpectedVersionError'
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
      assertExpectedVersion(current.version)
      let expectedVersion = current.version
      let candidate = next
      let base = current.state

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
            candidate = mergeStudyStatesFromBase(base, candidate, remote.state)
            base = remote.state
            expectedVersion = remote.version
          }
        }
      }

      throw new SyncConflictError()
    },

    async mutate(current: LoadedState, recipe: StudyMutation): Promise<LoadedState> {
      assertExpectedVersion(current.version)
      let latest = current

      for (let conflictCount = 0; conflictCount < MAX_CONFLICTS; conflictCount += 1) {
        // Recipes are required to be pure. Callers capture UUIDs and timestamps
        // outside the recipe so replaying against a newer snapshot is stable.
        const candidate = recipe(latest.state)
        try {
          return await dataSource.save(SYNC_CODE, latest.version, candidate)
        } catch (error) {
          if (!isVersionConflict(error)) {
            throw toSyncError(error)
          }
          if (conflictCount === MAX_CONFLICTS - 1) {
            throw new SyncConflictError({ cause: error })
          }

          const remote = await readOrThrow(dataSource)
          latest = remote ?? { state: createEmptyState(clock()), version: 0 }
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
  supabase: SupabaseStudyClient = asStudyClient(getSupabaseClient()),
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
      assertExpectedVersion(expectedVersion)
      const validatedNext = decodeStudyState(nextState)

      const { data, error } = await supabase
        .rpc('save_study_state', {
          expected_version: expectedVersion,
          next_state: validatedNext,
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
  if (!isPlainObject(value)) {
    throw new InvalidStudyStateError('$row', 'expected a plain object')
  }

  if (!Object.prototype.hasOwnProperty.call(value, 'state')) {
    throw new InvalidStudyStateError('$row.state', 'missing required field')
  }
  if (
    typeof value.version !== 'number' ||
    !Number.isSafeInteger(value.version) ||
    value.version <= 0
  ) {
    throw new InvalidStudyStateError('$row.version', 'expected a positive safe integer')
  }

  return { state: decodeStudyState(value.state), version: value.version }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function asStudyClient(client: SupabaseClient): SupabaseStudyClient {
  return client as unknown as SupabaseStudyClient
}

function isVersionConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '40001'
  )
}

function assertExpectedVersion(version: unknown): asserts version is number {
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
    throw new InvalidExpectedVersionError(version)
  }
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
