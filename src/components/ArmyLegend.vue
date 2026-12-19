<!--
  @file 左上图例面板：部队显隐 / 兵力消长 / 战场态势开关 / 标记显隐设置
  职责：汇总四军状态与态势计数（与地图同用 endOfDay 时间窗语义）；
  所有开关直写 useLayers/usePlayback 状态，由 SandboxMap 的 watch 消费。
  性能：行军进度读 useArmyStatus 的冷层 armyDisplay，避免订阅 50ms 热路径。
-->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  ARMIES,
  ZONES,
  KMT_BLOCKADES,
  KMT_UNITS,
  JAPAN_CRISES,
  RIVERS,
  STORIES,
  strengthAt,
  strengthText,
  STRENGTH_TOTAL,
} from '../mock'
import { armyVisible, toggleArmy, situationVisible } from '../composables/useLayers'
import { armyDisplay } from '../composables/useArmyStatus'
import { playback } from '../composables/usePlayback'
import { legendCollapsed } from '../composables/usePrefs'
import { useI18n } from '../core/i18n'
import { MARKER_MODE } from '../core/enums'
import { ZONE_COLOR, GOLD_COLOR, RIVER_COLOR } from '../core/constants/colors'
import { MAP_VIEW } from '../core/constants/map'

const { t } = useI18n()
import { inWindow } from '../utils/date'

const collapsed = legendCollapsed

// 窄屏（断点与 responsive.css 同值，JS 单源 MAP_VIEW.NARROW_BREAKPOINT）：
// 图例默认折叠为左上角入口，展开态只存内存；桌面折叠偏好 legendCollapsed 原样保留。
const narrowQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(`(max-width: ${MAP_VIEW.NARROW_BREAKPOINT}px)`)
    : null
const isNarrow = ref(!!narrowQuery?.matches)
const narrowOpen = ref(false)
const toggleEl = ref(null)

function onNarrowChange(e) {
  isNarrow.value = e.matches
  if (!e.matches) narrowOpen.value = false
}

/** Esc 收起抽屉并把焦点还给入口按钮 */
function closeNarrow() {
  narrowOpen.value = false
  toggleEl.value?.focus()
}

// 捕获阶段接管 Esc：抽屉展开时优先收起自身，不连带触发 App.vue 的 closeTopOverlay 浮层栈
function onNarrowKeydown(e) {
  if (e.code !== 'Escape' || !isNarrow.value || !narrowOpen.value) return
  e.preventDefault()
  e.stopImmediatePropagation()
  closeNarrow()
}

onMounted(() => {
  narrowQuery?.addEventListener('change', onNarrowChange)
  window.addEventListener('keydown', onNarrowKeydown, true)
})
onBeforeUnmount(() => {
  narrowQuery?.removeEventListener('change', onNarrowChange)
  window.removeEventListener('keydown', onNarrowKeydown, true)
})

// 读**冷层** armyDisplay（仅在可见变化时被推送），
// 而非 render() 每帧直写的热层——否则本组件每秒整体重渲染 20 次
function statusText(a) {
  const s = armyDisplay[a.key]
  if (!s.started) return t('legend.status.idle')
  if (s.done) return t('legend.status.done')
  return t('legend.status.marching', { pct: s.pct })
}

// 当前时间点上各态势层活跃实体数（与地图显隐同用 inWindow 语义，保证计数一致）
const counts = computed(() => {
  const t = playback.time
  const active = (x) => inWindow(x.from, x.to, t)
  return {
    zones: ZONES.filter(active).length,
    kmt: [...KMT_BLOCKADES, ...KMT_UNITS].filter(active).length,
    japan: JAPAN_CRISES.filter(active).length,
    stories: STORIES.filter(active).length,
    rivers: RIVERS.length, // 静态地理层，无时间窗
  }
})

// 态势条目元数据：文案走词典（随语言重算）；color 是视觉域常量
const SITUATION_ITEMS = [
  { key: 'zones', color: ZONE_COLOR },
  { key: 'kmt', color: '#546e7a' },
  { key: 'japan', color: '#8e2020' },
  { key: 'stories', color: GOLD_COLOR },
  { key: 'rivers', color: RIVER_COLOR },
].map((it) => ({
  ...it,
  name: t(`legend.item.${it.key}.name`),
  sub: t(`legend.item.${it.key}.sub`),
  tip: t(`legend.item.${it.key}.tip`),
}))

// 兵力消长
const strengths = computed(() => {
  const t = playback.time
  const rows = ARMIES.map((a) => {
    const n = strengthAt(a.key, t)
    return { army: a, n, pct: n == null ? 0 : Math.max(2, Math.round((n / 86000) * 100)) }
  })
  const total = rows.reduce((s, r) => s + (r.n || 0), 0)
  return { rows, totalText: total > 0 ? strengthText(total) : '—' }
})
</script>

<template>
  <div class="army-legend" :class="{ 'is-narrow': isNarrow, open: isNarrow && narrowOpen }">
    <button
      v-if="isNarrow"
      ref="toggleEl"
      type="button"
      class="lg-toggle"
      :aria-expanded="narrowOpen"
      aria-controls="army-legend-body"
      :aria-label="narrowOpen ? t('legend.collapseTip') : t('legend.expandTip')"
      :title="narrowOpen ? t('legend.collapseTip') : t('legend.expandTip')"
      @click="narrowOpen = !narrowOpen"
    >
      <span class="lg-toggle-label">{{ t('legend.armies') }}</span>
      <span class="lg-toggle-icon" aria-hidden="true">{{ narrowOpen ? '✕' : '☰' }}</span>
    </button>
    <h4 v-else class="lg-head" :title="t('legend.fold')" @click="collapsed = !collapsed">
      {{ t('legend.armies') }}
      <span class="lg-fold">{{ collapsed ? '▸' : '▾' }}</span>
    </h4>
    <div v-show="isNarrow ? narrowOpen : !collapsed" id="army-legend-body" class="lg-body">
    <button
      v-for="a in ARMIES"
      :key="a.key"
      class="army-item"
      :class="{ off: !armyVisible[a.key] }"
      :title="armyVisible[a.key] ? t('legend.hideTip') : t('legend.showTip')"
      @click="toggleArmy(a.key)"
    >
      <span class="swatch" :style="{ background: a.color }"></span>
      <span class="a-info">
        <span class="a-name">{{ a.name }}</span>
        <span class="a-sub">{{ a.sub }} · {{ a.mileage }}</span>
      </span>
      <span class="a-status">{{ statusText(a) }}</span>
    </button>

    <h4 class="lg-sec">{{ t('legend.strength') }}</h4>
    <div class="str-box">
      <div class="str-total">
        <span class="str-num">{{ strengths.totalText }}</span>
        <span class="str-sub">{{ t('legend.strengthRange', { from: STRENGTH_TOTAL.start, to: STRENGTH_TOTAL.end }) }}</span>
      </div>
      <div v-for="r in strengths.rows" :key="r.army.key" class="str-row">
        <span class="str-name" :style="{ color: r.army.color }">{{ r.army.short }}</span>
        <div class="str-bar">
          <i :style="{ width: r.pct + '%', background: r.army.color }"></i>
        </div>
        <span class="str-n">{{ strengthText(r.n) }}</span>
      </div>
    </div>

    <h4 class="lg-sec">{{ t('legend.situation') }}</h4>
    <button
      v-for="s in SITUATION_ITEMS"
      :key="s.key"
      class="army-item"
      :class="{ off: !situationVisible[s.key] }"
      :title="s.tip"
      @click="situationVisible[s.key] = !situationVisible[s.key]"
    >
      <span class="swatch" :style="{ background: s.color }"></span>
      <span class="a-info">
        <span class="a-name">{{ s.name }}</span>
        <span class="a-sub">{{ s.sub }}</span>
      </span>
      <span class="a-status">{{ t('legend.count', { n: counts[s.key] }) }}</span>
    </button>

    <h4 class="lg-sec">{{ t('legend.display') }}</h4>
    <div class="mode-seg" :title="t('legend.displayTip')">
      <button :class="{ on: playback.markerMode === MARKER_MODE.MARCH }" @click="playback.markerMode = MARKER_MODE.MARCH">
        {{ t('legend.mode.march') }}
      </button>
      <button :class="{ on: playback.markerMode === MARKER_MODE.ALL }" @click="playback.markerMode = MARKER_MODE.ALL">
        {{ t('legend.mode.all') }}
      </button>
    </div>
    <div class="mode-note">
      {{ t(playback.markerMode === MARKER_MODE.MARCH ? 'legend.modeNote.march' : 'legend.modeNote.all') }}
    </div>
    </div>
  </div>
</template>
