<script setup>
/**
 * @file 应用根组件：双路由页面的装配层
 *
 * 职责：按路由渲染开场页/沙盘页；装配顶栏、地图、浮层；全局快捷键与结语页门控。
 * 数据来源：route（路由单例）、playback（播放引擎单例）、usePrefs（偏好恢复）。
 * 写路径：不直接写盘；用户意图经 composables（usePlayback）落地。
 *
 * 防闪烁说明：开场页是独立路由页（不初始化地图），配合 index.html 的 #boot 预置屏，
 * 刷新首帧永远与开场页同款，不再短暂露出地图。
 */
import { ref, watch, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue'
import SandboxMap from './components/SandboxMap.vue'
import TimelineBar from './components/TimelineBar.vue'
import EventPanel from './components/EventPanel.vue'
import EventIndex from './components/EventIndex.vue'
import ArmyLegend from './components/ArmyLegend.vue'
import SubtitleBar from './components/SubtitleBar.vue'
import IntroOverlay from './components/IntroOverlay.vue'
import FiguresPanel from './components/FiguresPanel.vue'
import AtmosphereFx from './components/AtmosphereFx.vue'
import FinaleOverlay from './components/FinaleOverlay.vue'
import {
  playback, toggle, restart, startTour, startExplore, seek, closePanel,
  openEvent, flashToast, T_START, T_END,
} from './composables/usePlayback'
import { BASEMAPS } from './composables/useMapBase'
import { EVENTS, ARMIES } from './mock'
import { armyVisible } from './composables/useLayers'
import { initPrefs } from './composables/usePrefs'
import { useWeather } from './composables/useWeather'
import { route, navigate, initRouter, ROUTES } from './router'
import { useI18n } from './core/i18n'
import { LANG } from './core/enums'
// DAY_MS 单源在 utils：本文件此前自带一份 86400000 字面量副本
import { DAY_MS, parseDate } from './utils/geo'
import { parseDeepLink, buildDeepLink, formatDateParam } from './utils/deeplink'

const Terrain3D = defineAsyncComponent(() => import('./components/Terrain3D.vue'))

// 恢复用户偏好（底图/倍速/开关/图层/图例折叠/语言），需在子组件挂载前完成
initPrefs()
// 初始化路由（读当前 hash → 首帧即落在正确页面）
initRouter()

/**
 * 恢复沙盘深链：sandbox 路由下按查询参数落位（启动首帧渲染前与同页 hashchange 时调用）。
 * date 走 seek 定位（不启动播放）；event 有效时定位事件日期并打开讲解卡；
 * army 有效时仅保证该军可见（不隐藏其他军）；非法参数忽略。
 */
function restoreDeepLink() {
  if (route.name !== ROUTES.SANDBOX) return
  const link = parseDeepLink(location.hash, {
    eventIds: EVENTS.map((e) => e.id),
    armyKeys: ARMIES.map((a) => a.key),
    range: { start: T_START, end: T_END },
  })
  const ev = link.event ? EVENTS.find((e) => e.id === link.event) : null
  if (ev) {
    seek(parseDate(ev.date))
    openEvent(ev)
  } else if (link.time != null) {
    seek(link.time)
  }
  if (link.army && link.army in armyVisible) armyVisible[link.army] = true
}

restoreDeepLink()

const { t, lang: langState, setLang } = useI18n()

// 季节色调随播放时间推移（map-wrap 的 data-tone 驱动底图叠色层）
const { tone: seasonTone } = useWeather()

/** 浮层开关：人物志 / 事件总览 / 操作指南 / 长征精神结语 */
const showFigures = ref(false)
const showIndex = ref(false)
const showHelp = ref(false)
const showFinale = ref(false)
const showTerrain3D = ref(false)
const showMore = ref(false)
const moreWrap = ref(null)

/** 单按钮切换语言（中文 ↔ EN） */
function toggleLang() {
  setLang(langState.lang === LANG.ZH_CN ? LANG.EN : LANG.ZH_CN)
}

/** 更多菜单一次性动作：打开结语页并收起菜单 */
function openFinale() {
  showMore.value = false
  showFinale.value = true
}

/** 更多菜单一次性动作：重新播放并收起菜单 */
function onRestart() {
  showMore.value = false
  restart()
}

/** 当前画面分享链接：含当前日期与当前打开的事件（如有） */
function currentShareUrl() {
  const hash = buildDeepLink({
    date: formatDateParam(playback.time),
    event: playback.panelEvent?.id,
  })
  return `${location.origin}${location.pathname}${hash}`
}

/** 旧环境降级复制（navigator.clipboard 不可用或被拒绝时） */
function copyWithTextarea(text) {
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-1000px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

/** 更多菜单一次性动作：复制当前画面链接并收起菜单 */
async function onCopyLink() {
  showMore.value = false
  const url = currentShareUrl()
  let ok = false
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(url)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) ok = copyWithTextarea(url)
  flashToast(ok ? t('toast.copyOk') : t('toast.copyFail'))
}

/** 点击菜单外部关闭「更多」popover */
function onDocClick(e) {
  if (!showMore.value) return
  if (moreWrap.value && !moreWrap.value.contains(e.target)) showMore.value = false
}

// 播放自然到达终点（演示讲解或连播）→ 弹出长征精神结语。
// finished 仅由 tick 置位（seek 不置位），拖动/跳转不会误触。
watch(
  () => playback.finished,
  (v) => {
    if (v && playback.started) showFinale.value = true
  },
)

/**
 * 开场页入口回调：按所选模式初始化播放状态并进入沙盘路由
 * @param {'tour'|'explore'} mode 开始演示（纪录片式讲解）/ 自由探索
 */
function onStart(mode) {
  if (mode === 'tour') startTour()
  else startExplore()
  navigate(ROUTES.SANDBOX)
}

/**
 * Esc 逐层关闭浮层（后开先关）
 * @returns {boolean} 是否有关闭对象（无则吞掉按键不做任何事）
 */
function closeTopOverlay() {
  if (showMore.value) showMore.value = false
  else if (showTerrain3D.value && playback.panelEvent) closePanel()
  else if (showTerrain3D.value) showTerrain3D.value = false
  else if (showHelp.value) showHelp.value = false
  else if (showIndex.value) showIndex.value = false
  else if (showFigures.value) showFigures.value = false
  else if (showFinale.value) showFinale.value = false
  else if (playback.panelEvent) closePanel()
  else return false
  return true
}

/**
 * 全局快捷键分发
 * - 开场页：Enter/Space 开始演示
 * - 沙盘页：Space 播放暂停；←/→ 前后七天；Esc 逐层关浮层
 * - 焦点在 BUTTON/INPUT 等原生可交互元素上时，Space/Enter 让位给原生点击（避免双触发）
 */
function onKey(e) {
  const t = e.target
  const onNativeControl =
    t instanceof HTMLElement &&
    (t.tagName === 'BUTTON' || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')
  if (onNativeControl && (e.code === 'Space' || e.code === 'Enter')) return

  if (e.code === 'Escape') {
    e.preventDefault()
    closeTopOverlay()
    return
  }
  if (t instanceof HTMLElement && t.closest('.terrain3d-map') && e.code.startsWith('Arrow')) return
  if (route.name === ROUTES.INTRO) {
    if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault()
      onStart('tour')
    }
    return
  }
  if (e.code === 'Space') {
    e.preventDefault()
    toggle()
  } else if (e.code === 'ArrowRight') {
    e.preventDefault()
    seek(playback.time + 7 * DAY_MS, { keepPanel: true })
  } else if (e.code === 'ArrowLeft') {
    e.preventDefault()
    seek(playback.time - 7 * DAY_MS, { keepPanel: true })
  }
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  document.addEventListener('click', onDocClick)
  // 同页改 hash 直达新深链（如粘贴地址）：路由已初始化，按同样语义重新落位
  window.addEventListener('hashchange', restoreDeepLink)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('click', onDocClick)
  window.removeEventListener('hashchange', restoreDeepLink)
})
</script>

<template>
  <!-- 路由页 1：开场页（独立整页，不渲染地图，杜绝首帧闪烁） -->
  <IntroOverlay v-if="route.name === ROUTES.INTRO" @start="onStart" />

  <!-- 路由页 2：沙盘 -->
  <template v-else>
    <header class="app-header">
      <div class="app-title">
        <span class="title-star">★</span>
        {{ t('app.title') }}
        <span class="years">1934 — 1936</span>
      </div>
      <div class="header-spacer"></div>

      <!-- 视图设置：桌面平铺，≤1100px 折叠进「更多」菜单 -->
      <div class="header-group header-view">
        <button class="pill-btn" :title="t('tip.lang')" @click="toggleLang">{{ t('pill.lang') }}</button>
        <div class="seg" :title="t('tip.basemap')">
          <button
            v-for="b in BASEMAPS"
            :key="b.key"
            :class="{ on: playback.basemap === b.key }"
            @click="playback.basemap = b.key"
          >
            {{ b.name }}
          </button>
        </div>
        <button
          class="pill-btn"
          :class="{ on: showTerrain3D }"
          :title="t('tip.terrain3d')"
          @click="showTerrain3D = !showTerrain3D"
        >
          {{ t('pill.terrain3d') }}
        </button>
      </div>
      <span class="header-sep sep-view" aria-hidden="true"></span>

      <!-- 真开关：只有 LED 状态开关带小圆点 -->
      <div class="header-group">
        <button
          class="pill-btn pill-toggle"
          :class="{ on: playback.follow }"
          :title="t('tip.follow')"
          @click="playback.follow = !playback.follow"
        >
          <span class="led"></span>{{ t('pill.follow') }}
        </button>
        <button
          class="pill-btn pill-toggle"
          :class="{ on: playback.autoTour }"
          :title="t('tip.autoTour')"
          @click="playback.autoTour = !playback.autoTour"
        >
          <span class="led"></span>{{ t('pill.autoTour') }}
        </button>
      </div>
      <span class="header-sep" aria-hidden="true"></span>

      <!-- 面板入口：无 LED，打开时用 on 高亮 -->
      <div class="header-group">
        <button
          class="pill-btn pill-panel"
          :class="{ on: showFigures }"
          :title="t('tip.figures')"
          @click="showFigures = !showFigures"
        >
          {{ t('pill.figures') }}
        </button>
        <button
          class="pill-btn pill-panel"
          :class="{ on: showIndex }"
          :title="t('tip.index', { n: EVENTS.length })"
          @click="showIndex = !showIndex"
        >
          {{ t('pill.index') }}
        </button>
      </div>
      <span class="header-sep" aria-hidden="true"></span>

      <!-- 菜单动作：低频 + 一次性动作 -->
      <div class="header-group">
        <div ref="moreWrap" class="more-wrap">
          <button
            class="pill-btn pill-more"
            :class="{ on: showMore }"
            :title="t('tip.more')"
            aria-haspopup="menu"
            :aria-expanded="showMore"
            @click.stop="showMore = !showMore"
          >
            {{ t('pill.more') }}
          </button>
          <div v-if="showMore" class="more-menu" role="menu">
            <button class="more-item more-accent" role="menuitem" :title="t('tip.finale')" @click="openFinale">
              {{ t('pill.finale') }}
            </button>
            <button class="more-item" role="menuitem" :title="t('tip.restart')" @click="onRestart">
              {{ t('pill.restart') }}
            </button>
            <button class="more-item" role="menuitem" :title="t('tip.copyLink')" @click="onCopyLink">
              {{ t('pill.copyLink') }}
            </button>
            <div class="more-view" role="group" :aria-label="t('more.view')">
              <div class="more-label">{{ t('more.view') }}</div>
              <button class="more-item" :title="t('tip.lang')" @click="toggleLang">{{ t('pill.lang') }}</button>
              <div class="seg more-seg" :title="t('tip.basemap')">
                <button
                  v-for="b in BASEMAPS"
                  :key="b.key"
                  :class="{ on: playback.basemap === b.key }"
                  @click="playback.basemap = b.key"
                >
                  {{ b.name }}
                </button>
              </div>
              <button
                class="more-item"
                :class="{ on: showTerrain3D }"
                :title="t('tip.terrain3d')"
                @click="showTerrain3D = !showTerrain3D"
              >
                {{ t('pill.terrain3d') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>

    <main class="app-main">
      <div v-show="!showTerrain3D" class="map-wrap" :data-tone="seasonTone">
        <SandboxMap :active="!showTerrain3D" />
        <div class="season-tint"></div>
        <div class="parchment-fx"></div>
        <div class="map-compass" :title="t('tip.compass')">
          <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
            <circle cx="32" cy="32" r="27" fill="rgba(240,232,216,0.88)" stroke="#8a6f4d" stroke-width="1.5"/>
            <circle cx="32" cy="32" r="21.5" fill="none" stroke="#c9b283" stroke-width="1" stroke-dasharray="2 4"/>
            <path d="M32 7.5 L37.5 32 L32 28 L26.5 32 Z" fill="#c03a2b"/>
            <path d="M32 56.5 L37.5 32 L32 36 L26.5 32 Z" fill="#7a6f5c"/>
            <text x="32" y="21" text-anchor="middle" font-size="9.5" fill="#5a4a33" font-weight="700">北</text>
            <circle cx="32" cy="32" r="1.6" fill="#5a4a33"/>
          </svg>
        </div>
      </div>
      <AtmosphereFx v-if="!showTerrain3D" />
      <ArmyLegend />
      <EventPanel v-if="!showTerrain3D" />
      <FiguresPanel v-if="showFigures" @close="showFigures = false" />
      <EventIndex v-if="showIndex" @close="showIndex = false" />

      <button class="help-btn" :title="t('help.title')" @click="showHelp = !showHelp">{{ t('help.btn') }}</button>
      <div v-if="showHelp" class="help-card">
        <h5>{{ t('help.title') }}</h5>
        <div class="hk-row"><span>{{ t('help.hk.play') }}</span><kbd>Space</kbd></div>
        <div class="hk-row"><span>{{ t('help.hk.days') }}</span><span><kbd>←</kbd> <kbd>→</kbd></span></div>
        <div class="hk-row"><span>{{ t('help.hk.close') }}</span><kbd>Esc</kbd></div>
        <div class="hk-row"><span>{{ t('help.hk.more') }}</span><kbd>{{ t('pill.more') }}</kbd></div>
        <div class="hk-sec">
          {{ t('help.sec') }}
        </div>
      </div>
      <Terrain3D v-if="showTerrain3D" @close="showTerrain3D = false" />
    </main>

    <footer class="app-footer">
      <SubtitleBar />
      <TimelineBar />
    </footer>

    <div v-if="playback.toast" class="app-toast">{{ playback.toast }}</div>

    <FinaleOverlay v-if="showFinale" @close="showFinale = false" />
  </template>
</template>
