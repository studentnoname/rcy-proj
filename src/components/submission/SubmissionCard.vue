<script setup lang="ts">
import type { Submission } from '../../domain/submission'
import type { Mission } from '../../domain/mission'
import AppIcon from '../AppIcon.vue'
import { ref } from 'vue'

defineProps<{
  submission: Submission
  teamName: string
  mission: Mission
  expectedPoint: number
  repeated: boolean
  busy: boolean
  expanded: boolean
  error: string
}>()

defineEmits<{
  review: [id: string, action: 'approve' | 'reject', reason?: string]
  toggle: [id: string]
}>()
const broken = ref(false)
const rejectionReason = ref('')
const photoDialog = ref<HTMLDialogElement>()
const date = (value: string) =>
  new Intl.DateTimeFormat('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
</script>
<template>
  <article
    class="review-card"
    :class="{ expanded }"
    :aria-label="teamName + ' ' + mission.title + ' 인증'"
  >
    <div class="review-summary">
      <div class="review-summary-main">
        <div class="review-meta">
          <span class="team-pill">{{ teamName }}</span>
          <time :datetime="submission.submittedAt">{{ date(submission.submittedAt) }}</time>
        </div>
        <h3>{{ mission.title }}</h3>
        <p v-show="!expanded" class="review-snippet">
          {{ submission.note || '사진으로 남긴 인증' }}
        </p>
      </div>
      <div class="review-summary-end">
        <strong>승인 시 +{{ expectedPoint }}점</strong>
        <button
          type="button"
          class="button secondary review-toggle"
          :aria-expanded="expanded"
          :aria-controls="'review-detail-' + submission.id"
          :disabled="busy"
          @click="$emit('toggle', submission.id)"
        >
          {{ expanded ? '상세 닫기' : '심사하기' }}
          <AppIcon name="down" :size="16" />
        </button>
      </div>
    </div>
    <div v-show="expanded" :id="'review-detail-' + submission.id" class="review-detail">
      <template v-if="expanded">
        <div class="review-evidence" :class="{ 'with-photo': submission.hasProof }">
          <div v-if="submission.hasProof" class="review-proof">
            <button
              v-if="!broken && submission.proofUrl"
              type="button"
              class="proof-enlarge"
              @click="photoDialog?.showModal()"
              :aria-label="teamName + ' ' + mission.title + ' 인증 사진 크게 보기'"
            >
              <img
                :src="submission.proofUrl"
                :alt="teamName + ' ' + mission.title + ' 인증 사진'"
                @error="broken = true"
              />
            </button>
            <dialog
              v-if="submission.proofUrl"
              ref="photoDialog"
              class="photo-dialog"
              aria-label="인증 사진 크게 보기"
              @click="$event.target === photoDialog && photoDialog?.close()"
            >
              <button type="button" class="button secondary" @click="photoDialog?.close()">
                사진 닫기
              </button>
              <img :src="submission.proofUrl" alt="확대한 인증 사진" />
            </dialog>
            <div v-else-if="broken" class="no-proof">
              <AppIcon name="info" :size="26" />
              <span>사진을 불러오지 못했어요</span>
              <button class="text-button" @click="broken = false">다시 불러오기</button>
            </div>
            <div v-else class="no-proof" role="status">사진을 불러오고 있어요…</div>
          </div>
          <div class="review-evidence-text">
            <h4>활동 설명</h4>
            <p class="review-note">{{ submission.note || '사진으로 활동을 인증했어요.' }}</p>
            <p class="review-attempt">{{ repeated ? '반복 수행 예상' : '최초 수행 예상' }}</p>
          </div>
        </div>
        <p v-if="error" class="field-error" role="alert">{{ error }}</p>
        <label :for="'reason-' + submission.id" class="reject-label">
          반려 사유
          <span>반려할 때만 입력</span>
        </label>
        <textarea
          :id="'reason-' + submission.id"
          v-model="rejectionReason"
          rows="2"
          maxlength="300"
          :disabled="busy"
          placeholder="다시 인증할 때 보완할 내용을 적어 주세요."
        ></textarea>
        <div class="review-actions">
          <button
            class="button secondary"
            :disabled="busy"
            @click="$emit('review', submission.id, 'reject', rejectionReason)"
          >
            <AppIcon name="close" :size="16" />
            반려
          </button>
          <button
            class="button primary"
            :disabled="busy"
            @click="$emit('review', submission.id, 'approve')"
          >
            <AppIcon :name="busy ? 'clock' : 'check'" :size="16" />
            승인
          </button>
        </div>
      </template>
    </div>
  </article>
</template>

<style scoped>
.proof-enlarge {
  padding: 0;
  border: 0;
  background: transparent;
  width: 100%;
  cursor: zoom-in;
}
.photo-dialog {
  margin: auto;
  padding: 16px;
  border: 0;
  border-radius: 12px;
  max-width: 94vw;
  max-height: 94dvh;
}
.photo-dialog::backdrop {
  background: rgb(0 0 0 / 70%);
}
.review-detail .review-proof .photo-dialog img {
  display: block;
  height: auto;
  width: auto;
  max-width: 85vw;
  max-height: 75dvh;
  object-fit: contain;
  margin-top: 12px;
}
.reject-label {
  display: block;
  font-size: 13px;
  margin-top: 18px;
}
.reject-label span {
  font-size: 12px;
  color: #626b55;
  margin-left: 8px;
}
textarea {
  display: block;
  width: 100%;
  min-height: 64px;
  font: inherit;
  font-size: 14px;
  margin-top: 8px;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefa;
}
.review-card {
  display: block;
}
.review-card.expanded {
  border-color: #a6b091;
}
.review-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 20px 24px;
}
.review-summary-main {
  min-width: 0;
  flex: 1;
}
.review-meta {
  justify-content: flex-start;
  gap: 14px;
  flex-wrap: wrap;
}
.review-meta time {
  font-size: 12px;
}
.review-summary h3 {
  font-size: 18px;
  line-height: 1.6;
  margin-top: 10px;
}
.review-snippet {
  font-size: 13px;
  color: #626c57;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 6px;
}
.review-summary-end {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex-shrink: 0;
  gap: 12px;
}
.review-summary-end > strong {
  font-size: 14px;
  color: #526b3f;
  font-weight: 600;
}
.review-toggle {
  min-height: 44px;
}
.review-toggle[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.review-detail {
  border-top: 1px solid var(--line);
  padding: 24px;
}
.review-evidence {
  display: grid;
  gap: 24px;
}
.review-evidence.with-photo {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}
.review-detail .review-proof {
  min-height: 160px;
  max-height: none;
  border: 1px solid var(--line);
  border-radius: 8px;
  overflow: hidden;
}
.review-detail .review-proof img {
  height: 260px;
  width: 100%;
  object-fit: contain;
}
.review-evidence-text {
  min-width: 0;
}
.review-evidence-text h4 {
  font-size: 13px;
  color: #5b6650;
  margin: 0;
}
.review-note {
  font-size: 14px;
  line-height: 1.9;
  overflow-wrap: anywhere;
}
.review-attempt {
  color: #656e59;
  font-size: 12px;
  margin-top: 16px;
}
.review-detail .review-actions {
  justify-content: flex-end;
  border-top: 1px solid var(--line);
  margin-top: 20px;
  padding-top: 16px;
  width: 100%;
}
.review-detail .review-actions .button {
  font-size: 14px;
  min-height: 44px;
  min-width: 100px;
}
.review-detail .field-error {
  font-size: 13px;
  margin-top: 16px;
}
.review-detail .text-button {
  min-height: 44px;
  font-size: 12px;
}
@media (max-width: 600px) {
  .review-summary {
    padding: 18px;
    gap: 12px;
    flex-wrap: wrap;
  }
  .review-summary-main {
    flex-basis: 100%;
  }
  .review-summary-end {
    flex-direction: row;
    width: 100%;
    justify-content: space-between;
    align-items: center;
  }
  .review-summary h3 {
    font-size: 18px;
  }
  .review-meta {
    gap: 10px;
  }
  .review-detail {
    padding: 18px;
  }
  .review-evidence.with-photo {
    grid-template-columns: 1fr;
  }
  .review-detail .review-actions .button {
    flex: 1;
  }
}
</style>
