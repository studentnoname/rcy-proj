import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'
import type { Team } from '../domain/team'
import catalog from './missions.json'

export const mockTeams: Team[] = Array.from({ length: 12 }, (_, i) => ({
  id: 'team' + String(i + 1).padStart(2, '0'),
  name: '친바 ' + (i + 1) + '조',
}))
export const mockMissions = catalog as Mission[]

// A new event starts empty in both the demo and the shared backend.
export function createMockSubmissions(): Submission[] {
  return []
}
