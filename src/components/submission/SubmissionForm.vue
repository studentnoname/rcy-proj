<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { validateProofContent } from '../../services/proofService'
import AppIcon from '../AppIcon.vue'
import { repositoryMode } from '../../repositories'
defineProps<{ busy: boolean; error: string }>()
const emit = defineEmits<{ submit: [input: { proof: File; note: string }] }>()
const proof = ref<File>()
const preview = ref('')
const note = ref('')
const fileError = ref('')
const formError = ref('')
const fileInput = ref<HTMLInputElement>()
const checking = ref(false)
let selection = 0
function clearProof() {
  selection++
  checking.value = false
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
  proof.value = undefined
  fileError.value = ''
  if (fileInput.value) fileInput.value.value = ''
}
async function selectProof(file?: File) {
  if (!file) return
  clearProof()
  const current = selection
  checking.value = true
  try {
    await validateProofContent(file)
    if (current !== selection) return
    proof.value = file
    preview.value = URL.createObjectURL(file)
    formError.value = ''
  } catch (error) {
    if (current === selection)
      fileError.value = error instanceof Error ? error.message : '사진을 확인하지 못했어요.'
  } finally {
    if (current === selection) checking.value = false
  }
}
function onFile(event: Event) {
  selectProof((event.target as HTMLInputElement).files?.[0])
}
function brokenPreview() {
  clearProof()
  fileError.value = '사진을 열 수 없어요. 정상적인 이미지 파일을 다시 선택해 주세요.'
}
function submit() {
  formError.value = ''
  if (fileError.value || checking.value) return
  if (!proof.value) {
    formError.value = '인증 사진을 첨부해 주세요.'
    return
  }
  emit('submit', { proof: proof.value, note: note.value.trim() })
}
onBeforeUnmount(() => {
  selection++
  if (preview.value) URL.revokeObjectURL(preview.value)
})
</script>
<template>
  <form class="submission-form" @submit.prevent="submit">
    <p id="submission-requirement" class="submission-requirement">
      인증 사진을 첨부해 주세요. 활동 설명은 선택이에요.
    </p>
    <fieldset :disabled="busy" aria-describedby="submission-requirement">
      <legend class="sr-only">활동 인증 입력</legend>
      <div class="field-heading">
        <label for="proof">인증 사진</label>
        <span>필수</span>
      </div>
      <p id="proof-help" class="field-help">JPG, PNG, WEBP, 정지 GIF · 최대 10MB · 2,400만 화소</p>
      <details v-if="repositoryMode === 'supabase'" class="photo-privacy">
        <summary>사진 이용·보관 안내</summary>
        <p class="field-help">
          사진은 활동 인증 심사를 위해 관리자만 확인해요. 위치 정보는 제거하며, 전송 복구용 축소
          사진은 이 기기에 최대 72시간 보관하고 사이트 재방문 시 정리해요. 서버 사진의 보관 종료일은
          운영자가 안내할 예정이며, 삭제 요청은 행사 운영자에게 알려주세요.
        </p>
      </details>
      <div
        v-if="!preview"
        class="upload-area"
        @dragover.prevent
        @drop.prevent="selectProof($event.dataTransfer?.files[0])"
      >
        <input
          id="proof"
          ref="fileInput"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          :aria-invalid="!!fileError"
          aria-describedby="proof-help proof-error"
          @change="onFile"
        />
        <label for="proof">
          <span class="upload-icon"><AppIcon name="camera" :size="24" /></span>
          <strong>인증 사진 선택</strong>
          <span class="drop-hint">또는 여기로 끌어다 놓기</span>
        </label>
      </div>
      <div v-else class="proof-preview">
        <img :src="preview" alt="선택한 인증 사진 미리보기" @error="brokenPreview" />
        <div>
          <span>{{ proof?.name }}</span>
          <button type="button" class="text-button" @click="clearProof">
            <AppIcon name="close" :size="15" />
            사진 삭제
          </button>
        </div>
      </div>
      <p id="proof-error" class="field-error" role="alert">{{ fileError }}</p>
      <button v-if="fileError" type="button" class="text-button" @click="clearProof">
        다른 사진 선택하기
      </button>
      <p v-if="checking" class="field-help" role="status">사진을 확인하고 있어요…</p>
      <div class="field-heading">
        <label for="note">어떤 순간이었나요?</label>
        <span>{{ note.length }} / 1,000</span>
      </div>
      <textarea
        id="note"
        v-model="note"
        rows="4"
        maxlength="1000"
        placeholder="누구와, 어디서, 어떤 활동을 했는지 들려주세요."
        aria-describedby="submission-requirement form-error"
        :aria-invalid="!!formError"
        @input="formError = ''"
      ></textarea>
    </fieldset>
    <p id="form-error" class="field-error" role="alert">{{ formError || error }}</p>
    <button
      class="button primary submit-button"
      type="submit"
      :disabled="busy || checking || !!fileError"
    >
      <AppIcon :name="busy ? 'clock' : 'camera'" :size="18" />
      {{ busy ? '인증을 제출하고 있어요…' : '인증 요청' }}
    </button>
    <p class="submission-aftercare">제출 후 승인 대기 · 관리자 승인 후 점수 반영</p>
  </form>
</template>

<style scoped>
.submission-requirement {
  color: #626b55;
  font-size: 13px;
  line-height: 1.8;
  margin-bottom: 20px;
}
.field-heading label {
  font-size: 14px;
}
.field-help {
  font-size: 12px;
}
.upload-area {
  min-height: 142px;
}
.upload-area label {
  padding: 18px;
  gap: 6px;
}
.upload-area label > strong {
  font-size: 14px;
  color: #506345;
}
.upload-icon {
  width: 38px;
  height: 38px;
  margin: 0;
}
.field-error {
  font-size: 12px;
}
.field-error:empty {
  margin-bottom: 20px;
}
.submission-form textarea {
  font-size: 14px;
  min-height: 110px;
}
.submit-button {
  min-height: 48px;
  font-size: 14px;
  margin-top: 4px;
}
.submission-aftercare {
  font-size: 12px;
  line-height: 1.8;
  color: #626b55;
  text-align: center;
  margin-top: 12px;
}
.proof-preview > div {
  color: #626b55;
}
.text-button {
  min-height: 44px;
  font-size: 12px;
}
@media (max-width: 520px) {
  .submission-form textarea {
    font-size: 16px;
  }
  .upload-area {
    min-height: 120px;
  }
  .upload-area label {
    padding: 20px 12px;
  }
  .upload-area label > .drop-hint {
    display: none;
  }
}
</style>
