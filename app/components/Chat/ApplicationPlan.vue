<script setup lang="ts">
import { applicationUrl, groupedSessions, officePhone, type ApplicationInfo } from '~/utils/policySources';
import { applicationCalendar, saveCalendar, type CalendarPolicy } from '~/utils/applicationCalendar';

const props = defineProps<{ policy: CalendarPolicy; info: ApplicationInfo }>();
const slots = computed(() => groupedSessions(props.info.sessions ?? []).map(s => {
  const item: CalendarPolicy = {
    ...props.policy, period: s.period, startsAt: s.start,
    status: s.start > Date.now()/1000 ? 'upcoming' : props.policy.status,
  };
  return { ...s, item, group: s.groups.join(' · '), canSave: !!applicationCalendar(item) };
}));
const form = computed(() => applicationUrl(props.info.applyUrl));
const phone = computed(() => officePhone(props.info.contact));
</script>

<template>
  <div class="plan">
    <template v-if="slots.length">
      <p class="hint">해당하는 유형과 접수 방법을 공고에서 확인하세요. 시간은 한국 기준이에요.</p>
      <ol>
        <li v-for="(slot, index) in slots" :key="index">
          <strong>{{ slot.period }}</strong>
          <p>{{ slot.group }}</p>
          <p v-if="slot.method" class="method">{{ slot.method }}</p>
          <button v-if="slot.canSave" type="button" @click="saveCalendar(slot.item,slot.group)">시작일을 캘린더에 저장</button>
        </li>
      </ol>
    </template>
    <section v-if="info.documents"><h3>준비 서류</h3><p>{{ info.documents }}</p></section>
    <section v-if="info.office"><h3>접수처</h3><p>{{ info.office }}</p></section>
    <section v-if="info.contact">
      <h3>문의처</h3>
      <a v-if="phone" :href="phone">{{ info.contact }} 전화하기</a>
      <p v-else>{{ info.contact }}</p>
    </section>
    <a v-if="form" :href="form" target="_blank" rel="noopener noreferrer">신청 기관 사이트 열기 ↗</a>
  </div>
</template>

<style scoped>
.plan:empty{display:none}
.plan{display:grid;gap:10px}
.plan,ol{list-style:none;padding:0;margin:0}
li{border-left:3px solid #85adda;padding:4px 0 4px 12px}
li+li{margin-top:16px}
strong,h3{display:block;color:#194563;font-size:.94rem;font-weight:750;line-height:1.5}
p{margin-top:3px;font-size:.93rem;line-height:1.55;white-space:pre-line}
.hint,.method{color:#415865;font-size:.88rem}
a,button{display:inline-flex;align-items:center;min-height:42px;color:#155fa9;font-weight:650;font-size:.9rem;text-decoration:underline;text-underline-offset:4px}
</style>
