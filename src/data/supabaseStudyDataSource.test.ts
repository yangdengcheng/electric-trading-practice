import { describe, expect, test } from 'vitest'
import { createEmptyState } from '../domain/state'
import { InvalidStudyStateError } from '../domain/studyStateCodec'
import type { StudyState } from '../domain/types'
import {
  SYNC_CODE,
  createSupabaseStudyDataSource,
  type SupabaseStudyClient,
  type SupabaseStudyResult,
} from './studyRepository'

const validState = createEmptyState('2026-08-09T00:00:00.000Z')

describe('Supabase study data source', () => {
  test('returns null when the YDC row does not exist', async () => {
    const client = new FluentSupabaseFake({ data: null, error: null })
    const source = createSupabaseStudyDataSource(client)

    await expect(source.read(SYNC_CODE)).resolves.toBeNull()
    expect(client.readCalls).toEqual([
      ['from', 'study_states'],
      ['select', 'state, version'],
      ['eq', 'sync_code', SYNC_CODE],
      ['maybeSingle'],
    ])
  })

  test('decodes a valid read row', async () => {
    const client = new FluentSupabaseFake({
      data: { state: validState, version: 2 },
      error: null,
    })

    await expect(createSupabaseStudyDataSource(client).read(SYNC_CODE)).resolves.toEqual({
      state: validState,
      version: 2,
    })
  })

  test('preserves a read error', async () => {
    const error = { code: '42501', message: 'permission denied' }
    const client = new FluentSupabaseFake({ data: null, error })

    await expect(createSupabaseStudyDataSource(client).read(SYNC_CODE)).rejects.toBe(error)
  })

  test('validates next state before calling the save RPC', async () => {
    const client = new FluentSupabaseFake({ data: null, error: null })
    const malformed = { ...validState, schemaVersion: 2 } as unknown as StudyState

    await expect(
      createSupabaseStudyDataSource(client).save(SYNC_CODE, 1, malformed),
    ).rejects.toBeInstanceOf(InvalidStudyStateError)
    expect(client.rpcCalls).toEqual([])
  })

  test.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN])(
    'rejects invalid expected version %s before calling the RPC',
    async (version) => {
      const client = new FluentSupabaseFake({ data: null, error: null })

      await expect(
        createSupabaseStudyDataSource(client).save(SYNC_CODE, version, validState),
      ).rejects.toThrow('Invalid expected version')
      expect(client.rpcCalls).toEqual([])
    },
  )

  test('calls the RPC and decodes its returned server row', async () => {
    const returned = createEmptyState('2026-08-09T01:00:00.000Z')
    const client = new FluentSupabaseFake(
      { data: null, error: null },
      { data: { state: returned, version: 3, updated_at: '2026-08-09T01:00:00.000Z' }, error: null },
    )

    await expect(
      createSupabaseStudyDataSource(client).save(SYNC_CODE, 2, validState),
    ).resolves.toEqual({ state: returned, version: 3 })
    expect(client.rpcCalls).toEqual([
      ['rpc', 'save_study_state', { expected_version: 2, next_state: validState }],
      ['single'],
    ])
  })

  test('preserves a 40001 RPC conflict for repository retry handling', async () => {
    const conflict = { code: '40001', message: 'VERSION_CONFLICT' }
    const client = new FluentSupabaseFake(
      { data: null, error: null },
      { data: null, error: conflict },
    )

    await expect(
      createSupabaseStudyDataSource(client).save(SYNC_CODE, 2, validState),
    ).rejects.toBe(conflict)
  })

  test.each([
    ['missing state', { version: 1 }],
    ['malformed state', { state: { schemaVersion: 1 }, version: 1 }],
    ['zero version', { state: validState, version: 0 }],
    ['fractional version', { state: validState, version: 1.5 }],
    ['unsafe version', { state: validState, version: Number.MAX_SAFE_INTEGER + 1 }],
  ])('rejects a returned row with %s', async (_label, row) => {
    const client = new FluentSupabaseFake({ data: row, error: null })

    await expect(createSupabaseStudyDataSource(client).read(SYNC_CODE)).rejects.toBeInstanceOf(
      InvalidStudyStateError,
    )
  })
})

class FluentSupabaseFake implements SupabaseStudyClient {
  readCalls: unknown[][] = []
  rpcCalls: unknown[][] = []

  constructor(
    private readonly readResult: SupabaseStudyResult,
    private readonly rpcResult: SupabaseStudyResult = { data: null, error: null },
  ) {}

  from(table: string) {
    this.readCalls.push(['from', table])
    return {
      select: (columns: string) => {
        this.readCalls.push(['select', columns])
        return {
          eq: (column: string, value: string) => {
            this.readCalls.push(['eq', column, value])
            return {
              maybeSingle: async () => {
                this.readCalls.push(['maybeSingle'])
                return this.readResult
              },
            }
          },
        }
      },
    }
  }

  rpc(functionName: string, args: Record<string, unknown>) {
    this.rpcCalls.push(['rpc', functionName, args])
    return {
      single: async () => {
        this.rpcCalls.push(['single'])
        return this.rpcResult
      },
    }
  }
}
