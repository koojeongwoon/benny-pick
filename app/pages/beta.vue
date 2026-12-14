<script setup lang="ts">
import { assess, benefitGuidance, interpret, type BenefitGuidance, type Check, type Profile, type Screen, type Prompt } from '~/utils/benefitChat';
import { isYouthHousing, youthHousingGuide } from '~/utils/policyText';
import type { LookupTrace } from '~/utils/lookupTrace';
type Policy={source:string;id:string;title:string;status:string;area?:string;province?:string;checked:string;priority:string;trace?:LookupTrace};
type Detail={target:string;criteria:string;facts:{scope:string;quote:string;effect:string}[];screening?:Screen|null};
type Place={label?:string;city?:string;province?:string;choices?:string[];unresolved?:string};
type Search={items:Policy[];location?:Place|null;intent?:string;childAge?:number|null;reply?:{lead:string;evidenceId:string}|null};
type Result={p:Policy;check?:Check;guidance:BenefitGuidance;periods:string[];youthHousing:boolean};
type Line={who:'user'|'bot';text:string}|{who:'results';rows:Result[];excluded:{p:Policy;check?:Check}[]};
useHead({title:'베니픽 | 우리 집 복지 찾기',htmlAttrs:{lang:'ko'}});
const draft=ref(''), messages=ref<Line[]>([]), loading=ref(false), items=ref<Policy[]>([]), location=ref<Place|null>(null);
const profile=ref<Profile>({}), topic=ref(''), asked=ref<Prompt>(), choices=ref<string[]>([]);
const lookupIntent=ref('');
const childAge=ref<number|null>(null);
const youthHousing=computed(()=>lookupIntent.value==='youth_housing'||isYouthHousing(topic.value));
const details=reactive<Record<string,Detail>>({}), errors=reactive<Record<string,string>>({});
const youthGuides=computed(()=>Object.fromEntries(Object.entries(details).map(([id, detail])=>[id,youthHousingGuide(detail.target)])));
const edit=ref<HTMLInputElement>(), conversation=ref<HTMLElement>(), searched=ref(false);
const key=(p:Policy)=>p.source+'/'+p.id+'/'+p.checked;
const examples=['용인에서 중학생 손녀를 키워요','천안에서 손자를 키우고 있어요','청년 주거 지원이 궁금해요'];
const official=(p:Policy)=>'https://www.bokjiro.go.kr/ssis-tbu/twataa/wlfareInfo/moveTWAT52011M.do?wlfareInfoId='+encodeURIComponent(p.id)+'&wlfareInfoReldBztpCd='+(p.source==='central'?'01':'02');
const areaName=(p:Policy)=>p.source==='central'?'전국':[p.province,p.area].filter(Boolean).join(' ')||'지자체';
const rank=computed(()=>items.value.map(p=>{
  const s=details[key(p)]?.screening;
  const check=profile.value.grandparent&&s?assess(s,profile.value):undefined;
  return {p,check};
}).sort((a,b)=>(a.check?.rank??2)-(b.check?.rank??2)||Number(b.p.status==='open')-Number(a.p.status==='open')));
const recommended=computed(()=>rank.value.filter(({p,check})=>
  check?.rank!==4 && (!profile.value.grandparent || check || p.title.includes('조손'))));
const excluded=computed(()=>rank.value.filter(x=>x.check?.rank===4));
const bot=(text:string)=>messages.value.push({who:'bot',text});
function failure(e:unknown){
  return (e as {statusCode?:number})?.statusCode===429?'잠시 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.':'지금 사업 정보를 가져올 수 없어요. 잠시 후 다시 시도해 주세요.';
}
async function detail(p:Policy){
  const id=key(p); if(details[id]) return;
  delete errors[id];
  try{details[id]=await $fetch<Detail>('/api/beta/detail',{method:'POST',body:{source:p.source,id:p.id},retry:0});}
  catch(e){errors[id]=failure(e);}
}
function showResults(){
  if (!items.value.length) return;
  const rows = recommended.value.map(({p,check})=>{
    const d=details[key(p)];
    return {p,check,youthHousing:youthHousing.value,guidance:benefitGuidance(d?.screening??undefined,profile.value,areaName(p),p.title),
      periods:[...new Set(d?.facts.filter(f=>f.effect==='period').map(f=>f.quote))]};
  });
  if (!rows.length && !excluded.value.length) {
    bot('조부모가 손자녀를 키우는 가구를 지원한다고 확인할 수 있는 사업을 찾지 못했어요. 필요한 지원을 알려주시면 그에 맞춰 찾아볼게요.');
    return;
  }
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
  if(lookupIntent.value==='crisis'){
    bot('지금 어떤 도움이 가장 급하신가요? 아래에서 고르거나 상황을 더 알려주세요.');
    choices.value=['생계비 지원','채무조정','구직 지원','주거 지원','폐업 지원'];
    return;
  }
  if(lookupIntent.value==='childcare'&&childAge.value===null&&items.value.length){
    bot('아이의 만 나이를 알려주시면 해당 나이대 사업을 먼저 보여드릴게요.');return;
  }
  const next=rank.value.find(row=>row.check?.rank!==4 && row.check?.next)?.check?.next;
  if(next){asked.value=next;choices.value=next.options;bot(next.text);}
}
async function search(question:string,area='',previous=''){
  const fetchArea=(hint:string)=>$fetch<Search>('/api/beta/search',{method:'POST',body:{
    question:question.slice(0,100), area:hint, previousArea:previous.slice(0,25),
    previousChildcare:lookupIntent.value==='childcare', previousChildAge:childAge.value,
  },retry:0});
  let result=await fetchArea(area);
  if(!result.location && previous && !area && result.intent===undefined) result=await fetchArea(previous);
  lookupIntent.value=result.intent||'';
  childAge.value=result.childAge??null;
  if(lookupIntent.value==='childcare')profile.value={};
  if(result.intent==='grandparent'&&profile.value.grandparent===undefined)profile.value.grandparent=true;
  location.value=result.location??(area?location.value:null);items.value=result.items;searched.value=true;
  for(const k of Object.keys(details))delete details[k];
  const reported=result.items.filter(p=>profile.value.grandparent&&(p.id==='WLF00001068'&&p.source==='central'||p.id==='WLF00002009'&&p.source==='regional'));
  const firstHousing=youthHousing.value?result.items.slice(0,2):[];
  await Promise.all([...new Set([...reported,...firstHousing])].map(detail));
  const place=location.value?.label;
  if(!items.value.length){
    if(lookupIntent.value!=='crisis'&&!location.value?.unresolved&&!location.value?.choices?.length)
      bot((place?place+' 및 전국 사업 중 ':'최근 확인한 사업 중 ')+'이번 질문에 맞는 사업을 찾지 못했어요. 관심 있는 지원이나 사업명을 조금 더 알려주세요.');
  }
  else {
    if(result.reply && recommended.value.some(({p})=>p.id===result.reply?.evidenceId))bot(result.reply.lead);
    else if (lookupIntent.value==='childcare') {
      const age=childAge.value;
      bot(age!==null && age>=3 && age<=5
        ? '유아학비와 보육료부터 확인해 보세요. 아이의 만 나이와 유치원·어린이집 이용 여부에 따라 받을 수 있는 지원이 달라요.'
        : '육아·보육 지원을 찾아봤어요. 아이 나이와 유치원·어린이집 이용 여부를 같이 보면 범위를 좁힐 수 있어요.');
    }
    if(lookupIntent.value!=='crisis'&&!place&&!location.value?.choices?.length&&!location.value?.unresolved)bot('전국 사업부터 볼게요. 사는 곳을 알려주시면 지역 지원도 찾아볼 수 있어요.');
  }
}
function reset(){
  profile.value={};messages.value=[];items.value=[];topic.value='';asked.value=undefined;choices.value=[];location.value=null;searched.value=false;draft.value='';
  lookupIntent.value='';
  childAge.value=null;
  for(const k of Object.keys(details)) delete details[k];
  for(const k of Object.keys(errors)) delete errors[k];
  edit.value?.focus();
}
async function send(input=draft.value){
  const text=input.trim();if(!text||loading.value)return;
  const active=asked.value;const previousPlace=location.value;
  const parsed=interpret(text,active?.field,profile.value.grandparent);
  const addressChange=/에서|에 살|거주|이사|(?:시|구|군)예요|(?:시|구|군)이에요/.test(text);
  const newTopic=/청년|출산|임신|장애|월세|노인|한부모/.test(text)&&!(/조손|손녀|손자|손주/.test(text));
  const hasReply=Object.keys(parsed).some(k=>k!=='grandparent');
  draft.value='';messages.value.push({who:'user',text});loading.value=true;
  const answerIndex=messages.value.length;
  asked.value=undefined;choices.value=[];
  try{
    if((previousPlace?.choices?.length||previousPlace?.unresolved)&&!newTopic&&!parsed.grandparent){
      await search(topic.value,text.slice(0,25));
    }else if(searched.value && profile.value.grandparent && hasReply && !addressChange && !newTopic){
      Object.assign(profile.value,parsed);
      if(active?.field==='amount' && parsed.amount==='unknown')bot('소득인정액은 우선 미확인으로 둘게요.');
    }else{
      if(newTopic)profile.value={};
      Object.assign(profile.value,parsed);
      // Preserve household context when a later message supplies just a place.
      if(profile.value.grandparent && searched.value && !newTopic && !parsed.grandparent)
        await search((text+' 조손가구').slice(0,100),'',previousPlace?.label);
      else{
        topic.value=profile.value.grandparent?'조손가구':text;
        await search(text,'',previousPlace?.label||previousPlace?.unresolved||'');
      }
    }
    showResults();
    follow();
  }catch(e){bot(failure(e));}
  finally{
    loading.value=false;
    await nextTick();
    conversation.value?.querySelector('[data-line="'+answerIndex+'"]')?.scrollIntoView({block:'start'});
  }
}
</script>
<template>
  <div class="shell">
    <header><div class="bar"><NuxtLink to="/" class="brand"><img src="/benny_pick_profile.png" alt=""/>베니픽</NuxtLink>
      <button v-if="messages.length" :disabled="loading" @click="reset">새 대화</button><span v-else>복지정책 챗봇 · 베타</span></div></header>
    <main>
      <section v-if="!messages.length" class="intro"><h1>어떤 지원을<br/><em>찾고 계세요?</em></h1>
        <p>사는 곳이나 가족 상황을 편하게 말씀해 주세요.</p>
        <div class="examples"><button v-for="ex in examples" :key="ex" @click="send(ex)">{{ ex }}</button></div>
      </section>
      <section ref="conversation" aria-label="대화" class="conversation">
        <template v-for="(line,i) in messages" :key="i">
          <div v-if="line.who==='results'" class="results" :data-line="i">
            <ChatBenefitCarousel v-if="line.rows.length" :count="line.rows.length">
              <article v-for="{p,check,guidance,periods,youthHousing} in line.rows" :key="key(p)" class="policy">
                <div class="meta"><span>{{ areaName(p) }}</span><span>{{ p.status==='open'?'접수 중':'현재 접수 여부 확인 필요' }}</span></div>
                <h2>{{ p.title }}</h2>
                <div v-if="youthHousing && youthGuides[key(p)]" class="guidance">
                  <div class="relevant">
                    <h3>{{ youthGuides[key(p)]!.title }}</h3>
                    <p>{{ youthGuides[key(p)]!.overview }}</p>
                  </div>
                  <div><h3>신청 전에 할 일</h3><p>{{ youthGuides[key(p)]!.check }}</p></div>
                </div>
                <div v-else class="guidance">
                  <div><h3>왜 나왔나요?</h3><p>{{ guidance.why }}</p></div>
                  <div><h3>신청 전에 할 일</h3>
                    <ul><li v-for="item in guidance.preparation" :key="item">{{ item }}</li><li>{{ guidance.nextStep }}</li></ul>
                  </div>
                </div>
                <p v-for="period in periods" :key="period" class="intake-period">{{ period }}</p>
                <a :href="official(p)" target="_blank" rel="noopener noreferrer">복지로에서 사업 확인 ↗</a>
                <details @toggle="($event.target as HTMLDetailsElement).open && detail(p)">
                  <summary>지원 조건 자세히 보기</summary>
                  <ul v-if="check?.reasons.length"><li v-for="reason in check.reasons" :key="reason">{{ reason }}</li></ul>
                  <p v-if="errors[key(p)]">{{ errors[key(p)] }} <button @click="detail(p)">다시 조회</button></p>
                  <div v-else-if="details[key(p)]" class="policy-detail">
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
                <ChatLookupTrace v-if="p.trace" :trace="p.trace" :policy-id="p.id" :priority="p.priority" :area="p.area" :province="p.province" />
              </article>
            </ChatBenefitCarousel>
            <details v-if="line.excluded.length" class="more" :open="!line.rows.length">
              <summary>말씀하신 조건과 맞지 않는 지원 {{ line.excluded.length }}개</summary>
              <ul><li v-for="{p,check} in line.excluded" :key="key(p)">
                <a :href="official(p)" target="_blank" rel="noopener noreferrer">{{ p.title }} ↗</a>
                <p v-for="reason in check?.reasons" :key="reason">{{ reason }}</p>
              </li></ul>
            </details>
          </div>
          <p v-else :data-line="i" :class="line.who">{{ line.text }}</p>
        </template>
        <p v-if="loading" class="bot" role="status">확인하고 있어요…</p>
        <div v-if="choices.length && !loading" class="examples"><button v-for="choice in choices" :key="choice" @click="send(choice)">{{ choice }}</button></div>
      </section>
      <form @submit.prevent="send()"><label class="sr-only" for="chat">메시지</label>
        <input id="chat" ref="edit" v-model="draft" maxlength="100" placeholder="베니픽에 메시지 보내기" autocomplete="off"/>
        <button :disabled="loading||!draft.trim()">보내기</button></form>
      <footer>자료 제공 · 한국사회보장정보원<br/>질문 분류와 답변 작성에 AI가 쓰일 수 있어요. 주민등록번호나 연락처는 입력하지 마세요.</footer>
    </main>
  </div>
</template>
<style scoped>
.shell{min-height:100dvh;background:#f5f8fb;color:#163049;font-family:Pretendard,system-ui,sans-serif}
header{background:white;border-bottom:1px solid #dce5ec}.bar,main{width:min(100% - 36px,720px);margin:auto}.bar{height:64px;display:flex;align-items:center;justify-content:space-between}.bar span,.stamp,footer{color:#516675;font-size:.86rem}
.brand{display:flex;align-items:center;gap:9px;font-size:1.3rem;font-weight:800}.brand img{width:34px;height:34px;object-fit:cover;border-radius:50%}
main{padding:30px 0}.intro{padding:22px 0}.intro h1{font-size:clamp(2.2rem,5vw,3.25rem);font-weight:800;line-height:1.12;letter-spacing:-.05em}.intro em{color:#155fa9;font-style:normal}.intro p{margin:14px 0}
.examples{display:flex;gap:8px;flex-wrap:wrap}.examples button,.bar button{font-size:.9rem;padding:7px 12px;border:1px solid #bfd3e0;border-radius:20px;background:#fff;color:#195784}
.conversation{display:grid;gap:12px}
.conversation > p{padding:10px 15px;width:fit-content;max-width:90%;border-radius:14px;overflow-wrap:anywhere;scroll-margin-top:16px}
.user{background:#dceeff;justify-self:end}.bot{background:white;border:1px solid #d6e1e9}
form{position:sticky;bottom:12px;z-index:1;display:flex;align-items:center;gap:8px;margin:14px 0;padding:7px;background:white;border:1px solid #a7bbc9;border-radius:13px}
input{flex:1;min-width:0;border:0;border-radius:8px}form button{background:#155fa9;color:white;padding:8px 15px;border-radius:9px}button:disabled{opacity:.5}
.results{display:grid;gap:10px;min-width:0;scroll-margin-top:16px}
.policy,.more{background:white;border:1px solid #d5e0e7;border-radius:14px;padding:clamp(14px,3vw,20px);overflow-wrap:anywhere}
.policy h2{margin:6px 0 14px;font-size:1.2rem;font-weight:750;line-height:1.35;letter-spacing:-.025em}
.meta{display:flex;gap:6px 12px;flex-wrap:wrap;justify-content:space-between;color:#516675;font-size:.85rem}
.meta span:first-child{color:#195784;font-weight:650}
.guidance{display:grid;gap:12px}.policy h3{margin-bottom:3px;font-size:.91rem;font-weight:750}
.policy p,.policy li,.more p{font-size:.94rem;line-height:1.55}
.relevant{border-radius:10px;background:#eef5fc;padding:10px 12px}
.relevant h3{color:#155384}
.policy-detail{margin-top:12px}
.priorities{display:grid;gap:10px}
.priorities>div{display:grid;grid-template-columns:auto 1fr;align-items:start;gap:8px;padding:9px 10px;background:#f5f8fb;border-radius:8px}
.priorities dt{color:#195784;font-weight:750;font-size:.86rem;line-height:1.6}
.priorities dd{font-size:.94rem;line-height:1.55}
.policy ul,.more ul{list-style:disc;padding-left:1.15em}.policy li+li,.more li+li{margin-top:5px}
.intake-period,.policy details,.more ul{margin-top:10px}
.policy details{border-top:1px solid #e5edf2;padding-top:10px}
.policy details p{white-space:pre-line}
summary,a{color:#155fa9;font-weight:650;cursor:pointer}
.policy > a{display:inline-block;margin-top:13px;font-size:.94rem}
footer{border-top:1px solid #dce5ec;margin-top:28px;padding-top:12px}
</style>
