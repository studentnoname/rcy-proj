import type { Submission } from '../domain/submission'

export interface PublicSnapshot {
  version: string
  submissions?: Submission[]
  changes?: Submission[]
  deletedIds?: string[]
  reset?: boolean
}

// Share concurrent reads and discard any response overtaken by a local mutation.
export class PublicSubmissionCache {
  private version: string | null = null
  private records: Submission[] = []
  private generation = 0
  private pending?: Promise<Submission[]>

  constructor(private fetchSnapshot: (version: string | null) => Promise<PublicSnapshot>) {}

  invalidate() {
    this.generation++
  }

  read(): Promise<Submission[]> {
    if (this.pending) return this.pending
    this.pending = this.readCurrent().finally(() => {
      this.pending = undefined
    })
    return this.pending
  }

  private async readCurrent(): Promise<Submission[]> {
    for (;;) {
      const generation = this.generation
      const response = await this.fetchSnapshot(this.version)
      if (generation !== this.generation) continue
      if (response.submissions) this.records = response.submissions
      else if (response.changes) {
        if (response.reset || response.changes.length || response.deletedIds?.length) {
          const items = new Map((response.reset ? [] : this.records).map((s) => [s.id, s]))
          for (const id of response.deletedIds ?? []) items.delete(id)
          for (const submission of response.changes) items.set(submission.id, submission)
          this.records = [...items.values()].sort(
            (a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id),
          )
        }
      } else if (response.version !== this.version) throw new Error('기록을 다시 불러와 주세요.')
      this.version = response.version
      return this.records
    }
  }
}
