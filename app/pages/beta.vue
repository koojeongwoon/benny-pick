<script setup lang="ts">
type Policy = { id: string; source: string; title: string; checked: string; status: string; area?: string; province?: string };
type Fact = { scope: string; effect: string; quote: string; review: string };
type Detail = { target: string; criteria: string; facts: Fact[] };
type Reply = { question: string; area: string; items?: Policy[]; error?: string };
useHead({ title: '베니픽 | 우리 집 복지 찾기', htmlAttrs: {lang: 'ko'} });
const question = ref('');
const area = ref('');
const replies = ref<Reply[]>([]);
const busy = ref(false);
const detailByKey = reactive<Record<string, Detail>>({});
const errors = reactive<Record<string, string>>({});
const loading = reactive<Record<string, boolean>>({});
const opened = reactive<Record<string, boolean>>({});
const listEnd = ref<HTMLElement>();
const examples = [
  { text: '천안에서 손자를 키우고 있어요', area: '천안' },
  { text: '한부모가족 아동양육비', area: '' },
  { text: '청년 주거 지원', area: '' }
];
const key = (p: Policy) => p.source + '/' + p.id;
const official = (p: Policy) => 'https://www.bokjiro.go.kr/ssis-tbu/twataa/wlfareInfo/moveTWAT52011M.do?wlfareInfoId=' + encodeURIComponent(p.id) + '&wlfareInfoReldBztpCd=' + (p.source === 'central' ? '01' : '02');
const date = (value: string) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day:'numeric' }).format(new Date(value));
const jurisdiction = (p: Policy) => p.source === 'central' ? '전국 · 중앙부처' : [p.province, p.area].filter(Boolean).join(' ') || '지방자치단체';
const effectName: Record<string,string> = { include: '지원 대상', exclude: '제외', exception: '예외', priority: '우선순위', period: '접수' };
function failure(e: unknown) {
  const code = (e as {statusCode?: number})?.statusCode;
  if (code === 429) return '조회가 몰렸어요. 잠시 후 다시 시도해 주세요.';
  if (code === 404) return '최근 확인된 사업 목록에서 찾을 수 없어요. 복지로에서 최신 안내를 확인해 주세요.';
  return '사업 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
}
async function ask(text = question.value, location = area.value) {
  if (busy.value || !text.trim()) return;
  // Recognize an explicit place in the question; the separate region field takes precedence.
  const inferred = text.match(/(?:^|\s)([가-힣]{2,8})(?:에서|에 거주|에 살)/)?.[1];
  const where = location.trim() || inferred || '';
  const turn = reactive<Reply>({question: text.trim(), area: where});
  replies.value.push(turn);
  busy.value = true;
  question.value = '';
  await nextTick();
  listEnd.value?.scrollIntoView({block: 'nearest'});
  try {
    const response = await $fetch<{items: Policy[]}>('/api/beta/search', {method:'POST', body:{question: turn.question, area: where}, retry: 0});
    turn.items = response.items;
  } catch(e) { turn.error = failure(e); }
  finally { busy.value = false; }
}
async function see(p: Policy, turn: number) {
  const id = key(p), panel = turn + ':' + id;
  if (opened[panel] && !errors[id]) { opened[panel] = false; return; }
  opened[panel] = true;
  if (detailByKey[id] || loading[id]) return;
  loading[id] = true;
  delete errors[id];
  try { detailByKey[id] = await $fetch<Detail>('/api/beta/detail',{method:'POST', body:{id:p.id,source:p.source},retry:0}); }
  catch (e) { errors[id] = failure(e); }
  finally { loading[id] = false; }
}
</script>

<template>
  <div class="shell">
    <header><div class="bar"><NuxtLink to="/" class="brand"><img src="/benny_pick_profile.png" alt="" />베니픽</NuxtLink><span>복지정책 챗봇 · 베타</span></div></header>
    <main>
      <section class="intro">
        <h1>우리 집에 맞는<br/><em>복지사업 찾기</em></h1>
        <p>누구를 위한 지원이 필요한가요? 최근 7일 안에 원문을 확인한 중앙부처·지자체 사업에서 찾아드려요.</p>
      </section>
      <form @submit.prevent="ask()">
        <label for="region">거주 지역 <small>선택</small></label>
        <input id="region" v-model="area" maxlength="25" placeholder="예: 천안, 용인" autocomplete="off"/>
        <label for="question">상황 또는 사업명</label>
        <div class="inputrow"><input id="question" v-model="question" maxlength="100" placeholder="예: 손녀를 키우고 있어요" autocomplete="off" required/><button :disabled="busy || !question.trim()">찾기</button></div>
      </form>
      <div class="examples"><button v-for="ex in examples" :key="ex.text" :disabled="busy" @click="ask(ex.text, area || ex.area)">{{ ex.text }}</button></div>
      <div aria-live="polite" aria-relevant="additions text">
        <article v-for="(turn, i) in replies" :key="i" class="turn">
          <div class="asked">{{ turn.question }}<small v-if="turn.area">검색 지역 · {{ turn.area }}</small></div>
          <p v-if="turn.error">{{ turn.error }} <button class="textlink" @click="ask(turn.question, turn.area)">다시 조회</button></p>
          <p v-else-if="!turn.items">복지사업을 조회하고 있어요…</p>
          <p v-else-if="!turn.items.length">이번 조회 범위에서는 관련 사업을 찾지 못했어요. 사업명 일부나 다른 지역명으로 다시 찾아보세요.</p>
          <template v-else>
            <h2>함께 확인할 사업 {{ turn.items.length }}개</h2>
            <p class="hint">사업별 지원 대상과 예외를 확인해 보세요. 접수 여부가 확인되지 않은 사업도 포함돼요.</p>
            <section v-for="p in turn.items" :key="key(p)" class="policy">
              <div class="meta">{{ jurisdiction(p) }}</div>
              <h3>{{ p.title }}</h3>
              <div class="stamp">{{ p.status === 'open' ? '접수 중으로 확인' : '접수 여부 확인 필요' }} · 원문 확인 {{ date(p.checked) }}</div>
              <button type="button" class="textlink" :aria-expanded="!!opened[i + ':' + key(p)]" @click="see(p, i)">{{ errors[key(p)] ? '다시 조회' : opened[i + ':' + key(p)] ? '조건 접기' : '지원 조건 보기' }}</button>
              <div v-if="opened[i + ':' + key(p)]" class="details">
                <p v-if="errors[key(p)]">{{ errors[key(p)] }}</p>
                <p v-else-if="loading[key(p)]">사업 조건을 불러오고 있어요…</p>
                <template v-else-if="detailByKey[key(p)]">
                  <template v-for="fact in detailByKey[key(p)]!.facts" :key="fact.scope + fact.effect + fact.quote">
                    <h4>{{ effectName[fact.effect] || '조건' }} · {{ fact.scope }}</h4><blockquote>{{ fact.quote }}</blockquote>
                  </template>
                  <p v-if="detailByKey[key(p)]!.facts.some(f => f.review === 'review_required')" class="hint">해석이 필요한 조건이 있어요. 담당 기관에서 적용 여부를 확인해 주세요.</p>
                  <p v-if="!detailByKey[key(p)]!.facts.length" class="hint">현재 원문과 대조된 구조화 조건이 없어 공공데이터의 사업 원문을 표시해요.</p>
                  <template v-if="detailByKey[key(p)]!.target"><h4>지원 대상 원문</h4><p>{{ detailByKey[key(p)]!.target }}</p></template>
                  <template v-if="detailByKey[key(p)]!.criteria"><h4>선정 기준 원문</h4><p>{{ detailByKey[key(p)]!.criteria }}</p></template>
                </template>
                <a :href="official(p)" target="_blank" rel="noopener noreferrer">복지로에서 사업 확인 ↗</a>
              </div>
            </section>
          </template>
        </article>
      </div>
      <div ref="listEnd"></div>
      <footer>자료 제공 · 한국사회보장정보원 (중앙부처·지자체 복지서비스)</footer>
    </main>
  </div>
</template>

<style scoped>
.shell{min-height:100dvh;background:#f5f8fb;color:#163049;font-family:Pretendard,system-ui,sans-serif}
header{border-bottom:1px solid #dce5ec;background:white}.bar,main{width:min(100% - 36px,720px);margin:auto}
.bar{height:64px;display:flex;align-items:center;justify-content:space-between}.bar span,.hint,.stamp,footer{color:#52697b;font-size:.88rem}
.brand{display:flex;gap:9px;align-items:center;font-weight:800;font-size:1.28rem}.brand img{width:32px;height:32px;border-radius:50%;object-fit:cover}
main{padding:42px 0 32px}.intro h1{font-weight:800;font-size:clamp(2rem,6vw,3.25rem);letter-spacing:-.055em;line-height:1.15}.intro em{font-style:normal;color:#155fa9}
.intro p{margin:14px 0 22px;max-width:34rem;color:#40596a;word-break:keep-all}
form,.policy{background:white;border:1px solid #d5e0e7;border-radius:16px;padding:19px}
form label{display:block;font-weight:700;font-size:.9rem;margin:10px 0 6px}form label:first-child{margin-top:0}small{font-weight:400;color:#5c7182}
input{min-width:0;width:100%;border:1px solid #aabcc9;border-radius:9px;background:white;padding:10px 12px;color:#17334c}#region{max-width:15rem}
.inputrow,.examples{display:flex;gap:8px}.inputrow button{padding:0 20px;white-space:nowrap;background:#135fa8;color:white;border-radius:9px;font-weight:700}
button:disabled{opacity:.55}.examples{margin-top:12px;flex-wrap:wrap}.examples button{border:1px solid #c8d9e5;background:#fff;color:#205783;border-radius:30px;padding:6px 12px;font-size:.85rem}
.turn{margin-top:28px}.asked{margin:0 0 18px auto;max-width:85%;width:fit-content;background:#dceeff;color:#15426b;padding:10px 16px;border-radius:15px 15px 3px 15px}.asked small{display:block}.turn h2{font-weight:700;font-size:1.25rem}.policy{margin-top:10px}.meta{color:#246494;font-size:.8rem;font-weight:650}.policy h3{font-size:1.15rem;font-weight:750;margin:3px 0}.textlink,.details a{font-weight:650;color:#0d5ca6;text-decoration:underline;text-underline-offset:3px}.textlink{margin-top:8px}.details{border-top:1px solid #e2e9ed;margin-top:12px;padding-top:12px}.details p,.details blockquote{white-space:pre-line;overflow-wrap:anywhere;line-height:1.65}.details h4{margin-top:12px;font-weight:700}.details a{display:inline-block;margin-top:14px}footer{margin-top:35px;border-top:1px solid #dde6ec;padding-top:18px}
</style>
