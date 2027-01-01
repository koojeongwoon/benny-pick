export type GovernmentService = {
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

export type GovernmentNotice = {
  id: string;
  title: string;
  agency: string;
  department?: string;
  benefit: string;
  target: string;
  criteria: string;
  period: string;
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
