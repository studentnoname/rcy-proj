import { MockMissionRepository } from './MockMissionRepository'
export const createRepository = (_mode: string) => new MockMissionRepository()
