export type Intake = {
  status: 'open' | 'conditional';
  intakeBasis: 'standing' | 'dated' | 'event';
  period: string;
  validUntil: number;
};

export const intakeLabel = {
  standing: '상시 신청',
  dated: '접수 기간 내',
  event: '개인별 신청 기한',
};

// XML sources sometimes concatenate several fields without any line breaks.
// Preserve the words and punctuation of the original, even in the expanded view.
export function applicationFields(raw?: string) {
  return (raw ?? '').replace(/(\S)[ \t]*(?=(?:(?:신청|접수|청구)\s*(?:기한|기간|시기|장소|방법)|구비\s*서류|제출\s*서류|접수처|지급\s*방법)[ \t]*[:：])/g, '$1\n');
}

export function sameIntake(a: Intake & { checked: string }, b: Intake & { checked: string }) {
  return a.checked === b.checked && a.period === b.period && a.status === b.status
    && a.intakeBasis === b.intakeBasis && a.validUntil === b.validUntil;
}

export function intakeText(row: Intake) {
  if (row.intakeBasis === 'standing') return '';
  const text = row.period.trim().replace(/\s+/g, ' ');
  // Some source XML joins the office, deadline and documents in one line.
  // Only shorten a labelled clause. Keep the complete text in source details.
  const match = text.match(/(?:신청|접수|청구)\s*(?:기한|기간|시기)\s*[:：]\s*(.+?)(?=\s*(?:구비서류|신청장소|제출서류|접수처|신청방법|지급방법)\s*[:：]|$)/);
  const label = /(?:신청|접수|청구)\s*(?:기한|기간|시기)\s*[:：]/g;
  const short = (text.match(label)?.length === 1 && match?.[1]) || text;
  return short.trim().replace(/(\d(?:년|개월|주|일))이내/g, '$1 이내');
}

export type GovernmentService = Intake & {
  id: string;
  title: string;
  agency?: string;
  department?: string;
  scope: 'national' | 'regional' | 'unknown';
  url?: string;
  checked: string;
};

export type PolicySource = {
  source: 'central' | 'regional' | 'gov24';
  id: string;
  area?: string;
  province?: string;
  gov24?: GovernmentService;
};

export type GovernmentNotice = Intake & {
  checked: string;
  id: string;
  title: string;
  agency: string;
  department?: string;
  benefit: string;
  target: string;
  criteria: string;
  method: string;
};

export function areaName(p: PolicySource) {
  if (p.source === 'central' || (p.source === 'gov24' && p.gov24?.scope === 'national')) return '전국';
  return [p.province, p.area].filter(Boolean).join(' ') || '지역 확인 필요';
}

export function bokjiroUrl(p: PolicySource) {
  if (!['central', 'regional'].includes(p.source) || !/^WLF[0-9]{8}$/.test(p.id)) return undefined;
  const type = p.source === 'central' ? '01' : '02';
  return 'https://www.bokjiro.go.kr/ssis-tbu/twataa/wlfareInfo/moveTWAT52011M.do?wlfareInfoId='
    + p.id + '&wlfareInfoReldBztpCd=' + type;
}

const governmentDetail = /^https:\/\/plus\.gov\.kr\/portal\/benefitV2\/benefitTotalSrvcList\/benefitSrvcDtl\?svcSeq=[0-9]{1,16}&bnefType=all&svcId=([A-Za-z0-9_-]{1,100})$/;

export function governmentUrl(p: PolicySource) {
  const service = p.gov24;
  if (!service?.url || (p.source === 'gov24' && p.id !== service.id)) return undefined;
  return service.url.match(governmentDetail)?.[1] === service.id ? service.url : undefined;
}

export function agencyName(p: PolicySource) {
  const { agency, department } = p.gov24 ?? {};
  return [agency !== areaName(p) ? agency : '', department].filter(Boolean).join(' · ');
}
