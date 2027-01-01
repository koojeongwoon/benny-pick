# 베니픽 신청 일정과 공식 원문 조회

검색과 상세 보기는 같은 신청 근거를 사용한다. 지금 접수하는 사업, 앞으로 열릴 공고, 출생·이사 등 개인별 기한과 기관 확인이 필요한 모집을 구분한다. 공고 노출은 개인의 자격 승인이나 신청 완료를 뜻하지 않는다.

- `POST /api/beta/search`에 `{"question":"시흥시 LH 공고"}`를 보낸다. LH와 온통청년을 직접 지정한 검색은 이름과 지역을 검색 서버에 그대로 전달한다. 회차가 있거나 예정·확인 필요인 결과는 원문을 보존한다.
- `POST /api/beta/detail`에 카드의 `source`와 문자열 `id`를 보낸다. 복지로의 `central`, `regional`, 정부24의 `gov24`, LH의 `lh`, 온통청년의 `youth`를 구분한다. 공고번호의 앞자리 0을 보존한다.
- `status`는 `open`, `upcoming`, `conditional` 중 하나다. 일정 근거를 나타내는 `intakeBasis`는 `standing`, `dated`, `event`, `verify`를 사용한다. 날짜와 시각을 표시할 때는 `period`의 원문을 사용한다.
- `startsAt`은 신청 구간의 시작 초다. `validUntil`은 자료의 유효 기한 또는 다음 상태 변경 시각으로 신청 마감이 아니다. 예정 공고는 시작 시점에 상세를 다시 확인한다. 만료·변경이 확인되거나 확인에 실패하면 기존 안내를 숨긴다.
- 회차별 `sessions`의 대상, 기간과 방법을 묶어서 표시한다. 명시된 시작 날짜나 시각만 기기에서 캘린더 파일로 만들 수 있다. 자동 등록이나 외부 전송을 하지 않는다.
- 공식 링크는 출처, 상세 경로와 ID가 일치할 때만 표시한다. 신청 서류·기관·문의처는 원문에서 확인되는 경우에만 제공한다. 검색된 공고가 없으면 공식 목록에서 추가로 확인할 수 있다.

검증은 저장소 루트에서 실행한다.

```sh
node --test --experimental-strip-types tests/benefit-chat.node.ts tests/benefit-ai.node.mjs
npx vitest run tests/utils
CHROME_CHANNEL=chrome npx vitest run tests/e2e/flow.test.ts
npm run generate
```
