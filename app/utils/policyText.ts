export type PolicySection = { title?: string; lines: string[] };
export type YouthHousingGuide = {
  title: string;
  overview: string;
  check: string;
  priorities: { label: string; text: string }[];
};

export function policySections(text: string): PolicySection[] {
  const sections: PolicySection[] = [];
  let section: PolicySection = { lines: [] };
  for (const line of text.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean)) {
    const heading = line.match(/^\[([^\]]+)\]\s*(.*)$/)
      ?? line.match(/^['‘]([^'’]+)['’]\s*입주 대상자는 다음과 같습니다[.。]?\s*(.*)$/);
    if (heading) {
      if (section.title || section.lines.length) sections.push(section);
      section = { title: heading[1], lines: heading[2] ? [heading[2]] : [] };
    } else {
      section.lines.push(line);
    }
  }
  if (section.title || section.lines.length) sections.push(section);
  return sections;
}

export function isYouthHousing(question: string) {
  return /청년/.test(question) && /주거|전세|월세|임대|주택/.test(question);
}

export function youthHousingGuide(target: string): YouthHousingGuide | undefined {
  const section = policySections(target).find(s => /^청년\s*(?:전세|매입)임대주택$/.test(s.title ?? ''));
  if (!section?.title) return;

  const [firstLine] = section.lines;
  const knownTarget = firstLine?.match(/^무주택자인 대학생, 취업준비생, (\d+)세\s*[~～∼]\s*(\d+)세 청년\s*\(단, 혼인 중인 자는 제외\)$/);
  const overview = knownTarget
    ? '대학생·취업준비생 또는 ' + knownTarget[1] + '~' + knownTarget[2] + '세 청년이 대상이에요. 집을 소유하고 있거나 혼인 중이면 제외돼요.'
    : '이 사업에는 청년이 신청할 수 있는 별도 유형이 있어요.';

  const priorities: YouthHousingGuide['priorities'] = [];
  for (const line of section.lines) {
    const rank = line.match(/^(?:[-·]\s*)?\((\d+순위)\)\s*(.*)$/);
    if (rank) priorities.push({ label: rank[1]!, text: rank[2] ?? '' });
    else if (priorities.length) {
      const last = priorities[priorities.length - 1]!;
      last.text = [last.text, line.replace(/^[-·]\s*/, '')].filter(Boolean).join(' ');
    }
  }
  return {
    title: section.title,
    overview,
    check: priorities.some(row => /부모/.test(row.text))
      ? '소득을 볼 때 본인만 보는 순위와 부모까지 함께 보는 순위가 있어요. 내 순위와 해당 지역의 모집 일정부터 확인해 보세요.'
      : '내가 해당하는 순위와 해당 지역의 모집 일정, 제출 서류를 확인해 보세요.',
    priorities: priorities.filter(row => row.text),
  };
}
