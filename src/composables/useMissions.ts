import { inject, readonly, ref, shallowRef, type InjectionKey } from 'vue'
import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'
import type { Team } from '../domain/team'
import type { AdminSession } from '../domain/admin'
import type {
  CreateSubmissionInput,
  MissionRepository,
  ReviewQuery,
  ReviewPage,
} from '../repositories/MissionRepository'

export function createMissionStore(repository: MissionRepository) {
  const teams = shallowRef<Team[]>([])
  const missions = shallowRef<Mission[]>([])
  const submissions = shallowRef<Submission[]>([])
  const loading = ref(true)
  const error = ref('')
  const notice = ref('')
  const syncError = ref('')
  const lastSyncedAt = ref<string | null>(null)
  const adminSession = shallowRef<AdminSession | null>(null)
  let mutationVersion = 0
  async function checkAdmin() {
    adminSession.value = await repository.getAdminSession()
    return adminSession.value
  }
  async function loginAdmin(username: string, password: string, code?: string) {
    adminSession.value = await repository.loginAdmin(username, password, code)
  }
  async function logoutAdmin() {
    adminSession.value = null
    await repository.logoutAdmin()
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const [nextTeams, nextMissions, nextSubmissions] = await Promise.all([
        repository.getTeams(),
        repository.getMissions(),
        repository.getSubmissions(),
      ])
      teams.value = nextTeams
      missions.value = nextMissions
      submissions.value = nextSubmissions
      lastSyncedAt.value = new Date().toISOString()
      syncError.value = ''
    } catch (cause) {
      error.value =
        cause instanceof Error ? cause.message : '데이터를 불러오지 못했어요. 다시 시도해 주세요.'
    } finally {
      loading.value = false
    }
  }

  function upsert(submission: Submission) {
    mutationVersion++
    submissions.value = [...submissions.value.filter((s) => s.id !== submission.id), submission]
  }
  async function refreshPublic() {
    const version = mutationVersion
    try {
      const records = await repository.getSubmissions()
      const [nextTeams, nextMissions] = await Promise.all([
        repository.getTeams(),
        repository.getMissions(),
      ])
      teams.value = nextTeams
      missions.value = nextMissions
      if (version === mutationVersion) submissions.value = records
      lastSyncedAt.value = new Date().toISOString()
      syncError.value = ''
    } catch {
      syncError.value = '연결이 지연되어 마지막으로 확인한 기록을 표시하고 있어요.'
    }
  }

  async function createSubmission(input: CreateSubmissionInput) {
    const submission = await repository.createSubmission(input)
    upsert(submission)
    notice.value = '인증을 제출했어요. 관리자 승인 후 점수가 반영됩니다.'
    return submission
  }

  async function reviewSubmission(id: string, action: 'approve' | 'reject', reason = '') {
    const submission =
      action === 'approve'
        ? await repository.approveSubmission(id)
        : await repository.rejectSubmission(id, reason)
    upsert(submission)
    notice.value =
      action === 'approve'
        ? `인증을 승인했어요. ${submission.awardedPoint}점이 반영되었습니다.`
        : '인증을 반려했어요. 점수는 변경되지 않았습니다.'
    return submission
  }

  async function getReviewPage(query: ReviewQuery): Promise<ReviewPage> {
    if (repository.getReviewPage) return repository.getReviewPage(query)
    const records = (await repository.getReviewSubmissions())
      .filter((s) => !query.teamId || s.teamId === query.teamId)
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id))
    const rest = records.filter(
      (s) =>
        !query.cursor ||
        s.submittedAt > query.cursor.time ||
        (s.submittedAt === query.cursor.time && s.id > query.cursor.id),
    )
    const items = rest.slice(0, query.limit ?? 6)
    const last = items.at(-1)
    return {
      items,
      total: records.length,
      next: last && rest.length > items.length ? { time: last.submittedAt, id: last.id } : null,
    }
  }

  return {
    adminSession: readonly(adminSession),
    checkAdmin,
    loginAdmin,
    logoutAdmin,
    getReviewSubmissions: () => repository.getReviewSubmissions(),
    getReviewPage,
    getProofUrl: (id: string) => repository.getProofUrl(id),
    releaseProofs: () => repository.releaseProofs?.(),
    touchAdmin: () => repository.touchAdmin?.() ?? Promise.resolve(true),
    mfa: repository.enrollMfa
      ? {
          status: () => repository.getMfaStatus!(),
          summary: () => repository.getPhotoSecurity!(),
          enroll: () => repository.enrollMfa!(),
          verify: (id: string, code: string) => repository.verifyMfa!(id, code),
        }
      : undefined,
    teams: readonly(teams),
    missions: readonly(missions),
    submissions: readonly(submissions),
    loading: readonly(loading),
    error: readonly(error),
    notice: readonly(notice),
    syncError: readonly(syncError),
    lastSyncedAt: readonly(lastSyncedAt),
    load,
    refreshPublic,
    createSubmission,
    reviewSubmission,
    dismissNotice: () => {
      notice.value = ''
    },
  }
}

export type MissionStore = ReturnType<typeof createMissionStore>
export const missionStoreKey: InjectionKey<MissionStore> = Symbol('mission-store')
export function useMissions() {
  const store = inject(missionStoreKey)
  if (!store) throw new Error('Mission store is not provided')
  return store
}
