export const lookupPointLabels = {
  direct: '원문에서 지원 목적·대상·방식과 직접 관련된 근거 확인',
  supporting: '함께 제공되는 지원의 근거 확인',
  titleFacet: '사업명에서 관련 분류 확인',
  benefitFacet: '지원 내용에서 관련 분류 확인',
  summaryFacet: '사업 개요에서 관련 분류 확인',
  targetFacet: '지원 대상에서 관련 상황 확인',
  selectionFacet: '선정 기준에서 관련 상황 확인',
  stage: '원천 생애주기 일치',
  audience: '원천 대상 분류 일치',
  theme: '원천 관심 분야 일치',
  delivery: '제공 방식 일치',
  cycle: '지원 주기 일치',
  description: '지원 내용 또는 개요에 관련 검색어 포함',
  basicNeeds: '위기 상황의 생계 유지 지원',
  combined: '여러 검색 조건이 함께 일치',
  situationPurpose: '생활 상황과 사업의 지원 목적이 함께 일치',
  generalAccess: '사업명에 별도의 특정 대상 표현이 적음',
  exactTitle: '입력한 사업명과 원문 제목이 일치',
  regionalCoverage: '해당 지역 사업',
  explicitAudience: '검토 근거에 조손가족 명시',
  keyword: '사업명과 원문에서 확인한 관련성',
  grandparentTitle: '사업명에 조손 명시',
  childcareCore: '사업명에 주요 육아·보육 지원 명시',
  preschool: '말씀하신 나이대에서 확인할 유아 프로그램',
  singleParentAudience: '사업명 또는 지원대상에 한부모 가정 명시',
  singleParentChildRearing: '한부모 가정 대상 근거와 자녀 양육 지원이 모두 일치',
};

export const lookupOperations = {
  title: '사업명 조회',
  profile: '가구 특성별 조회',
  terms: '원문 검색',
  facets: '정책 분류 조회',
  combined: '정책 분류와 원문 검색',
  notices: '출처별 공고 조회',
  legacy: '기존 검색 조건',
};

export type RetrievalPlan = {
  by: 'model' | 'literal' | 'catalogue' | 'identifier';
  requested?: keyof typeof lookupOperations;
  operation: keyof typeof lookupOperations;
  concepts: string[];
  conceptLabels: string[];
  keywordMode?: 'all' | 'any';
  planVersion?: 2;
  planRejected?: boolean;
  phase?: 'open' | 'upcoming' | 'any';
  terms?: string[];
  area?: string;
};

export type LookupTrace = {
  retrieval?: RetrievalPlan;
  source?: 'gov24' | 'lh' | 'youth';
  matches: { field: string; word: string; quote: string; scope?: string; role?: string }[];
  points: { reason: keyof typeof lookupPointLabels; points: number }[];
  evidence: ('explicit'|'sourceMention'|'combinedTag')[];
  evidenceFields: string[];
  grandparentAudience: boolean;
};

// The API keeps the same score key for several kinds of evidence. A
// source, category or ID match does not require the user's words in the title.
export function lookupPointLabel(trace: LookupTrace, reason: keyof typeof lookupPointLabels) {
  if (reason !== 'keyword') return lookupPointLabels[reason];
  if (trace.matches.some(hit => hit.field === 'dcterms:identifier')) return '공고번호 일치';
  switch (trace.retrieval?.operation) {
    case 'facets': return '정책 분류 일치';
    case 'profile': return '가구 특성과 관련된 근거';
    case 'title': return '사업명과 관련된 근거';
    case 'combined': return '원문과 정책 분류의 관련성';
    case 'notices': return '지정한 출처의 공고와 관련된 근거';
    case 'terms': return '원문에서 검색어 확인';
    default: return lookupPointLabels.keyword;
  }
}

export const lookupEvidence = {
  explicit: {
    label: '검토 근거에 조손가족 명시',
    path: ['w:hasBenefit', 'w:eligibilityReview', 'w:explicitAudience → w:GrandparentHousehold'],
    rule: 'reviewedAudience',
    result: 'w:grandparentEvidence → w:ExplicitAudience',
  },
  sourceMention: {
    label: '지원 대상·선정 기준 원문에서 조손 관련 표현 확인',
    path: ['w:sourceRecord', 'w:targetText 또는 w:selectionText'],
    rule: 'targetMention 또는 selectionMention → sourceMention',
    result: 'w:grandparentEvidence → w:SourceMentionsHousehold',
  },
  combinedTag: {
    label: '공공데이터의 한부모·조손 분류',
    path: ['w:sourceRecord', 'w:rawTargetCategory → 한부모·조손'],
    rule: 'combinedTag',
    result: 'w:grandparentEvidence → w:CombinedCategory',
  },
};
