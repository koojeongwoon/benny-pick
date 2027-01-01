export type Intake = {
  status: 'open' | 'conditional' | 'upcoming';
  startsAt?: number;
  intakeBasis: 'standing' | 'dated' | 'event' | 'verify';
  period: string;
  validUntil: number;
};

export const intakeLabel = {
  standing: '상시 신청',
  dated: '접수 기간 내',
  event: '개인별 신청 기한',
  verify: '일정·잔여 확인',
};

export function intakeTitle(row: Intake) {
  if (row.status === 'upcoming') return '접수 예정';
  if (row.intakeBasis === 'verify' && /매년|매월|매달|예정|공고\s*시/.test(row.period)) return '접수 일정 확인';
  if (row.intakeBasis === 'verify' && /(?:~|부터)\s*$/.test(row.period)) return '접수 종료일 확인';
  return intakeLabel[row.intakeBasis];
}

// XML sources sometimes concatenate several fields without any line breaks.
// Preserve the words and punctuation of the original, even in the expanded view.
export function applicationFields(raw?: string) {
  return (raw ?? '').replace(/(\S)[ \t]*(?=(?:(?:신청|접수|청구)\s*(?:기한|기간|시기|장소|방법)|구비\s*서류|제출\s*서류|접수처|지급\s*방법)[ \t]*[:：])/g, '$1\n');
}

type Edition = {
  checked: string;
  source?: string;
  noticeRevision?: string;
  id?: string;
  title?: string;
  url?: string;
};

// A feed can be rechecked without a new graph edition. Older APIs and
// other sources still need the same timestamp. Never mix notice versions.
export function sameEdition(a: Edition, b: Edition) {
  if (a.noticeRevision === undefined && b.noticeRevision === undefined) return a.checked === b.checked;
  return (a.source === 'lh' || a.source === 'youth') && a.source === b.source
    && !!a.id && a.id === b.id && !!a.title && a.title === b.title
    && !!a.url && a.url === b.url && !!noticeUrl({source:a.source, id:a.id, url:a.url})
    && typeof a.noticeRevision === 'string' && /^[a-f0-9]{64}$/.test(a.noticeRevision)
    && a.noticeRevision === b.noticeRevision && Date.parse(b.checked) >= Date.parse(a.checked);
}

export function sameIntake(a: Intake & Edition, b: Intake & Edition) {
  return sameEdition(a,b) && a.period === b.period && a.status === b.status
    && a.startsAt === b.startsAt && a.intakeBasis === b.intakeBasis
    && (a.validUntil === b.validUntil || (a.checked !== b.checked && b.validUntil > a.validUntil));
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
  source: 'central' | 'regional' | 'gov24' | 'lh' | 'youth';
  agency?: string;
  url?: string;
  scope?: 'regional' | 'national' | 'unknown';
  locationText?: string;
  nextGroup?: string;
  sessionCount?: number;
  noticeRevision?: string;
  id: string;
  area?: string;
  province?: string;
  gov24?: GovernmentService;
};

export type Session = {group: string; period: string; method: string; start: number; until: number};
export type ApplicationInfo = {
  office?: string;
  contact?: string;
  documents?: string;
  applyUrl?: string;
  locationText?: string;
  sessions?: Session[];
};

export type GovernmentNotice = Intake & ApplicationInfo & {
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
  if (p.source === 'lh' && p.locationText) return p.locationText;
  if (p.source === 'youth' && p.scope === 'national') return '전국';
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
  const { agency, department } = p.gov24 ?? { agency: p.agency, department: '' };
  return [agency !== areaName(p) ? agency : '', department].filter(Boolean).join(' · ');
}

export const noticeNames = { lh: 'LH청약플러스', youth: '온통청년', gov24: '정부24' };

export function providerName(p: PolicySource) {
  return (p.source === 'central' || p.source === 'regional')
    ? (p.gov24 ? '복지로 · 정부24' : '복지로')
    : noticeNames[p.source];
}

const lhDetail = /^https:\/\/apply\.lh\.or\.kr\/lhapply\/apply\/wt\/wrtanc\/selectWrtancInfo\.do\?panId=([0-9]{1,24})&ccrCnntSysDsCd=[0-9]+&uppAisTpCd=(?:05|06|13|39|54|55)&aisTpCd=[0-9]+&mi=[0-9]{4}$/;
const youthDetail = /^https:\/\/www\.youthcenter\.go\.kr\/youthPolicy\/ythPlcyTotalSearch\/ythPlcyDetail\/([A-Za-z0-9_-]{1,80})$/;

export function noticeUrl(p: PolicySource) {
  if (!p.url || (p.source !== 'lh' && p.source !== 'youth')) return undefined;
  const pattern = p.source === 'lh' ? lhDetail : youthDetail;
  return p.url.match(pattern)?.[1] === p.id ? p.url : undefined;
}

const officialForm = /^https:\/\/(?:www\.work24\.go\.kr|www\.gov\.kr|plus\.gov\.kr|www\.bokjiro\.go\.kr|www\.youthcenter\.go\.kr|apply\.lh\.or\.kr)\/[a-zA-Z0-9_./-]+(?:\?[a-zA-Z0-9_=.-]+(?:&[a-zA-Z0-9_=.-]+)*)?$/;

export function applicationUrl(link?: string) {
  if (!link || link.length > 600 || !officialForm.test(link) || link.includes('..') || link.slice(8).includes('//')
      || /[?&](?:next|return|redirect|continue|goto|url|target|callback|dest|link)\w*=/i.test(link)) return undefined;
  return link;
}

export function officePhone(text?: string) {
  // Avoid choosing between several contacts or turning a personal mobile number into a call link.
  const match = text?.trim().match(/^(?:0(?:2|[3-6][1-5]|70)-[0-9]{3,4}-[0-9]{4}|1[568][0-9]{2}-[0-9]{4}|1[0-9]{3})$/);
  return match ? 'tel:' + match[0].replaceAll('-', '') : undefined;
}

export function groupedSessions(sessions: Session[]) {
  const byTime = new Map<string, Session & { groups: string[] }>();
  for (const s of sessions) {
    const key = JSON.stringify([s.start, s.until, s.method, s.period]);
    const slot = byTime.get(key);
    if (!slot) byTime.set(key, { ...s, groups: [s.group] });
    else if (!slot.groups.includes(s.group)) slot.groups.push(s.group);
  }
  return [...byTime.values()];
}

const officialList = 'https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancList.do?mi=';
export function officialSearch(platform: string | null, question: string) {
  if (platform === 'lh') {
    const sale = /분양|신혼희망타운/.test(question);
    return { href: officialList + (sale ? '1027' : '1026'), label: 'LH ' + (sale ? '분양' : '임대') + '주택 공고 전체 보기' };
  }
  if (platform === 'youth')
    return { href: 'https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch', label: '온통청년에서 정책 검색' };
}
