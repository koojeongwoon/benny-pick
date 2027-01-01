<script setup lang="ts">
const props = defineProps<{count:number}>();
const track = ref<HTMLElement>();
const trackId = useId();
const active = ref(0);

function slideOffsets(scroller:HTMLElement) {
  const first = (scroller.firstElementChild as HTMLElement).offsetLeft;
  const max = scroller.scrollWidth - scroller.clientWidth;
  return Array.from(scroller.children, child => Math.min((child as HTMLElement).offsetLeft - first, max));
}

function updateActive() {
  const scroller = track.value;
  if (!scroller || props.count < 2) return;
  const offsets = slideOffsets(scroller);
  active.value = offsets.reduce((closest, offset, index) =>
    Math.abs(offset - scroller.scrollLeft) < Math.abs(offsets[closest]! - scroller.scrollLeft)
      ? index : closest, 0);
}

watch(() => props.count, async count => {
  active.value = Math.min(active.value, Math.max(0, count - 1));
  await nextTick();
  updateActive();
});

function move(index:number) {
  const scroller = track.value;
  if (!scroller) return;
  const left = slideOffsets(scroller)[index];
  if (left === undefined) return;
  scroller.scrollTo({
    left,
    behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  });
}
</script>

<template>
  <section class="benefit-carousel" aria-label="추천 사업">
    <div v-if="count>1" class="controls">
      <button type="button" :aria-controls="trackId" aria-label="이전 사업" :disabled="active===0" @click="move(active-1)">‹</button>
      <span role="status">{{ active+1 }} / {{ count }}</span>
      <button type="button" :aria-controls="trackId" aria-label="다음 사업" :disabled="active===count-1" @click="move(active+1)">›</button>
    </div>
    <div
      :id="trackId"
      ref="track"
      class="track"
      :class="{single:count===1}"
      :tabindex="count>1?0:undefined"
      @scroll.passive="updateActive"
      @keydown.left.self.prevent="move(active-1)"
      @keydown.right.self.prevent="move(active+1)"
    >
      <slot />
    </div>
  </section>
</template>

<style scoped>
.benefit-carousel { min-width: 0; }
.controls { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-bottom: 6px; color: #43596a; }
.controls span { min-width: 3ch; font-size: .88rem; font-variant-numeric: tabular-nums; text-align: center; }
.controls button { width: 42px; height: 42px; border-radius: 11px; border: 1px solid #a7bbc9; background: white; color: #155fa9; font-size: 1.65rem; line-height: 1; }
.controls button:not(:disabled):hover { background: #e7f2ff; }
.controls button:disabled { opacity: .4; }
.track { position: relative; display: flex; align-items: flex-start; gap: 10px; overflow-x: auto; overscroll-behavior-inline: contain; scroll-snap-type: x mandatory; scrollbar-width: none; }
.track::-webkit-scrollbar { display: none; }
.track:focus-visible { outline: 2px solid #155fa9; outline-offset: 2px; border-radius: 14px; }
.track > :deep(*) { flex: 0 0 calc(100% - 30px); min-width: 0; scroll-snap-align: start; }
.track > :deep(:last-child) { scroll-snap-align: end; }
.track.single > :deep(*) { flex-basis: 100%; }
</style>
