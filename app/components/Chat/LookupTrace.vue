<script setup lang="ts">
import { noticeNames } from '~/utils/policySources';
import { lookupEvidence, lookupOperations, lookupPointLabel, type LookupTrace } from '~/utils/lookupTrace';

defineProps<{
  trace: LookupTrace;
  policyId: string;
  priority: string;
  area?: string;
  province?: string;
  governmentId?: string;
  grouped?: boolean;
}>();
</script>

<template>
  <details class="lookup-trace">
    <summary>조회 경로 보기</summary>
    <div class="trace-body">
      <p class="trace-meta">{{ trace.source ? noticeNames[trace.source] : '복지로' }}
        <code>{{ trace.source==='gov24' ? governmentId : policyId }}</code> · 검색 점수 {{ priority }}점</p>
      <section v-if="trace.retrieval">
        <h3>어떻게 찾았나요?</h3>
        <p v-if="trace.retrieval.by==='identifier'">입력한 공고번호로 직접 조회했어요.</p>
        <p v-else-if="trace.retrieval.by==='catalogue'">AI 해석 없이 질문에 나온 조건을 정책 분류와 대조했어요.</p>
        <p v-else-if="trace.retrieval.planRejected">AI가 고른 조건을 확인할 수 없어 입력한 문구로 조회했어요.</p>
        <p v-else-if="trace.retrieval.by==='literal'">AI 해석 없이 입력한 문구로 조회했어요.</p>
        <p v-else-if="trace.retrieval.planVersion===2">AI가 선택한 조회 방식과 실제 검색 조건을 대조했어요.</p>
        <p v-else-if="trace.retrieval.requested==='notices'">지정한 출처에서 AI가 검색 조건을 골랐어요.</p>
        <p v-else-if="trace.retrieval.requested">AI가 선택한 방식 · {{ lookupOperations[trace.retrieval.requested] }}</p>
        <p v-else>AI가 질문에서 검색 조건을 골랐어요.</p>
        <p>실제 조회 방식 · {{ lookupOperations[trace.retrieval.operation] }}</p>
        <p v-if="trace.retrieval.area">검색 지역 · {{ trace.retrieval.area }}</p>
        <p v-if="trace.retrieval.phase">접수 시기 · {{ trace.retrieval.phase==='open' ? '접수 중만' : trace.retrieval.phase==='upcoming' ? '접수 예정만' : '접수 예정 포함' }}</p>
        <p v-if="trace.retrieval.terms?.length">{{ trace.retrieval.keywordMode==='any' ? '하나 이상 일치' : '필수 검색어' }} · {{ trace.retrieval.terms.join(' / ') }}</p>
        <p v-else-if="trace.retrieval.keywordMode">검색어 조건 · {{ trace.retrieval.keywordMode==='all' ? '모두 일치' : '하나 이상 일치' }}</p>
        <p v-if="trace.retrieval.conceptLabels?.length">검색에 쓴 분류 · {{ trace.retrieval.conceptLabels.join(' / ') }}</p>
      </section>
      <section v-if="grouped">
        <h3>두 출처를 함께 보여주는 이유</h3>
        <p>지역과 소관기관이 같고 사업명과 지원 내용이 비슷해 한 사업으로 묶었어요. 신청 전 두 곳의 최신 안내를 확인해 주세요.</p>
        <p class="trace-meta">복지로 {{ policyId }} · 정부24 {{ governmentId }}</p>
      </section>
      <ul v-if="trace.points.length" class="score">
        <li v-for="entry in trace.points" :key="entry.reason">
          {{ lookupPointLabel(trace, entry.reason) }} <b>+{{ entry.points }}</b>
        </li>
      </ul>

      <section v-if="trace.matches.length">
        <h3>일치한 원문과 분류</h3>
        <div v-for="hit in trace.matches" :key="hit.field+'-'+hit.word+'-'+(hit.role||'')" class="trace-step">
          <strong>{{ hit.word }}</strong>
          <p v-if="hit.role">{{ hit.role==='direct'?'직접 지원':'부가 지원' }} · {{ hit.scope }} <code>{{ hit.field }}</code></p>
          <p v-else><code v-if="hit.field!=='rdfs:label' && !trace.source">w:sourceRecord → </code><code>{{ hit.field }}</code></p>
          <p v-if="hit.quote" class="excerpt">“{{ hit.quote }}”</p>
        </div>
      </section>

      <section v-if="area">
        <h3>사업 지역</h3>
        <p v-if="trace.source==='lh'">주택 소재지 기준 · {{ area }}</p>
        <p v-else-if="trace.source==='youth'">공고의 대상 지역 기준 · {{ province }} {{ area }}</p>
        <p v-else-if="trace.source==='gov24'">정부24 소관기관 기준 · {{ province }} {{ area }}</p>
        <p v-else><code>w:coverage</code> → {{ area }}<template v-if="province"> → <code>w:within</code> → {{ province }}</template></p>
      </section>

      <section v-if="trace.grandparentAudience">
        <h3>검색에 사용한 조손가구 후보 관계</h3>
        <p><code>w:discoveryAudience → w:GrandparentHousehold</code></p>
        <p>제나 룰 <code>listedCandidate</code>가 목록에 등재된 사업에 만든 관계예요.</p>
      </section>
      <section v-if="trace.evidence.length">
        <h3>그래프에서 확인한 제나 룰 근거</h3>
        <div v-for="key in trace.evidence" :key="key" class="trace-step">
          <strong>{{ lookupEvidence[key].label }}</strong>
          <p v-if="key==='sourceMention'"><code>w:sourceRecord → {{ trace.evidenceFields.join(' / ') }}</code></p>
          <p v-else><code>{{ lookupEvidence[key].path.join(' → ') }}</code></p>
          <p><code>{{ lookupEvidence[key].rule }}</code> → <code>{{ lookupEvidence[key].result }}</code></p>
        </div>
      </section>
      <p class="trace-meta">검색 후보에 들어온 근거예요. 실제 신청 자격과 접수 여부는 사업 안내에서 확인해 주세요.</p>
    </div>
  </details>
</template>

<style scoped>
.lookup-trace summary { color:#155fa9; font-size:.88rem; font-weight:650; cursor:pointer; }
.trace-body, .trace-body section { display:grid; gap:8px; min-width:0; }
.trace-body { margin-top:10px; font-size:.88rem; line-height:1.55; }
.trace-step { padding:8px 10px; border-radius:8px; background:#f5f8fb; overflow-wrap:anywhere; }
.trace-step p,.trace-body p { margin:0; }
.trace-body code { color:#195784; font-size:.9em; }
.trace-body h3,.trace-body strong { font-size:.88rem; font-weight:750; }
.score { display:grid; gap:3px; margin:0; padding-left:1.1em; list-style:disc; }
.score b { color:#195784; }
.trace-meta,.excerpt { color:#516675; }
</style>
