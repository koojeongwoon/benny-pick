<script setup lang="ts">
import { applicationFields, intakeTitle, intakeText, sameIntake, type GovernmentNotice, type GovernmentService, type Intake } from '~/utils/policySources';

const props = defineProps<{
  detail: Intake & { agency?: string; benefit?: string; method?: string; gov24?: GovernmentNotice };
  government: GovernmentService;
}>();
// A link can disappear or change between a search and opening the card.
const notice = computed(() => {
  const linked = props.detail.gov24;
  return linked && linked.id === props.government.id && sameIntake(linked, props.government) ? linked : undefined;
});
const welfareText = computed(() => props.detail.benefit
  ?.replace(/(원|\))(?=(?:첫째|둘째|셋째|넷째|다섯째|여섯째)\s*자녀)/g, '$1\n'));
</script>

<template>
  <div class="comparison">
    <section>
      <h3>복지로</h3>
      <p v-if="detail.agency" class="agency">{{ detail.agency }}</p>
      <dl>
        <dt>{{ intakeTitle(detail) }}</dt><dd>{{ intakeText(detail) || detail.period }}</dd>
        <template v-if="detail.method && detail.method!=='직접입력'">
          <dt>신청 방법</dt><dd>{{ applicationFields(detail.method) }}</dd>
        </template>
      </dl>
      <p>{{ welfareText || '지원 내용이 별도로 적혀 있지 않아요.' }}</p>
    </section>
    <section>
      <h3>정부24</h3>
      <template v-if="notice">
        <p class="agency">{{ [notice.agency, notice.department].filter(Boolean).join(' · ') }}</p>
        <dl v-if="notice.period || (notice.method && notice.method!=='직접입력')">
          <template v-if="notice.period"><dt>{{ intakeTitle(notice) }}</dt><dd>{{ intakeText(notice) || notice.period }}</dd></template>
          <template v-if="notice.method && notice.method!=='직접입력'"><dt>신청 방법</dt><dd>{{ applicationFields(notice.method) }}</dd></template>
        </dl>
        <p>{{ notice.benefit || '지원 내용이 별도로 적혀 있지 않아요.' }}</p>
        <details v-if="notice.target || notice.criteria">
          <summary>정부24 지원 대상과 선정 기준</summary>
          <ChatPolicySourceText :target="notice.target" :criteria="notice.criteria" />
        </details>
      </template>
      <p v-else>현재 이 사업에 연결된 정부24 안내를 확인할 수 없어요. 다시 검색해 주세요.</p>
    </section>
  </div>
</template>

<style scoped>
.comparison { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(245px,100%),1fr)); gap:12px; margin-top:12px; }
section { min-width:0; background:#f5f8fb; padding:12px; border-radius:9px; overflow-wrap:anywhere; }
h3,summary { color:#195784; font-size:.94rem; font-weight:750; }
.agency { color:#516675; font-size:.84rem; margin-top:2px; }
p,dl { margin-top:8px; font-size:.92rem; white-space:pre-line; line-height:1.6; }
dl { display:grid; grid-template-columns:auto 1fr; gap:4px 10px; }
dt { font-weight:650; }
details { margin-top:12px; }
summary { cursor:pointer; }
</style>
