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
  const mutationTailRef = useRef<Promise<void>>(Promise.resolve())
  const pendingMutationsRef = useRef(0)
  const [snapshot, setSnapshot] = useState<LoadedState | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<Error | null>(null)

  const getRepository = useCallback(() => {
    if (repositoryRef.current === undefined) {
      repositoryRef.current = createSupabaseStudyRepository()
    }
    return repositoryRef.current
  }, [])

  const commit = useCallback((next: LoadedState) => {
    snapshotRef.current = next
    setSnapshot(next)
    setLoaded(true)
  }, [])

  const reload = useCallback(async () => {
    await mutationTailRef.current
    setError(null)
    try {
      commit(await getRepository().load())
    } catch (reason) {
      setError(asError(reason))
      setLoaded(snapshotRef.current !== null)
    }
  }, [commit, getRepository])

  useEffect(() => {
    void reload()
  }, [reload])

  const enqueueMutation = useCallback(
    (operation: (repo: StudyRepository, current: LoadedState) => Promise<LoadedState>) => {
      pendingMutationsRef.current += 1
      setSaving(true)

      const run = mutationTailRef.current.then(async () => {
        const current = snapshotRef.current
        if (current === null) {
          setError(new Error('云端学习进度尚未加载，请重新加载后再试。'))
          return
        }

        setError(null)
        try {
          commit(await operation(getRepository(), current))
        } catch (reason) {
          setError(asError(reason))
        }
      })

      mutationTailRef.current = run.finally(() => {
        pendingMutationsRef.current -= 1
        if (pendingMutationsRef.current === 0) {
          setSaving(false)
        }
      })

      return mutationTailRef.current
    },
    [commit, getRepository],
  )

  const update = useCallback(
    (recipe: (current: StudyState) => StudyState) =>
      enqueueMutation((repo, current) => repo.save(current, recipe(current.state))),
    [enqueueMutation],
  )

  const reset = useCallback(
    () => enqueueMutation((repo) => repo.reset()),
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
