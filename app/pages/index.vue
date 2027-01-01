<script setup lang="ts">
import { assess, benefitGuidance, interpret, type CardEvidence, type BenefitGuidance, type Check, type Profile, type Screen, type Prompt } from '~/utils/benefitChat';
import { youthHousingGuide } from '~/utils/policyText';
import type { LookupTrace } from '~/utils/lookupTrace';
import { currentIntake } from '../../worker/welfare-query/intake.mjs';
import { applicationFields, sameIntake, agencyName, areaName, bokjiroUrl, governmentUrl, intakeLabel, intakeText, type Intake, type PolicySource, type GovernmentNotice } from '~/utils/policySources';
type Policy=CardEvidence & PolicySource & Intake & {title:string;checked:string;priority:string;trace?:LookupTrace};
type Detail=Intake & {checked:string;target:string;criteria:string;benefit?:string;method?:string;agency?:string;gov24?:GovernmentNotice;facts:{scope:string;quote:string;effect:string}[];screening?:Screen|null};
type Place={label?:string;city?:string;province?:string;choices?:string[];unresolved?:string};
type Search={keywords?:string[];answerMode?:'source'|'model';context?:string;followUp?:string;items:Policy[];location?:Place|null;intent?:string;childAge?:number|null;reply?:{lead:string;evidenceId:string}|null};
type Result={p:Policy;check?:Check;guidance:BenefitGuidance;youthHousing:boolean};
type Line={who:'user'|'bot';text:string;policy?:Policy}|{who:'results';rows:Result[];excluded:{p:Policy;check?:Check}[]};
useHead({title:'베니픽 | 우리 집 복지 찾기',htmlAttrs:{lang:'ko'}});
const draft=ref(''), messages=ref<Line[]>([]), loading=ref(false), items=ref<Policy[]>([]), location=ref<Place|null>(null);
const profile=ref<Profile>({}), topic=ref(''), asked=ref<Prompt>(), choices=ref<string[]>([]);
const lookupIntent=ref(''), previousKeywords=ref<string[]>([]);
const childAge=ref<number|null>(null);
const youthHousing=computed(()=>lookupIntent.value==='youth_housing');
const details=reactive<Record<string,Detail>>({}), errors=reactive<Record<string,string>>({});
const pending=new Map<string,Promise<void>>();
let conversationId=0;
const youthGuides=computed(()=>Object.fromEntries(Object.entries(details).map(([id, detail])=>[id,youthHousingGuide(detail.target)])));
const edit=ref<HTMLInputElement>(), conversation=ref<HTMLElement>();
const shell=ref<HTMLElement>(), feed=ref<HTMLElement>();

// Mobile keyboards can resize or pan only the visual viewport, leaving 100dvh unchanged.
onMounted(() => {
  const viewport = window.visualViewport;
  if (!viewport) return;
  function fitViewport() {
    if (!shell.value || !viewport) return;
    const style = shell.value.style;
    const zoomed = viewport.scale !== 1;
    style.height = zoomed ? '' : viewport.height + 'px';
    style.top = zoomed ? '' : viewport.offsetTop + 'px';
  }
  fitViewport();
  viewport.addEventListener('resize', fitViewport);
  viewport.addEventListener('scroll', fitViewport);
  onBeforeUnmount(() => {
    viewport.removeEventListener('resize', fitViewport);
    viewport.removeEventListener('scroll', fitViewport);
  });
});
const key=(p:Policy)=>[p.source,p.id,p.checked,p.validUntil,p.gov24?.id,p.gov24?.checked,p.gov24?.validUntil].join('/');
let expiryTimer:number|undefined;

// Retire cards already on screen, including answers bound to those cards.
// An earlier deadline for just one linked notice does not invalidate the other.
function refreshIntake(rejected?:string){
  window.clearTimeout(expiryTimer);
  const now=Date.now()/1000;
  let next=Infinity;
  function keep(p:Policy){
    const id=key(p);
    if(rejected===id || !currentIntake(p,now)) return false;
    if(p.gov24 && !currentIntake(p.gov24,now)){
      if(p.source==='gov24') return false;
      delete p.gov24;
    }
    next=Math.min(next,p.validUntil,p.gov24?.validUntil??Infinity);
    return true;
  }
  items.value=items.value.filter(keep);
  messages.value=messages.value.filter(line=>{
    if(line.who!=='results') return !line.policy || keep(line.policy);
    line.rows=line.rows.filter(row=>keep(row.p));
    line.excluded=line.excluded.filter(row=>keep(row.p));
    return true;
  });
  if(Number.isFinite(next))
    expiryTimer=window.setTimeout(()=>refreshIntake(),Math.min(2147483647,Math.ceil((next-now)*1000)));
}
function resume(){refreshIntake();}
onMounted(()=>{
  window.addEventListener('pageshow',resume);
  document.addEventListener('visibilitychange',resume);
});
onBeforeUnmount(()=>{
  window.clearTimeout(expiryTimer);
  window.removeEventListener('pageshow',resume);
  document.removeEventListener('visibilitychange',resume);
});
const examples=['하남시 출산장려금 지원','청년주택드림 청약통장','노인 무릎인공관절 수술 지원'];
const rank=computed(()=>items.value.map(p=>{
  const s=details[key(p)]?.screening;
  const check=profile.value.grandparent&&s?assess(s,profile.value):undefined;
  return {p,check};
}).sort((a,b)=>(a.check?.rank??2)-(b.check?.rank??2)));
const recommended=computed(()=>rank.value.filter(({check})=>
  check?.rank!==4));
const excluded=computed(()=>rank.value.filter(x=>x.check?.rank===4));
const bot=(text:string,policy?:Policy)=>messages.value.push({who:'bot',text,policy});
function failure(e:unknown){
  return (e as {statusCode?:number})?.statusCode===429?'잠시 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.':'지금 사업 정보를 가져올 수 없어요. 잠시 후 다시 시도해 주세요.';
}
function detail(p:Policy){
  const id=key(p);
  if(!currentIntake(p)){refreshIntake();return;}
  if(details[id]) return;
  if(pending.has(id)) return pending.get(id);
  delete errors[id];
  const current=conversationId;
  const request=$fetch<Detail>('/api/beta/detail',{method:'POST',body:{source:p.source,id:p.id},retry:0})
    .then(data=>{
      if(current!==conversationId) return;
      if(!currentIntake(data) || !sameIntake(p,data)){
        refreshIntake(id);
        return;
      }
      details[id]=data;
    })
    .catch(e=>{
      if(current!==conversationId) return;
      if(e?.statusCode===404 || e?.response?.status===404) refreshIntake(id);
      else errors[id]=failure(e);
    })
    .finally(()=>{if(current===conversationId) pending.delete(id);});
  pending.set(id,request);
  return request;
}
function showResults(){
  if (!items.value.length) return;
  const rows = recommended.value.map(({p,check})=>({
    p,check,youthHousing:youthHousing.value,guidance:benefitGuidance(p)
  }));
  messages.value.push({who:'results',rows,excluded:[...excluded.value]});
}
function follow(){
  asked.value=undefined;choices.value=[];
  if(location.value?.choices?.length){
    choices.value=location.value.choices;
    bot('같은 이름을 쓰는 지역이 있어요. 어느 지역인가요?');return;
  }
  if(location.value?.unresolved){
    bot('‘'+location.value.unresolved+'’이 어느 시·군·구에 있는지 알려주시면 지역 지원도 함께 볼게요.');return;
  }
  const next=rank.value.find(row=>row.check?.rank!==4 && row.check?.next)?.check?.next;
  if(next){asked.value=next;choices.value=next.options;bot(next.text);}
}
async function search(question:string,area='',previous=''){
  const result=await $fetch<Search>('/api/beta/search',{method:'POST',body:{
    question:question.slice(0,100), previousQuestion:topic.value.slice(0,100),previousKeywords:previousKeywords.value, area, previousArea:previous.slice(0,25),
    previousChildcare:lookupIntent.value==='childcare', previousChildAge:childAge.value,
  },retry:0});
  topic.value=result.context||question;
  previousKeywords.value=result.keywords??[];
  lookupIntent.value=result.intent||'';
  childAge.value=result.childAge??null;
  // Only evaluate the separately verified household conditions after model routing.
  profile.value=result.intent==='grandparent'
    ? {...(result.context?profile.value:{}), ...interpret(question,asked.value?.field,true),grandparent:true}
    : {};
  location.value=result.location??(area?location.value:null);
  items.value=result.items;
  refreshIntake();
  // Earlier cards stay expanded. The two source IDs and timestamps are part of the cache key.
  const reported=items.value.filter(p=>profile.value.grandparent&&(p.id==='WLF00001068'&&p.source==='central'||p.id==='WLF00002009'&&p.source==='regional'));
  const firstHousing=youthHousing.value?items.value.slice(0,2):[];
  await Promise.all([...new Set([...reported,...firstHousing])].map(detail));
  const evidence=recommended.value.find(({p})=>p.id===result.reply?.evidenceId);
  if(result.reply && evidence)bot(result.reply.lead,evidence.p);
  if(result.answerMode==='source' && items.value.length)bot('사업 안내 원문을 보여드려요.');
  if(!items.value.length && !result.followUp && !location.value?.unresolved && !location.value?.choices?.length)
    bot('현재 신청할 수 있는 것으로 확인된 사업을 찾지 못했어요. 지역이나 사업명을 좀 더 구체적으로 알려주세요.');
  return result.followUp;
}
function reset(){
  conversationId++;
  window.clearTimeout(expiryTimer);
  pending.clear();
  profile.value={};messages.value=[];items.value=[];topic.value='';asked.value=undefined;choices.value=[];location.value=null;draft.value='';
  lookupIntent.value='';previousKeywords.value=[];
  childAge.value=null;
  for(const k of Object.keys(details)) delete details[k];
  for(const k of Object.keys(errors)) delete errors[k];
  feed.value?.scrollTo(0,0);
  edit.value?.focus({preventScroll:true});
}
async function send(input=draft.value){
  const text=input.trim();if(!text||loading.value)return;
  const previousPlace=location.value;
  draft.value='';messages.value.push({who:'user',text});loading.value=true;
  const answerIndex=messages.value.length;
  choices.value=[];
  await nextTick();
  if(feed.value) feed.value.scrollTop=feed.value.scrollHeight;
  try{
    const pickingPlace=previousPlace?.choices?.includes(text);
    const question=pickingPlace?topic.value:text;
    const prompt=await search(question,pickingPlace?text:'',previousPlace?.label||'');
    asked.value=undefined;
    showResults();
    if(prompt)bot(prompt);
    else follow();
  }catch(e){bot(failure(e));}
  finally{
    loading.value=false;
    await nextTick();
    conversation.value?.querySelector('[data-line="'+answerIndex+'"]')?.scrollIntoView({block:'start'});
  }
}
</script>
<template>
  <div ref="shell" class="shell">
    <header><div class="bar"><div class="brand"><img src="/benny_pick_profile.png" alt=""/>베니픽</div>
      <button v-if="messages.length" :disabled="loading" @click="reset">새 대화</button><span v-else>복지정책 챗봇</span></div></header>
    <main ref="feed">
      <section v-if="!messages.length" class="intro"><h1>어떤 지원을<br/><em>찾고 계세요?</em></h1>
        <p>사는 곳이나 가족 상황을 알려주시면<br/>복지로와 정부24에서 함께 찾아볼게요.</p>
        <div class="examples"><button v-for="ex in examples" :key="ex" @click="send(ex)">{{ ex }}</button></div>
      </section>
      <section ref="conversation" aria-label="대화" class="conversation">
        <template v-for="(line,i) in messages" :key="i">
          <div v-if="line.who==='results'" class="results" :data-line="i">
            <p v-if="!line.rows.length && !line.excluded.length" class="withdrawn" role="status">신청 정보가 바뀌었거나 확인 기한이 지났어요. 다시 검색해 주세요.</p>
            <ChatBenefitCarousel v-if="line.rows.length" :count="line.rows.length">
              <article v-for="{p,check,guidance,youthHousing} in line.rows" :key="key(p)" class="policy">
                <div class="meta"><span>{{ areaName(p) }}{{ p.regionalExample?' · 지역 사례':'' }}</span><span class="intake-label" :class="p.intakeBasis">{{ intakeLabel[p.intakeBasis] }}</span></div>
                <h2>{{ p.title }}</h2>
                <div class="provider">
                  <span>{{ p.source==='gov24' ? '정부24' : p.gov24 ? '복지로 · 정부24' : '복지로' }}</span>
                  <small v-if="agencyName(p)">{{ agencyName(p) }}</small>
                </div>
                <p v-if="p.gov24 && p.source!=='gov24' && p.gov24.title!==p.title" class="alias">정부24 사업명 · {{ p.gov24.title }}</p>
                <section v-if="p.intakeBasis!=='standing'" class="intake-period">
                  <h3>{{ p.intakeBasis==='event'?'신청 기한을 확인하세요':'신청 기간' }}</h3>
                  <p>{{ intakeText(p) }}</p>
                </section>
                <div v-if="guidance.length" class="guidance">
                  <section v-for="part in guidance" :key="part.title">
                    <h3>{{ part.title }}</h3>
                    <p>{{ part.title==='신청 방법 원문' ? applicationFields(part.text) : part.text }}</p>
                    <details v-if="part.quote && part.quote!==part.text" class="evidence">
                      <summary>근거 원문</summary>
                      <blockquote>{{ part.quote }}</blockquote>
                    </details>
                  </section>
                </div>
                <div v-if="bokjiroUrl(p) || governmentUrl(p)" class="sources">
                  <a v-if="bokjiroUrl(p)" :href="bokjiroUrl(p)" target="_blank" rel="noopener noreferrer">복지로에서 사업 확인 ↗</a>
                  <a v-if="governmentUrl(p)" :href="governmentUrl(p)" target="_blank" rel="noopener noreferrer">정부24에서 사업 확인 ↗</a>
                </div>
                <details v-if="p.source!=='gov24' && p.gov24" @toggle="($event.target as HTMLDetailsElement).open && detail(p)">
                  <summary>두 출처 지원 내용 비교</summary>
                  <p v-if="errors[key(p)]">{{ errors[key(p)] }} <button @click="detail(p)">다시 조회</button></p>
                  <ChatPolicyComparison v-else-if="details[key(p)]" :detail="details[key(p)]!" :government="p.gov24" />
                  <p v-else role="status">두 출처의 안내를 불러오고 있어요…</p>
                </details>
                <details @toggle="($event.target as HTMLDetailsElement).open && detail(p)">
                  <summary>{{ p.gov24 && p.source!=='gov24' ? '복지로 지원 조건 자세히 보기' : '지원 조건 자세히 보기' }}</summary>
                  <ul v-if="check?.reasons.length"><li v-for="reason in check.reasons" :key="reason">{{ reason }}</li></ul>
                  <p v-if="errors[key(p)]">{{ errors[key(p)] }} <button @click="detail(p)">다시 조회</button></p>
                  <div v-else-if="details[key(p)]" class="policy-detail">
                    <section v-if="p.source==='gov24' && details[key(p)]!.benefit">
                      <h3>지원 내용 원문</h3><p>{{ details[key(p)]!.benefit }}</p>
                    </section>
                    <section v-if="details[key(p)]!.period && details[key(p)]!.period!==details[key(p)]!.method">
                      <h3>신청 기한 원문</h3><p>{{ applicationFields(details[key(p)]!.period) }}</p>
                    </section>
                    <section v-if="details[key(p)]!.method && details[key(p)]!.method!=='직접입력'">
                      <h3>신청 방법</h3><p>{{ applicationFields(details[key(p)]!.method) }}</p>
                    </section>
                    <template v-if="youthHousing && youthGuides[key(p)]">
                      <dl v-if="youthGuides[key(p)]!.priorities.length" class="priorities">
                        <div v-for="(row,n) in youthGuides[key(p)]!.priorities" :key="n">
                          <dt>{{ row.label }}</dt><dd>{{ row.text }}</dd>
                        </div>
                      </dl>
                      <details class="original">
                        <summary>다른 지원 유형과 전체 원문</summary>
                        <ChatPolicySourceText :target="details[key(p)]!.target" :criteria="details[key(p)]!.criteria" />
                      </details>
                    </template>
                    <ChatPolicySourceText v-else :target="details[key(p)]!.target" :criteria="details[key(p)]!.criteria" />
                  </div>
                  <p v-else>지원 대상을 불러오고 있어요…</p>
                </details>
                <ChatLookupTrace v-if="p.trace" :trace="p.trace" :policy-id="p.id" :priority="p.priority" :area="p.area" :province="p.province"
                  :government-id="p.gov24?.id" :grouped="p.source!=='gov24' && !!p.gov24" />
              </article>
            </ChatBenefitCarousel>
            <details v-if="line.excluded.length" class="more" :open="!line.rows.length">
              <summary>말씀하신 조건과 맞지 않는 지원 {{ line.excluded.length }}개</summary>
              <ul><li v-for="{p,check} in line.excluded" :key="key(p)">
                <a :href="bokjiroUrl(p) || governmentUrl(p)" target="_blank" rel="noopener noreferrer">{{ p.title }} ↗</a>
                <p v-for="reason in check?.reasons" :key="reason">{{ reason }}</p>
              </li></ul>
            </details>
          </div>
          <p v-else :data-line="i" :class="line.who">{{ line.text }}</p>
        </template>
        <p v-if="loading" class="bot" role="status">확인하고 있어요…</p>
        <div v-if="choices.length && !loading" class="examples"><button v-for="choice in choices" :key="choice" @click="send(choice)">{{ choice }}</button></div>
      </section>
      <footer>자료 제공 · 한국사회보장정보원 복지로 · 행정안전부 정부24<br/>검색과 답변 생성을 위해 질문과 직전 대화의 일부를 OpenAI에 전송해요. 주민등록번호나 연락처는 입력하지 마세요.</footer>
    </main>
    <form @submit.prevent="send()">
      <label class="sr-only" for="chat">메시지</label>
      <input id="chat" ref="edit" v-model="draft" maxlength="100" placeholder="베니픽에 메시지 보내기" autocomplete="off" enterkeyhint="send"/>
      <button :disabled="loading||!draft.trim()">보내기</button>
    </form>
  </div>
</template>
<style scoped>
.shell{
  position:fixed;inset:0 0 auto;height:100vh;height:100dvh;
  display:grid;grid-template-rows:auto minmax(0,1fr) auto;grid-template-columns:minmax(0,1fr);
  background:#f5f8fb;color:#163049;font-family:Pretendard,system-ui,sans-serif
}
header{background:white;border-bottom:1px solid #dce5ec}.bar,form{width:min(100% - 36px,720px);margin-inline:auto}.bar{height:64px;display:flex;align-items:center;justify-content:space-between}.bar span,.stamp,footer{color:#516675;font-size:.86rem}
.brand{display:flex;align-items:center;gap:9px;font-size:1.3rem;font-weight:800}.brand img{width:34px;height:34px;object-fit:cover;border-radius:50%}
main{
  overflow-y:auto;overscroll-behavior-y:contain;
  padding:30px max(18px, (100% - 720px) / 2) 12px;
  display:flex;flex-direction:column;gap:14px
}
main > *{flex:none}
.intro{padding:22px 0}.intro h1{font-size:clamp(2.2rem,5vw,3.25rem);font-weight:800;line-height:1.12;letter-spacing:-.05em}.intro em{color:#155fa9;font-style:normal}.intro p{margin:14px 0}
.examples{display:flex;gap:8px;flex-wrap:wrap}.examples button,.bar button{font-size:.9rem;padding:7px 12px;border:1px solid #bfd3e0;border-radius:20px;background:#fff;color:#195784}
.conversation{display:grid;gap:12px}
.conversation > p{padding:10px 15px;width:fit-content;max-width:90%;border-radius:14px;overflow-wrap:anywhere;scroll-margin-top:16px}
.user{background:#dceeff;justify-self:end}.bot{background:white;border:1px solid #d6e1e9}
form{display:flex;align-items:center;gap:8px;margin-block:4px max(12px,env(safe-area-inset-bottom,0px));padding:7px;background:white;border:1px solid #a7bbc9;border-radius:13px}
input{flex:1;min-width:0;font-size:16px;border:0;border-radius:8px}form button{background:#155fa9;color:white;padding:8px 15px;border-radius:9px}button:disabled{opacity:.5}
.results{display:grid;gap:10px;min-width:0;scroll-margin-top:16px}
.policy,.more{background:white;border:1px solid #d5e0e7;border-radius:14px;padding:clamp(14px,3vw,20px);overflow-wrap:anywhere}
.policy h2{margin:6px 0 8px;font-size:1.2rem;font-weight:750;line-height:1.35;letter-spacing:-.025em}
.provider,.sources{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px}
.provider{margin-bottom:14px;color:#516675;line-height:1.45}
.provider span{padding:3px 8px;background:#eef5fc;border-radius:6px;color:#15558e;font-size:.8rem;font-weight:700}
.provider small,.policy .alias{font-size:.84rem}
.policy .alias{margin:-6px 0 12px;color:#516675}
.meta{display:flex;gap:6px 12px;flex-wrap:wrap;justify-content:space-between;color:#516675;font-size:.85rem}
.meta span:first-child{color:#195784;font-weight:650}
.guidance{display:grid;gap:12px}.policy h3{margin-bottom:3px;font-size:.91rem;font-weight:750}
.policy p,.policy li,.more p{font-size:.94rem;line-height:1.55}
.policy .evidence{border:0;padding:0;margin-top:5px;font-size:.85rem}
.evidence blockquote{margin-top:6px;padding:8px 12px;border-left:3px solid #abc7dd;background:#f4f8fc;color:#38556e;line-height:1.6}
.policy-detail{display:grid;gap:12px;margin-top:12px}
.priorities{display:grid;gap:10px}
.priorities>div{display:grid;grid-template-columns:auto 1fr;align-items:start;gap:8px;padding:9px 10px;background:#f5f8fb;border-radius:8px}
.priorities dt{color:#195784;font-weight:750;font-size:.86rem;line-height:1.6}
.priorities dd{font-size:.94rem;line-height:1.55}
.policy ul,.more ul{list-style:disc;padding-left:1.15em}.policy li+li,.more li+li{margin-top:5px}
.intake-label{font-weight:700;color:#11654e}
.intake-label.event{color:#86531a}
.intake-period{margin:0 0 14px;background:#f0f6fa;border-radius:9px;padding:10px 12px;color:#194563}
.withdrawn{font-size:.93rem;line-height:1.5;color:#415865}
.policy details,.more ul{margin-top:10px}
.policy details{border-top:1px solid #e5edf2;padding-top:10px}
.policy details p,.guidance p{white-space:pre-line}
summary,a{color:#155fa9;font-weight:650;cursor:pointer}
.sources{margin-top:12px;column-gap:16px;font-size:.92rem}
.sources a{padding:5px 0}
footer{border-top:1px solid #dce5ec;margin-top:auto;padding-top:12px;word-break:keep-all}
</style>
