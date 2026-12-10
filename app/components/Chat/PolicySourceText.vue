<script setup lang="ts">
import { policySections } from '~/utils/policyText';

const props = defineProps<{ target: string; criteria: string }>();
const fields = computed(() => [
  { title: '지원 대상', text: props.target },
  { title: '선정 기준', text: props.criteria === props.target ? '' : props.criteria },
].filter(field => field.text.trim()).map(field => ({
  title: field.title,
  sections: policySections(field.text),
})));
</script>

<template>
  <div v-if="fields.length" class="source-text">
    <section v-for="field in fields" :key="field.title">
      <h3>{{ field.title }}</h3>
      <div v-for="(section,index) in field.sections" :key="index" class="source-section">
        <h4 v-if="section.title">{{ section.title }}</h4>
        <p v-for="(line,n) in section.lines" :key="n">{{ line }}</p>
      </div>
    </section>
  </div>
  <p v-else>자료에 지원 대상과 선정 기준이 적혀 있지 않아요.</p>
</template>

<style scoped>
.source-text { display:grid; gap:14px; margin-top:10px; }
h3 { color:#195784; font-size:.94rem; font-weight:750; }
h4 { font-size:.92rem; font-weight:750; }
.source-section { display:grid; gap:6px; margin-top:7px; }
.source-section + .source-section { border-top:1px solid #e5edf2; margin-top:10px; padding-top:10px; }
p { font-size:.92rem; line-height:1.65; }
</style>
