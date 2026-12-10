export const lookupPointLabels = {
  exactTitle: '입력 문장이 사업명에 포함됨',
  regionalCoverage: '해당 지역 사업',
  explicitAudience: '검토 근거에 조손가족 명시',
  keyword: '사업명 또는 원문에 검색어 있음',
  grandparentTitle: '사업명에 조손 명시',
  childcareCore: '사업명에 주요 육아·보육 지원 명시',
  preschool: '말씀하신 나이대에서 확인할 유아 프로그램',
};

export type LookupTrace = {
  matches: { field: string; word: string; quote: string }[];
  points: { reason: keyof typeof lookupPointLabels; points: number }[];
  evidence: ('explicit'|'sourceMention'|'combinedTag')[];
  evidenceFields: string[];
  grandparentAudience: boolean;
};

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
