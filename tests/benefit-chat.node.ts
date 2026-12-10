import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {assess,interpret,type Screen} from '../app/utils/benefitChat.ts';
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
