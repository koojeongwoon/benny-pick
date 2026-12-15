import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {assess,interpret,benefitGuidance,type Screen} from '../app/utils/benefitChat.ts';
import {isYouthHousing,policySections,youthHousingGuide} from '../app/utils/policyText.ts';
const age={term:'만18세 미만',quote:'만18세 미만',value:'18'};
const local:Screen={kind:'cheonan',facts:{age}};
const national:Screen={kind:'nationalBasic',facts:{age,schoolCap:{...age,value:'22'}},limits:{2:2729540},year:2026};
describe('채팅 조건 대조',()=>{
  it('같은 문장의 가구·학적과 명시한 위탁 상태를 구분한다',()=>{
    assert.deepEqual(interpret('용인에서 중학생 손녀를 키워요'),{grandparent:true,school:'lower'});
    assert.equal(interpret('가정위탁세대는 아니에요').foster,'no');
    assert.equal(interpret('가정위탁 등록됐어요').foster,'yes');
    assert.equal(interpret('아니요. 일반 가정이에요','foster').foster,'no');
    assert.equal(interpret('저랑 손녀 둘이에요','size').size,2);
    assert.equal(interpret('위탁인지 잘 모르겠어요','foster').foster,'unknown');
    assert.equal(interpret('저는 70세이고 손녀랑 살아요').age,undefined);
  });
  it('위탁과 학교 예외는 해당 급여에만 적용한다',()=>{
    const p={age:18,school:'high',foster:'yes',composition:'yes',recipient:'all',size:2,amount:2729540};
    assert.equal(assess(local,p).rank,4);
    assert.equal(assess(national,p).rank,0);
    assert.equal(assess(local,{...p,foster:'no'}).rank,0);
    assert.equal(assess(national,{...p,age:22}).rank,4);
  });
  it('모르는 조건을 제외 사유로 취급하거나 반복 질문하지 않는다',()=>{
    assert.equal(assess(local,{foster:'unknown'}).next?.field,'composition');
    assert.equal(assess(national,{age:10,size:1}).rank,1);
    assert.equal(interpret('월급은 1000만원이에요','amount').amount,'unknown');
    assert.equal(interpret('조부모 쪽 소득인정액은 270만원이에요','amount').amount,2700000);
    assert.equal(assess(national,{age:12,size:2,amount:2729541}).rank,4);
  });
});

describe('복지사업 지원 대상 읽기',()=>{
  it('혼합 공고에서 청년 전세임대 항목만 요약하고 순위를 보존한다',()=>{
    const source = '[일반 전세임대주택] 무주택세대구성원\r'
      + '[청년 전세임대주택] 무주택자인 대학생, 취업준비생, 19세~39세 청년(단, 혼인 중인 자는 제외)\r'
      + '- (1순위) 수급자 가정의 청년\r- (2순위) 본인과 부모의 소득 확인\r'
      + '[신혼부부 전세임대주택]\r- (1순위) 신생아가구';
    const guide = youthHousingGuide(source);
    assert.match(guide!.overview,/19~39세/);
    assert.match(guide!.overview,/혼인 중/);
    assert.deepEqual(guide!.priorities.map(row=>row.text),['수급자 가정의 청년','본인과 부모의 소득 확인']);
    assert.equal(policySections(source).length,3);
  });

  it('줄바꿈과 따옴표 제목을 읽고 다른 유형의 조건을 섞지 않는다',()=>{
    const source = "'일반 매입임대주택' 입주 대상자는 다음과 같습니다.\r\n(1순위) 일반 가구\n"
      + "'청년 매입임대주택' 입주 대상자는 다음과 같습니다.\r(2순위)\r- 청년의 부모 소득 확인\r"
      + "'신혼, 신생아 매입임대주택Ⅱ' 입주 대상자는 다음과 같습니다.\r(1순위) 신생아가구";
    assert.deepEqual(youthHousingGuide(source)?.priorities,[{label:'2순위',text:'청년의 부모 소득 확인'}]);
    assert.equal(youthHousingGuide('일반 공고에 청년 임대주택이 언급됩니다.'),undefined);
    assert.equal(isYouthHousing('청년 주거 지원이 궁금해요'),true);
    assert.equal(isYouthHousing('청년 취업 지원'),false);
  });
});

describe('사업별 카드',()=>{
  it('검증을 통과한 설명과 원문을 표시한다',()=>{
    const why={line:'학생의 응시료를 지원해요.',quote:'응시 비용 지원'};
    const step={line:'영수증은 언제까지 학교에 내야 하나요?',quote:'응시료 영수증을 학교에 제출'};
    const sections=benefitGuidance({guidance:{why,step}});
    assert.deepEqual(sections.map(s=>s.text),[why.line,step.line]);
    assert.deepEqual(sections.map(s=>s.quote),[why.quote,step.quote]);
    const method="자격증 취득 후 신청서, 자격증 사본, 응시료 영수증을 학교에 제출";
    const parts=benefitGuidance({guidance:{why,step},evidence:{method}});
    assert.deepEqual(parts.map(s=>s.text),[why.line,method,step.line]);
  });
  it('모델 설명이 없으면 해당 사업 원문만 남기고 빈 안내를 만들지 않는다',()=>{
    assert.deepEqual(benefitGuidance({}),[]);
    assert.equal(benefitGuidance({evidence:{target:'관내 재학생'}})[0]?.text,'관내 재학생');
    assert.deepEqual(benefitGuidance({evidence:{benefit:'교통비 실비 보전',method:'매월 학교에 신청'}})
      .map(s=>s.text),['교통비 실비 보전','매월 학교에 신청']);
  });
});
