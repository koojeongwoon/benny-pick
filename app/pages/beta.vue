<script setup lang="ts">
import { assess, interpret, type Profile, type Screen, type Prompt } from '~/utils/benefitChat';
type Policy={source:string;id:string;title:string;status:string;area?:string;province?:string;checked:string};
type Detail={target:string;criteria:string;facts:{scope:string;quote:string;effect:string}[];screening?:Screen|null};
type Place={label?:string;city?:string;province?:string;choices?:string[]};
type Search={items:Policy[];location?:Place|null};
type Line={who:'user'|'bot';text:string};
useHead({title:'베니픽 | 우리 집 복지 찾기',htmlAttrs:{lang:'ko'}});
const draft=ref(''), messages=ref<Line[]>([]), loading=ref(false), items=ref<Policy[]>([]), location=ref<Place|null>(null);
const profile=ref<Profile>({}), topic=ref(''), asked=ref<Prompt>(), choices=ref<string[]>([]);
const details=reactive<Record<string,Detail>>({}), errors=reactive<Record<string,string>>({});
const edit=ref<HTMLInputElement>(), end=ref<HTMLElement>(), searched=ref(false);
const key=(p:Policy)=>p.source+'/'+p.id;
const examples=['용인에서 중학생 손녀를 키워요','천안에서 손자를 키우고 있어요','청년 주거 지원이 궁금해요'];
const official=(p:Policy)=>'https://www.bokjiro.go.kr/ssis-tbu/twataa/wlfareInfo/moveTWAT52011M.do?wlfareInfoId='+encodeURIComponent(p.id)+'&wlfareInfoReldBztpCd='+(p.source==='central'?'01':'02');
const stamp=(p:Policy)=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric'}).format(new Date(p.checked));
const areaName=(p:Policy)=>p.source==='central'?'전국':[p.province,p.area].filter(Boolean).join(' ')||'지자체';
const rank=computed(()=>items.value.map(p=>{
  const s=details[key(p)]?.screening;
  const check=profile.value.grandparent&&s?assess(s,profile.value):undefined;
  return {p,check};
}).sort((a,b)=>(a.check?.rank??2)-(b.check?.rank??2)||Number(b.p.status==='open')-Number(a.p.status==='open')));
const recommended=computed(()=>rank.value.filter(x=>x.check?.rank!==4));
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
function follow(){
  asked.value=undefined;choices.value=[];
  if(location.value?.choices?.length){
    choices.value=location.value.choices;
    bot('같은 이름을 쓰는 지역이 있어요. 어느 지역인가요?');return;
  }
  const next=rank.value.find(row=>row.check?.rank!==4 && row.check?.next)?.check?.next;
  if(next){asked.value=next;choices.value=next.options;bot(next.text);}
}
async function search(question:string,area='',previous=''){
  const fetchArea=(hint:string)=>$fetch<Search>('/api/beta/search',{method:'POST',body:{question:question.slice(0,100),area:hint},retry:0});
  let result=await fetchArea(area);
  if(!result.location && previous && !area) result=await fetchArea(previous);
  location.value=result.location||null;items.value=result.items;searched.value=true;
  for(const k of Object.keys(details))delete details[k];
  const pilot=result.items.filter(p=>profile.value.grandparent&&(p.id==='WLF00001068'&&p.source==='central'||p.id==='WLF00002009'&&p.source==='regional'));
  await Promise.all(pilot.map(detail));
  const place=location.value?.label;
  if(!items.value.length){bot((place?place+' 및 전국 사업 중 ':'최근 확인한 사업 중 ')+'이번 질문에 맞는 사업을 찾지 못했어요. 관심 있는 지원이나 사업명을 조금 더 알려주세요.');}
  else bot((place?place+'에 적용되는 사업과 전국 사업을':'전국 사업을 먼저')+' 찾아봤어요.'+(place?'': ' 사는 곳을 말씀하시면 지역 사업도 함께 볼 수 있어요.'));
}
function reset(){
  profile.value={};messages.value=[];items.value=[];topic.value='';asked.value=undefined;choices.value=[];location.value=null;searched.value=false;draft.value='';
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
  asked.value=undefined;choices.value=[];
  try{
    if(previousPlace?.choices?.length&&!newTopic&&!parsed.grandparent){
      await search(topic.value,text.slice(0,25));
    }else if(searched.value && profile.value.grandparent && hasReply && !addressChange && !newTopic){
      Object.assign(profile.value,parsed);
      const miss=excluded.value.find(x=>x.check?.reasons.length);
      if(miss)bot(miss.p.title+' · '+miss.check!.reasons[0]);
      else if(active?.field==='amount' && parsed.amount==='unknown')bot('소득인정액을 확인할 때까지 소득 조건은 미확인으로 둘게요.');
      else bot('말씀하신 내용을 반영해 사업별 조건을 다시 확인했어요.');
    }else{
      if(newTopic)profile.value={};
      Object.assign(profile.value,parsed);
      // Preserve household context when a later message supplies just a place.
      if(profile.value.grandparent && searched.value && !newTopic && !parsed.grandparent)
        await search((text+' 조손가구').slice(0,100),'',previousPlace?.label);
      else{
        topic.value=profile.value.grandparent?'조손가구':text;
        await search(text);
      }
    }
    follow();
  }catch(e){bot(failure(e));}
  finally{loading.value=false;await nextTick();end.value?.scrollIntoView({block:'nearest'});edit.value?.focus({preventScroll:true});}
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
      <section aria-label="대화" aria-live="polite" class="conversation">
        <p v-for="(line,i) in messages" :key="i" :class="line.who">{{ line.text }}</p>
        <p v-if="loading" class="bot">확인하고 있어요…</p>
        <div v-if="choices.length && !loading" class="examples"><button v-for="choice in choices" :key="choice" @click="send(choice)">{{ choice }}</button></div>
      </section>
      <div ref="end"></div>
      <form @submit.prevent="send()"><label class="sr-only" for="chat">메시지</label>
        <input id="chat" ref="edit" v-model="draft" maxlength="100" placeholder="베니픽에 메시지 보내기" autocomplete="off"/>
        <button :disabled="loading||!draft.trim()">보내기</button></form>
      <section v-if="items.length" class="results" aria-label="사업별 대조 결과"><h2>지금 확인할 사업</h2>
        <p v-if="!recommended.length">현재 대조한 조건에 맞는 후보가 없어요.</p>
        <article v-for="{p,check} in recommended" :key="key(p)" class="policy">
          <span class="meta">{{ areaName(p) }} · {{ check?.title || '원문 확인 후보' }}</span>
          <h3>{{ p.title }}</h3>
          <p v-for="reason in check?.reasons" :key="reason" class="reason">{{ reason }}</p>
          <div class="stamp">{{ p.status==='open'?'접수 중으로 확인':'접수 여부 확인 필요' }} · 원문 확인 {{ stamp(p) }}</div>
          <details @toggle="($event.target as HTMLDetailsElement).open && detail(p)"><summary>지원 조건 보기</summary>
            <p v-if="errors[key(p)]">{{ errors[key(p)] }} <button @click="detail(p)">다시 조회</button></p>
            <template v-else-if="details[key(p)]"><template v-for="f in details[key(p)]!.facts" :key="f.scope+f.quote"><h4>{{ f.scope }}</h4><p>{{ f.quote }}</p></template>
              <h4>지원 대상 원문</h4><p>{{ details[key(p)]!.target }}</p>
              <template v-if="details[key(p)]!.criteria && details[key(p)]!.criteria!==details[key(p)]!.target"><h4>선정 기준 원문</h4><p>{{ details[key(p)]!.criteria }}</p></template>
            </template><p v-else>조건을 불러오고 있어요…</p>
            <a :href="official(p)" target="_blank" rel="noopener noreferrer">복지로에서 사업 확인 ↗</a></details>
        </article>
        <details v-if="excluded.length" class="excluded"><summary>대조 조건이 맞지 않는 급여 {{ excluded.length }}개</summary>
          <article v-for="{p,check} in excluded" :key="key(p)"><h3>{{ p.title }} · {{ check?.title }}</h3><p v-for="r in check?.reasons" :key="r">{{ r }}</p><a :href="official(p)" target="_blank" rel="noopener noreferrer">다른 급여와 원문 확인 ↗</a></article>
        </details>
      </section>
      <footer>자료 제공 · 한국사회보장정보원</footer>
    </main>
  </div>
</template>
<style scoped>
.shell{min-height:100dvh;background:#f5f8fb;color:#163049;font-family:Pretendard,system-ui,sans-serif}
header{background:white;border-bottom:1px solid #dce5ec}.bar,main{width:min(100% - 36px,720px);margin:auto}.bar{height:64px;display:flex;align-items:center;justify-content:space-between}.bar span,.stamp,footer{color:#516675;font-size:.86rem}
.brand{display:flex;align-items:center;gap:9px;font-size:1.3rem;font-weight:800}.brand img{width:34px;height:34px;object-fit:cover;border-radius:50%}
main{padding:30px 0}.intro{padding:22px 0}.intro h1{font-size:clamp(2.2rem,5vw,3.25rem);font-weight:800;line-height:1.12;letter-spacing:-.05em}.intro em{color:#155fa9;font-style:normal}.intro p{margin:14px 0}
.examples{display:flex;gap:8px;flex-wrap:wrap}.examples button,.bar button{font-size:.9rem;padding:7px 12px;border:1px solid #bfd3e0;border-radius:20px;background:#fff;color:#195784}
.conversation{display:grid;gap:10px}.conversation p{padding:10px 15px;width:fit-content;max-width:90%;border-radius:14px;overflow-wrap:anywhere}.user{background:#dceeff;justify-self:end}.bot{background:white;border:1px solid #d6e1e9}
form{display:flex;align-items:center;gap:8px;margin:14px 0;padding:7px;background:white;border:1px solid #a7bbc9;border-radius:13px}input{flex:1;min-width:0;border:0;border-radius:8px}form button{background:#155fa9;color:white;padding:8px 15px;border-radius:9px}button:disabled{opacity:.5}
.results{margin-top:24px}.results h2,.policy h3,.excluded h3{font-size:1.15rem;font-weight:750}.policy,.excluded{background:white;border:1px solid #d5e0e7;padding:16px;border-radius:14px;margin:10px 0}.meta{color:#1e608e;font-size:.84rem}.stamp,.reason{margin-top:5px}.policy details{margin-top:9px}summary,a{color:#155fa9;font-weight:650;cursor:pointer}.policy h4{margin-top:10px;font-weight:650}.policy details p,.excluded p{white-space:pre-line;overflow-wrap:anywhere}.policy a,.excluded a{display:inline-block;margin-top:10px}.excluded article{margin:14px 0}footer{border-top:1px solid #dce5ec;margin-top:30px;padding-top:16px}
</style>
