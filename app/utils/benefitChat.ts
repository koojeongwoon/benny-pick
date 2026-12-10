export type Field = 'foster'|'age'|'school'|'composition'|'recipient'|'size'|'amount';
export type Profile = Partial<Record<Field, string | number>> & {grandparent?: boolean};
export type Atom = {term:string; quote:string; value?:string};
export type Screen = {kind:'cheonan'|'nationalBasic'; facts:Record<string,Atom>; year?:number; limits?:Record<string,number>};
export type Prompt = {field:Field; text:string; options:string[]};
export type Check = {rank:number; title:string; reasons:string[]; next?:Prompt};
export type BenefitGuidance = {why:string; preparation:string[]; nextStep:string};

export function benefitGuidance(screen:Screen|undefined, profile:Profile, area:string, title:string):BenefitGuidance {
  if (screen?.kind==='cheonan' && profile.grandparent) {
    const recipient:Record<string,string> = {
      all:'조부모와 손자녀가 모두 기초생활수급자인 경우',
      child:'손자녀만 기초생활수급자인 경우',
      near:'차상위계층인 경우'
    };
    const match = recipient[String(profile.recipient)];
    const preparation:string[] = [];
    if (typeof profile.age!=='number') preparation.push('손자녀의 만 나이를 확인해 주세요.');
    if (profile.composition!=='yes' && profile.foster!=='no')
      preparation.push('조부모와 손자녀만 같은 세대인지, 가정위탁 등록이 되어 있는지 확인해 주세요.');
    else if (profile.composition!=='yes')
      preparation.push('조부모와 손자녀만 같은 세대인지 확인해 주세요.');
    else if (profile.foster!=='no')
      preparation.push('가정위탁 등록이 되어 있는지 확인해 주세요.');
    if (!match) preparation.push('조부모와 손자녀 중 누가 기초생활수급자인지, 차상위계층에 해당하는지 확인해 주세요.');
    return {
      why:match?'천안에 사는 조손가구를 위한 수당이고, 말씀하신 ‘'+match+'’가 대상에 포함돼요.':'천안에 사는 조부모가 손자녀를 돌보는 경우 살펴볼 수 있는 수당이에요.',
      preparation,
      nextStep:'거주지 행정복지센터에 조손가정 수당 대상인지, 지금 접수하는지, 어떤 서류가 필요한지 문의해 보세요.'
    };
  }
  if (screen?.kind==='nationalBasic' && profile.grandparent) {
    const limit = screen.limits?.[String(profile.size)];
    const preparation:string[] = [];
    if (typeof profile.age!=='number') preparation.push('손자녀의 만 나이와 재학 여부를 확인해 주세요.');
    if (typeof profile.amount!=='number' || limit===undefined) {
      const threshold = limit===undefined
        ? '소득기준은 월급 대신 소득과 재산을 함께 반영하는 ‘소득인정액’으로 확인해요.'
        : screen.year+'년 '+profile.size+'인 가구는 월 소득인정액 '+limit.toLocaleString('ko-KR')+'원 이하가 기준이에요.';
      preparation.push(threshold+' 모르시면 행정복지센터에서 산정을 요청해 보세요.');
    }
    return {
      why:'전국 대상 아동양육비예요. 사업 안내에 조부모가 손자녀를 키우는 가구도 포함돼요.',
      preparation,
      nextStep:'행정복지센터에 조손가족 인정 요건과 부모 부양 여부를 어떻게 확인하는지, 신청할 때 필요한 서류가 무엇인지 문의해 보세요.'
    };
  }
  return {
    why:profile.grandparent && title.includes('조손')
      ? area+'의 조손가정 지원 사업이에요. 세부 대상은 사업 안내에서 확인할 수 있어요.'
      : '말씀하신 내용으로 찾은 '+area+' 사업이에요. 세부 대상은 사업 안내에서 확인할 수 있어요.',
    preparation:[],
    nextStep:'복지로에서 지원 대상과 신청 방법을 확인하고, 접수 여부와 제출 서류는 안내된 담당 기관에 문의해 보세요.'
  };
}
const unknown = /모르|몰라|잘 몰|건너|확인 필요/;
const yes = /^(?:네|예|응|맞아|맞아요|그래요|그렇습니다)[.!\s]*$/;
const no = /^(?:아니요|아니오|아뇨|아니야|아니에요|아니|아닙니다)[.!\s]*$/;
const negative = /아니|아뇨|아닌|아닙|없|않|미등록|안\s*(?:받|돼|해|했)/;
const prompts:Record<Field,Prompt> = {
  foster:{field:'foster',text:'이 손자녀에 대해 가정위탁세대로 등록돼 있나요?',options:['네','아니요','잘 모르겠어요']},
  composition:{field:'composition',text:'이 손자녀와 조부모만 한 세대를 이루고 있나요?',options:['네','아니요','잘 모르겠어요']},
  age:{field:'age',text:'지원받을 손자녀 한 명의 만 나이가 몇 살인가요?',options:['잘 모르겠어요']},
  school:{field:'school',text:'그 손자녀는 현재 어느 학교에 재학 중인가요?',options:['고등학교 재학 중','중학교 이하 재학 중','재학 중 아님','잘 모르겠어요']},
  recipient:{field:'recipient',text:'천안시 선정 기준 중 현재 해당하는 게 있나요?',options:['조부모와 손자녀 모두 기초생활수급자','손자녀만 기초생활수급자','차상위계층','해당 없음','잘 모르겠어요']},
  size:{field:'size',text:'조부모 쪽 소득 산정에 포함되는 가구원은 몇 명인가요?',options:['2명','3명','4명','잘 모르겠어요']},
  amount:{field:'amount',text:'행정기관에서 산정한 조부모 가구의 월 소득인정액을 알고 계신가요? 월급만 알면 ‘잘 모르겠어요’라고 해도 돼요.',options:['잘 모르겠어요']}
};
export function interpret(text:string, expected?:Field, householdContext=false):Profile {
  const p:Profile={};
  if (/조손|손녀|손자|손주/.test(text)) p.grandparent=!/조손(?:가구|가정|가족)?(?:는|가|이)?\s*(?:아니|아닌)/.test(text);
  const clauses=text.split(/[,.!?\n]|(?:지만|인데|이고|이고요|고요)\s+/);
  for (const clause of clauses) {
    if (/가정\s*위탁/.test(clause)) {
      if (unknown.test(clause)) p.foster='unknown';
      else if (negative.test(clause)) p.foster='no';
      else if (/등록|위탁\s*(?:세대|가정)(?:예요|에요|입니다|이야)|위탁\s*중/.test(clause)) p.foster='yes';
    }
  }
  const agePattern=/(?:만\s*)?(\d{1,2})\s*(?:세|살)/g;
  const ages=[...text.matchAll(agePattern)];
  if (ages.length===1 && (expected==='age' || p.grandparent || (householdContext && /아이|자녀|아동/.test(text))) &&
      !/(?:제가|저는|조부모는|할머니는|할아버지는)\s*(?:만\s*)?\d+\s*(?:세|살)/.test(text)) p.age=Number(ages[0]![1]);
  if (/재학 중 아님|재학.{0,5}(?:않|아니)|졸업했|학교.{0,4}안 다/.test(text)) p.school='none';
  else if (/고등학생|고등학교.{0,6}(?:재학|다니)|고[123](?:\s|이|인|아|손|$)/.test(text)) p.school='high';
  else if (/중학생|초등학생|중학교 이하 재학|(?:초등|중)학교.{0,6}(?:재학|다니)/.test(text)) p.school='lower';
  if (/조부모와 손자녀 모두 기초생활수급자|(?:모두|둘 다).{0,6}수급자/.test(text)) p.recipient='all';
  else if (/손(?:자녀|녀|자|주)만.{0,8}수급자/.test(text)) p.recipient='child';
  else if (/차상위\s*계층/.test(text) && !negative.test(text)) p.recipient='near';
  if (expected==='recipient' && /해당 없|해당없|셋 다 아니/.test(text)) p.recipient='none';
  const size = text.match(/(\d{1,2})\s*인\s*가구/) || (expected==='size' && text.match(/^\s*(\d{1,2})\s*(?:명|인|명이에요|명입니다)?[.!\s]*$/));
  if (size && Number(size[1])>0) p.size=Number(size[1]);
  if (expected==='size' && p.size===undefined) {
    const counts:Record<string,number>={둘:2,'두 명':2,셋:3,'세 명':3,넷:4,'네 명':4,다섯:5,여섯:6};
    const word=text.match(/(?:^|\s)(둘|두 명|셋|세 명|넷|네 명|다섯|여섯)(?:이에요|이요|입니다|이야| 명|이서|$)/);
    if(word) p.size=counts[word[1]!];
  }
  if (/소득\s*인정액/.test(text) || expected==='amount') {
    const money=text.replaceAll(',','').match(/(\d+(?:\.\d+)?)\s*(만\s*원|원)/);
    if (money && !/월급|연봉|급여액|세전|세후|(?<!조)부모(?:님| 쪽)/.test(text)) p.amount=Number(money[1])*(money[2]!.startsWith('만')?10000:1);
  }
  if (expected==='amount' && p.amount===undefined && /월급|연봉|세전|세후/.test(text)) p.amount='unknown';
  if (expected) {
    if (unknown.test(text) && p[expected]===undefined) p[expected]='unknown';
    if (expected==='age' && /^\d{1,2}$/.test(text.trim())) p.age=Number(text);
    if (expected==='foster' || expected==='composition') {
      const first=text.split(/[,.!]|\s+(?:저희|저는|지금|일반)/)[0]!.trim();
      if (p[expected]===undefined && yes.test(first)) p[expected]='yes';
      if (p[expected]===undefined && no.test(first)) p[expected]='no';
    }
  }
  return p;
}

export function assess(s:Screen,p:Profile):Check {
  const local=s.kind==='cheonan', reasons:string[]=[], failed:string[]=[], missing:Field[]=[];
  function test(field:Field,match:boolean,description:string) {
    if (p[field]===undefined || p[field]==='unknown') missing.push(field);
    else (match?reasons:failed).push(description);
  }
  if (local) {
    test('foster',p.foster==='no',p.foster==='yes'?'가정위탁세대는 천안 수당에서 제외돼요.':'가정위탁세대 제외 조건에 해당하지 않아요.');
    test('composition',p.composition==='yes',p.composition==='yes'?'조부모와 손자녀로 구성된 세대예요.':'천안 수당은 조부모와 손자녀로 구성된 세대를 대상으로 해요.');
  }
  const cap=Number(s.facts.age!.value);
  if (typeof p.age!=='number') missing.push('age');
  else if (p.age<cap) reasons.push('만 '+p.age+'세로 기본 연령 조건에 맞아요.');
  else if (!local && p.age>=Number(s.facts.schoolCap!.value)) failed.push('기본 아동양육비의 재학 예외 연령도 넘었어요.');
  else {
    const covered=p.school==='high'||(!local&&p.school==='lower');
    test('school',covered,covered?'재학 중인 손자녀의 연령 예외가 적용될 수 있어요.':'입력한 재학 상태는 이 급여의 연령 예외에 해당하지 않아요.');
  }
  if (local) {
    test('recipient',['all','child','near'].includes(String(p.recipient)),
      p.recipient==='none'?'수급·차상위 세 가지 선정 기준에 해당하지 않는다고 답했어요.':'신고한 수급·차상위 구분이 선정 기준에 포함돼요.');
  } else {
    if (typeof p.size!=='number') missing.push('size');
    const limit=s.limits?.[String(p.size)];
    if (limit!==undefined) {
      const threshold=s.year+'년 '+p.size+'인 월 소득인정액 기준 '+limit.toLocaleString('ko-KR')+'원';
      reasons.push(threshold);
      test('amount',typeof p.amount==='number'&&p.amount<=limit,typeof p.amount==='number'&&p.amount>limit?'입력한 조부모 가구 소득인정액이 기준을 넘어요.':'입력한 조부모 가구 소득인정액이 기준 이내예요.');
    } else if (typeof p.size==='number') reasons.push('이 가구원 수의 기준액은 기관 확인이 필요해요.');
    reasons.push('전국 기본 아동양육비는 부모 부양 여부·부모 소득 등 조손가족 요건도 별도 심사해요.');
  }
  if(failed.length) return {rank:4,title:local?'천안 수당 제외':'기본 아동양육비 조건 불일치',reasons:failed};
  const next=missing.find(f=>p[f]===undefined);
  if(missing.length || (!local && s.limits?.[String(p.size)]===undefined))
    return {rank:1,title:'추가 확인 필요',reasons,next:next?prompts[next]:undefined};
  return {rank:0,title:local?'대조한 조건 일치':'기본 아동양육비 대조 조건 일치',reasons};
}
