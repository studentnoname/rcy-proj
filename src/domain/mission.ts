export const missionCategories = ['활동형', '교류형', 'RCY 연계형', '봉사형', '외부활동형'] as const
export type MissionCategory = (typeof missionCategories)[number]

export interface Mission {
  id: string
  title: string
  description: string
  basePoint: number | null
  repeatPoint: number
  category: MissionCategory
  oneTime?: boolean
  dailyLimit?: number
  categoryDailyLimit?: number
  enabled?: boolean
}
