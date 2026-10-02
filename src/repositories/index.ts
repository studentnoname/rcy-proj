import type { MissionRepository } from './MissionRepository'
import { createRepository } from '#repository'

export const repositoryMode = import.meta.env.VITE_REPOSITORY || 'mock'
if (!['mock', 'local', 'firebase', 'supabase'].includes(repositoryMode))
  throw new Error('알 수 없는 저장소 설정입니다.')
export const missionRepository: MissionRepository = createRepository(repositoryMode)
