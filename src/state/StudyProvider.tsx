import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  createSupabaseStudyRepository,
  type LoadedState,
  type StudyRepository,
} from '../data/studyRepository'
import type { StudyState } from '../domain/types'
import { clearAllExamDrafts } from './examDraftStore'
import { clearAllPracticeDrafts } from './practiceDraftStore'
import { clearAllWrongBookDrafts } from './wrongBookDraftStore'

export interface StudyContextValue {
  loaded: boolean
  saving: boolean
  error: Error | null
  state: StudyState | null
  version: number | null
  reload: () => Promise<void>
  update: (recipe: (current: StudyState) => StudyState) => Promise<void>
  reset: () => Promise<void>
}

interface StudyProviderProps {
  children: ReactNode
  repository?: StudyRepository
}

const StudyContext = createContext<StudyContextValue | null>(null)

export function StudyProvider({ children, repository }: StudyProviderProps) {
  const repositoryRef = useRef<StudyRepository | undefined>(repository)
  const snapshotRef = useRef<LoadedState | null>(null)
  const operationTailRef = useRef<Promise<void>>(Promise.resolve())
  const mountedRef = useRef(false)
  const generationRef = useRef(0)
  const pendingMutationsRef = useRef(0)
  const [snapshot, setSnapshot] = useState<LoadedState | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<Error | null>(null)

  const isActive = useCallback(
    (generation: number) => mountedRef.current && generationRef.current === generation,
    [],
  )

  const getRepository = useCallback(() => {
    if (repositoryRef.current === undefined) {
      repositoryRef.current = createSupabaseStudyRepository()
    }
    return repositoryRef.current
  }, [])

  const commit = useCallback(
    (next: LoadedState, generation: number) => {
      if (!isActive(generation)) {
        return
      }
      snapshotRef.current = next
      setSnapshot(next)
      setLoaded(true)
    },
    [isActive],
  )

  const enqueueOperation = useCallback(
    <T,>(operation: (generation: number) => Promise<T>): Promise<T> => {
      const generation = generationRef.current
      const callerPromise = operationTailRef.current.then(() => operation(generation))

      // Callers receive the real outcome, while the internal tail always heals so
      // one rejected cloud request cannot poison every later operation.
      operationTailRef.current = callerPromise.then(
        () => undefined,
        () => undefined,
      )
      return callerPromise
    },
    [],
  )

  const reload = useCallback(
    () =>
      enqueueOperation(async (generation) => {
        if (isActive(generation)) {
          setError(null)
        }
        try {
          const next = await getRepository().load()
          commit(next, generation)
        } catch (reason) {
          const nextError = asError(reason)
          if (isActive(generation)) {
            setError(nextError)
            setLoaded(snapshotRef.current !== null)
          }
          throw nextError
        }
      }),
    [commit, enqueueOperation, getRepository, isActive],
  )

  useEffect(() => {
    mountedRef.current = true
    generationRef.current += 1
    void reload().catch(() => undefined)

    return () => {
      mountedRef.current = false
      generationRef.current += 1
    }
  }, [reload])

  const enqueueMutation = useCallback(
    (operation: (repo: StudyRepository, current: LoadedState) => Promise<LoadedState>) => {
      pendingMutationsRef.current += 1
      if (mountedRef.current) {
        setSaving(true)
      }

      return enqueueOperation(async (generation) => {
        try {
          const current = snapshotRef.current
          if (current === null) {
            const notLoadedError = new Error(
              '云端学习进度尚未加载，请重新加载后再试。',
            )
            if (isActive(generation)) {
              setError(notLoadedError)
            }
            throw notLoadedError
          }

          if (isActive(generation)) {
            setError(null)
          }
          try {
            const next = await operation(getRepository(), current)
            commit(next, generation)
          } catch (reason) {
            const nextError = asError(reason)
            if (isActive(generation)) {
              setError(nextError)
            }
            throw nextError
          }
        } finally {
          pendingMutationsRef.current -= 1
          if (isActive(generation) && pendingMutationsRef.current === 0) {
            setSaving(false)
          }
        }
      })
    },
    [commit, enqueueOperation, getRepository, isActive],
  )

  const update = useCallback(
    (recipe: (current: StudyState) => StudyState) =>
      enqueueMutation((repo, current) => repo.mutate(current, recipe)),
    [enqueueMutation],
  )

  const reset = useCallback(
    () => enqueueMutation(async (repo) => {
      const next = await repo.reset()
      clearAllExamDrafts()
      clearAllPracticeDrafts()
      clearAllWrongBookDrafts()
      return next
    }),
    [enqueueMutation],
  )

  const value = useMemo<StudyContextValue>(
    () => ({
      loaded,
      saving,
      error,
      state: snapshot?.state ?? null,
      version: snapshot?.version ?? null,
      reload,
      update,
      reset,
    }),
    [error, loaded, reload, reset, saving, snapshot, update],
  )

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>
}

export function useStudy(): StudyContextValue {
  const value = useContext(StudyContext)
  if (value === null) {
    throw new Error('useStudy must be used within a StudyProvider')
  }
  return value
}

function asError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason))
}
