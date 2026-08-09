import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const migrationPath = resolve(process.cwd(), 'supabase/migrations/001_study_state.sql')

describe('study-state migration contract', () => {
  test('rejects null or negative expected versions before state and row logic', () => {
    const sql = readFileSync(migrationPath, 'utf8')
    const expectedVersionGuard = sql.indexOf(
      'if expected_version is null or expected_version < 0 then',
    )
    const stateGuard = sql.indexOf('if pg_catalog.jsonb_typeof(next_state)')
    const rowLock = sql.indexOf('select study_states.*')

    expect(expectedVersionGuard).toBeGreaterThan(-1)
    expect(expectedVersionGuard).toBeLessThan(stateGuard)
    expect(expectedVersionGuard).toBeLessThan(rowLock)
    expect(sql).toMatch(/errcode = '22023',[\s\S]*message = 'INVALID_EXPECTED_VERSION'/)
  })
})
