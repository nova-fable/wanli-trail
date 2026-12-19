import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
  appType: 'custom',
})

const {
  EVENTS,
  EVENT_TYPES,
  DEPARTURE_DATE,
  ARMIES,
  FIGURES,
  STRENGTH_TOTAL,
  strengthAt,
  strengthText,
  ZONES,
  KMT_BLOCKADES,
  KMT_UNITS,
  JAPAN_CRISES,
  RIVERS,
  STORIES,
  PHASES,
  QUOTES,
  WEATHER_NODES,
  WEATHER_KINDS,
  SEASONS,
  SEASON_TONES,
  SNOW_CAPS,
} = await vite.ssrLoadModule('/src/mock/index.js')
const { STRENGTH } = await vite.ssrLoadModule('/src/mock/strength.js')
const { parseDate, endOfDay } = await vite.ssrLoadModule('/src/utils/geo.js')
const { inWindow } = await vite.ssrLoadModule('/src/utils/date.js')
const zhCN = (await vite.ssrLoadModule('/src/core/i18n/zhCN.js')).default
const en = (await vite.ssrLoadModule('/src/core/i18n/en.js')).default
after(() => vite.close())

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const BOUNDS = { minLat: 15, maxLat: 55, minLng: 70, maxLng: 140 }
const ARMY_KEYS = new Set(ARMIES.map((a) => a.key))

// docs/dev/data-format.md：events.people 人名 ⊆ figures.name ∪ 未收录真实人物白名单
const UNRECORDED_PEOPLE = new Set([
  '博古',
  '李德',
  '洪超',
  '关向应',
  '张闻天',
  '王稼祥',
  '钟赤兵',
  '陈赓',
  '孙继先',
  '熊尚林',
  '黄开湘',
  '廖大珠',
  '程世才',
  '左权',
])

function assertValidDate(value, label) {
  assert.equal(typeof value, 'string', `${label} 应为字符串`)
  assert.match(value, DATE_RE, `${label} 应匹配 YYYY-MM-DD：${value}`)
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  assert.equal(
    date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d,
    true,
    `${label} 不是合法历法日期：${value}`,
  )
  assert.equal(Number.isFinite(parseDate(value)), true, `${label} 应可解析：${value}`)
}

function assertLatLng(lat, lng, label) {
  assert.equal(Number.isFinite(lat), true, `${label} lat 应为有限数字`)
  assert.equal(Number.isFinite(lng), true, `${label} lng 应为有限数字`)
  assert.ok(lat >= BOUNDS.minLat && lat <= BOUNDS.maxLat, `${label} lat 越界：${lat}`)
  assert.ok(lng >= BOUNDS.minLng && lng <= BOUNDS.maxLng, `${label} lng 越界：${lng}`)
}

function assertNonEmptyString(value, label) {
  assert.equal(typeof value, 'string', `${label} 应为字符串`)
  assert.ok(value.trim().length > 0, `${label} 不应为空`)
}

function assertWindow(item, label) {
  assertValidDate(item.from, `${label}.from`)
  assertValidDate(item.to, `${label}.to`)
  assert.ok(parseDate(item.from) <= parseDate(item.to), `${label} 时间窗倒置：${item.from} > ${item.to}`)
}

function assertContiguous(items, label) {
  for (let i = 0; i < items.length; i++) {
    assertWindow(items[i], `${label}[${i}]`)
    if (i === 0) continue
    const prev = items[i - 1]
    const expectedNext = endOfDay(prev.to) + 1000
    assert.equal(
      parseDate(items[i].from),
      expectedNext,
      `${label} 应无重叠无空洞：${prev.to} → ${items[i].from}`,
    )
  }
}

function windowsOverlap(a, b) {
  return parseDate(a.from) <= endOfDay(b.to) && parseDate(b.from) <= endOfDay(a.to)
}

// ===== EVENTS =====

test('EVENTS ids are unique and follow army prefix naming', () => {
  const ids = EVENTS.map((e) => e.id)
  assert.equal(new Set(ids).size, ids.length, 'EVENTS id 存在重复')
  const prefixes = ['f1-', 'f2-', 'f4-', 'n25-', 'grand-']
  for (const ev of EVENTS) {
    assertNonEmptyString(ev.id, 'event.id')
    assert.equal(
      prefixes.some((p) => ev.id.startsWith(p)),
      true,
      `事件 id 前缀非法：${ev.id}`,
    )
  }
})

test('EVENTS are sorted non-decreasing by date and every date is valid', () => {
  assertValidDate(DEPARTURE_DATE, 'DEPARTURE_DATE')
  for (let i = 0; i < EVENTS.length; i++) {
    assertValidDate(EVENTS[i].date, `${EVENTS[i].id}.date`)
    if (i === 0) continue
    assert.ok(
      parseDate(EVENTS[i - 1].date) <= parseDate(EVENTS[i].date),
      `EVENTS 未按日期非降序：${EVENTS[i - 1].id}(${EVENTS[i - 1].date}) > ${EVENTS[i].id}(${EVENTS[i].date})`,
    )
  }
})

test('EVENTS have complete fields and valid army/type references', () => {
  for (const ev of EVENTS) {
    const label = `event ${ev.id}`
    assertNonEmptyString(ev.name, `${label}.name`)
    assertNonEmptyString(ev.place, `${label}.place`)
    assertNonEmptyString(ev.dateLabel, `${label}.dateLabel`)
    assertNonEmptyString(ev.desc, `${label}.desc`)
    assert.equal(ARMY_KEYS.has(ev.army) || ev.army === 'all', true, `${label} army 非法：${ev.army}`)
    assert.equal(Object.hasOwn(EVENT_TYPES, ev.type), true, `${label} type 非法：${ev.type}`)
    assertLatLng(ev.lat, ev.lng, label)
    assert.equal(Number.isInteger(ev.zoom), true, `${label} zoom 应为整数`)
    assert.ok(ev.zoom === 7 || ev.zoom === 8, `${label} zoom 应为 7 或 8：${ev.zoom}`)
    if (ev.major !== undefined) assert.equal(typeof ev.major, 'boolean', `${label} major 应为布尔值`)
    if (ev.people !== undefined) {
      assert.equal(Array.isArray(ev.people), true, `${label} people 应为数组`)
      for (const p of ev.people) assertNonEmptyString(p, `${label}.people[]`)
      assert.equal(new Set(ev.people).size, ev.people.length, `${label} people 存在重复人名`)
    }
  }
})

test('EVENTS people reference FIGURES or documented unrecorded real persons', () => {
  const figureNames = new Set(FIGURES.map((f) => f.name))
  for (const name of UNRECORDED_PEOPLE) {
    assert.equal(figureNames.has(name), false, `未收录人物白名单不应与 FIGURES 重名：${name}`)
  }
  for (const ev of EVENTS) {
    for (const person of ev.people || []) {
      assert.equal(
        figureNames.has(person) || UNRECORDED_PEOPLE.has(person),
        true,
        `${ev.id} 引用了未知人物：${person}`,
      )
    }
  }
})

// ===== FIGURES =====

test('FIGURES ids and names are unique and fields are complete', () => {
  const ids = FIGURES.map((f) => f.id)
  const names = FIGURES.map((f) => f.name)
  assert.equal(new Set(ids).size, ids.length, 'FIGURES id 存在重复')
  assert.equal(new Set(names).size, names.length, 'FIGURES name 存在重复')
  for (const fig of FIGURES) {
    assertNonEmptyString(fig.id, 'figure.id')
    assertNonEmptyString(fig.name, `figure ${fig.id}.name`)
    assertNonEmptyString(fig.role, `figure ${fig.id}.role`)
    assertNonEmptyString(fig.desc, `figure ${fig.id}.desc`)
    assert.equal(ARMY_KEYS.has(fig.army), true, `figure ${fig.id} army 非法：${fig.army}`)
  }
})

test('FIGURES firstEvent references existing EVENTS', () => {
  const eventIds = new Set(EVENTS.map((e) => e.id))
  for (const fig of FIGURES) {
    assertNonEmptyString(fig.firstEvent, `figure ${fig.id}.firstEvent`)
    assert.equal(eventIds.has(fig.firstEvent), true, `${fig.id}.firstEvent 引用不存在事件：${fig.firstEvent}`)
  }
})

// ===== 战场态势 =====

const SITUATION_GROUPS = [
  ['ZONES', ZONES],
  ['KMT_BLOCKADES', KMT_BLOCKADES],
  ['KMT_UNITS', KMT_UNITS],
  ['JAPAN_CRISES', JAPAN_CRISES],
]

test('situation entities have unique ids across groups and complete fields', () => {
  const ids = []
  for (const [group, list] of SITUATION_GROUPS) {
    assert.equal(list.length > 0, true, `${group} 不应为空`)
    for (const item of list) {
      ids.push(item.id)
      const label = `${group}:${item.id}`
      assertNonEmptyString(item.id, `${group}.id`)
      assertNonEmptyString(item.name, `${label}.name`)
      assertNonEmptyString(item.dateLabel, `${label}.dateLabel`)
      assertNonEmptyString(item.desc, `${label}.desc`)
    }
  }
  assert.equal(new Set(ids).size, ids.length, '态势实体 id 存在重复')
})

test('situation entities have valid time windows with from <= to', () => {
  for (const [group, list] of SITUATION_GROUPS) {
    for (const item of list) assertWindow(item, `${group}:${item.id}`)
  }
})

test('situation geometries are complete and within plausible bounds', () => {
  for (const zone of ZONES) {
    assertLatLng(zone.lat, zone.lng, `ZONES:${zone.id}`)
    assert.equal(Number.isFinite(zone.radius) && zone.radius > 0, true, `ZONES:${zone.id} radius 非法`)
  }
  for (const blk of KMT_BLOCKADES) {
    assert.equal(Array.isArray(blk.latlngs) && blk.latlngs.length >= 2, true, `KMT_BLOCKADES:${blk.id} latlngs 至少 2 点`)
    for (const pt of blk.latlngs) {
      assert.equal(Array.isArray(pt) && pt.length === 2, true, `KMT_BLOCKADES:${blk.id} 航点格式非法`)
      assertLatLng(pt[0], pt[1], `KMT_BLOCKADES:${blk.id}`)
    }
  }
  for (const unit of KMT_UNITS) {
    assertLatLng(unit.lat, unit.lng, `KMT_UNITS:${unit.id}`)
    assertNonEmptyString(unit.short, `KMT_UNITS:${unit.id}.short`)
  }
  for (const crisis of JAPAN_CRISES) {
    assertLatLng(crisis.lat, crisis.lng, `JAPAN_CRISES:${crisis.id}`)
  }
})

// ===== 兵力 =====

test('STRENGTH anchors align with armies and are ordered by date', () => {
  assert.deepEqual(
    Object.keys(STRENGTH).sort(),
    [...ARMY_KEYS].sort(),
    'STRENGTH 的部队键应与 ARMIES 一致',
  )
  for (const [key, series] of Object.entries(STRENGTH)) {
    assert.equal(Array.isArray(series) && series.length >= 2, true, `STRENGTH.${key} 至少 2 个锚点`)
    let prevDate = null
    for (const anchor of series) {
      assert.equal(Array.isArray(anchor) && anchor.length === 2, true, `STRENGTH.${key} 锚点应为 [date, count]`)
      const [date, count] = anchor
      assertValidDate(date, `STRENGTH.${key}.date`)
      assert.equal(Number.isFinite(count) && count > 0, true, `STRENGTH.${key} 兵力应为正数：${count}`)
      if (prevDate !== null) {
        assert.ok(parseDate(prevDate) <= parseDate(date), `STRENGTH.${key} 锚点日期未升序：${prevDate} → ${date}`)
      }
      prevDate = date
    }
  }
})

test('STRENGTH_TOTAL is consistent with anchors and strengthAt', () => {
  const entries = Object.values(STRENGTH)
  const startSum = entries.reduce((sum, series) => sum + series[0][1], 0)
  const endSum = entries.reduce((sum, series) => sum + series.at(-1)[1], 0)

  const expectedStart = Number(STRENGTH_TOTAL.start.match(/(\d+(?:\.\d+)?)\s*万/)?.[1])
  const expectedEnd = Number(STRENGTH_TOTAL.end.match(/(\d+(?:\.\d+)?)\s*万/)?.[1])
  assert.equal(Number.isFinite(expectedStart), true, `STRENGTH_TOTAL.start 无法解析：${STRENGTH_TOTAL.start}`)
  assert.equal(Number.isFinite(expectedEnd), true, `STRENGTH_TOTAL.end 无法解析：${STRENGTH_TOTAL.end}`)
  assert.equal(strengthText(startSum), `${expectedStart.toFixed(1)}万`, '出发总兵力与 STRENGTH_TOTAL.start 不一致')
  assert.equal(strengthText(endSum), `${expectedEnd.toFixed(1)}万`, '到达总兵力与 STRENGTH_TOTAL.end 不一致')

  for (const [key, series] of Object.entries(STRENGTH)) {
    const [firstDate, firstCount] = series[0]
    const [lastDate, lastCount] = series.at(-1)
    assert.equal(strengthAt(key, parseDate(firstDate)), firstCount, `strengthAt(${key}) 首锚点不一致`)
    assert.equal(strengthAt(key, parseDate(lastDate)), lastCount, `strengthAt(${key}) 末锚点不一致`)
    assert.equal(strengthAt(key, parseDate(firstDate) - 1), null, `strengthAt(${key}) 出发前应为 null`)
  }
  assert.equal(strengthAt('__missing__', parseDate(DEPARTURE_DATE)), null, '未知部队应返回 null')
})

// ===== 路线 =====

test('army routes have non-decreasing valid waypoint dates', () => {
  const keys = ARMIES.map((a) => a.key)
  assert.equal(new Set(keys).size, keys.length, 'ARMIES key 存在重复')
  for (const army of ARMIES) {
    assert.equal(Array.isArray(army.route) && army.route.length >= 2, true, `${army.key} 路线至少 2 个航点`)
    let prevDate = null
    for (const [i, wp] of army.route.entries()) {
      assertValidDate(wp.date, `${army.key} route[${i}].date`)
      if (wp.label !== undefined) assertNonEmptyString(wp.label, `${army.key} route[${i}].label`)
      if (prevDate !== null) {
        assert.ok(
          parseDate(prevDate) <= parseDate(wp.date),
          `${army.key} 航点日期倒序：${prevDate} → ${wp.date}`,
        )
      }
      prevDate = wp.date
    }
  }
})

test('army route coordinates are within plausible bounds', () => {
  for (const army of ARMIES) {
    for (const [i, wp] of army.route.entries()) {
      assertLatLng(wp.lat, wp.lng, `${army.key} route[${i}]`)
    }
  }
})

// ===== i18n =====

test('zhCN and en dictionaries have identical key sets and non-empty values', () => {
  const zhKeys = Object.keys(zhCN)
  const enKeys = Object.keys(en)
  assert.equal(zhKeys.length > 0, true, 'zhCN 词典不应为空')
  assert.deepEqual([...zhKeys].sort(), [...enKeys].sort(), 'zhCN 与 en 键集合不一致')
  for (const dict of [zhCN, en]) {
    for (const [key, value] of Object.entries(dict)) {
      if (Array.isArray(value)) {
        assert.equal(value.length > 0, true, `i18n ${key} 数组不应为空`)
        for (const item of value) assertNonEmptyString(item, `i18n ${key}[]`)
      } else {
        assertNonEmptyString(value, `i18n ${key}`)
      }
    }
  }
})

// ===== 精神印记 / 诗词 / 阶段 / 江河 =====

test('STORIES have unique ids, valid windows ending at march end and valid coordinates', () => {
  const ids = STORIES.map((s) => s.id)
  assert.equal(new Set(ids).size, ids.length, 'STORIES id 存在重复')
  for (const story of STORIES) {
    const label = `STORY:${story.id}`
    assertNonEmptyString(story.id, label)
    assertNonEmptyString(story.name, `${label}.name`)
    assertNonEmptyString(story.dateLabel, `${label}.dateLabel`)
    assertNonEmptyString(story.desc, `${label}.desc`)
    assertWindow(story, label)
    assert.equal(story.to, '1936-10-31', `${label}.to 应固定为 1936-10-31`)
    assertLatLng(story.lat, story.lng, label)
  }
})

test('QUOTES windows are ordered, non-overlapping and have complete fields', () => {
  for (const [i, quote] of QUOTES.entries()) {
    assertWindow(quote, `QUOTES[${i}]`)
    assertNonEmptyString(quote.text, `QUOTES[${i}].text`)
    assertNonEmptyString(quote.note, `QUOTES[${i}].note`)
    if (i === 0) continue
    const prev = QUOTES[i - 1]
    assert.ok(
      parseDate(prev.from) <= parseDate(quote.from),
      `QUOTES 未按 from 升序：${prev.from} → ${quote.from}`,
    )
    assert.equal(windowsOverlap(prev, quote), false, `QUOTES 时间窗重叠：${prev.from}~${prev.to} 与 ${quote.from}~${quote.to}`)
  }
})

test('PHASES windows are contiguous, non-overlapping and cover the march', () => {
  assert.equal(PHASES.length > 0, true, 'PHASES 不应为空')
  for (const [i, phase] of PHASES.entries()) {
    assertNonEmptyString(phase.text, `PHASES[${i}].text`)
  }
  assertContiguous(PHASES, 'PHASES')
  assert.ok(
    parseDate(PHASES[0].from) <= parseDate(DEPARTURE_DATE),
    `PHASES 起始应不晚于出发日 ${DEPARTURE_DATE}`,
  )
  const lastEventDate = EVENTS.at(-1).date
  assert.ok(
    endOfDay(PHASES.at(-1).to) >= parseDate(lastEventDate),
    `PHASES 结束应不早于最后事件日期 ${lastEventDate}`,
  )
})

test('RIVERS have unique names, simplified point counts and valid coordinates', () => {
  const names = RIVERS.map((r) => r.name)
  assert.equal(new Set(names).size, names.length, 'RIVERS name 存在重复')
  for (const river of RIVERS) {
    assertNonEmptyString(river.name, 'RIVERS.name')
    assert.equal(Array.isArray(river.pts), true, `${river.name}.pts 应为数组`)
    assert.ok(
      river.pts.length >= 5 && river.pts.length <= 16,
      `${river.name}.pts 点数应在 5—16：${river.pts.length}`,
    )
    for (const pt of river.pts) {
      assert.equal(Array.isArray(pt) && pt.length === 2, true, `${river.name} 航点格式非法`)
      assertLatLng(pt[0], pt[1], `RIVERS:${river.name}`)
    }
  }
})

// ===== 天气叙事 =====

test('WEATHER_NODES reference existing events, cover event dates and use known kinds', () => {
  const ids = WEATHER_NODES.map((w) => w.id)
  assert.equal(new Set(ids).size, ids.length, 'WEATHER_NODES id 存在重复')
  const eventById = new Map(EVENTS.map((e) => [e.id, e]))
  for (const node of WEATHER_NODES) {
    const label = `WEATHER_NODE:${node.id}`
    assertNonEmptyString(node.id, label)
    assertNonEmptyString(node.name, `${label}.name`)
    assertNonEmptyString(node.desc, `${label}.desc`)
    assert.equal(Object.hasOwn(WEATHER_KINDS, node.kind), true, `${label} kind 非法：${node.kind}`)
    assertWindow(node, label)
    const ev = eventById.get(node.event)
    assert.ok(ev, `${label} 引用不存在事件：${node.event}`)
    assert.equal(
      inWindow(node.from, node.to, parseDate(ev.date)),
      true,
      `${label} 时间窗未覆盖锚定事件 ${ev.id} 日期 ${ev.date}`,
    )
  }
})

test('WEATHER_NODES of different kinds do not overlap', () => {
  for (let i = 0; i < WEATHER_NODES.length; i++) {
    for (let j = i + 1; j < WEATHER_NODES.length; j++) {
      const a = WEATHER_NODES[i]
      const b = WEATHER_NODES[j]
      if (a.kind === b.kind) continue
      assert.equal(
        windowsOverlap(a, b),
        false,
        `不同天气类型的节点时间窗重叠：${a.id}(${a.kind}) 与 ${b.id}(${b.kind})`,
      )
    }
  }
})

test('SEASONS are contiguous, non-overlapping and use known tones', () => {
  assert.equal(SEASONS.length > 0, true, 'SEASONS 不应为空')
  for (const [i, season] of SEASONS.entries()) {
    assertNonEmptyString(season.name, `SEASONS[${i}].name`)
    assertNonEmptyString(season.desc, `SEASONS[${i}].desc`)
    assert.equal(Object.hasOwn(SEASON_TONES, season.tone), true, `SEASONS[${i}] tone 非法：${season.tone}`)
  }
  assertContiguous(SEASONS, 'SEASONS')
  assert.ok(
    parseDate(SEASONS[0].from) <= parseDate(DEPARTURE_DATE),
    `SEASONS 起始应不晚于出发日 ${DEPARTURE_DATE}`,
  )
  const lastEventDate = EVENTS.at(-1).date
  assert.ok(
    endOfDay(SEASONS.at(-1).to) >= parseDate(lastEventDate),
    `SEASONS 结束应不早于最后事件日期 ${lastEventDate}`,
  )
})

test('SNOW_CAPS have unique ids and valid geometry', () => {
  const ids = SNOW_CAPS.map((s) => s.id)
  assert.equal(new Set(ids).size, ids.length, 'SNOW_CAPS id 存在重复')
  for (const cap of SNOW_CAPS) {
    assertNonEmptyString(cap.id, 'SNOW_CAPS.id')
    assertNonEmptyString(cap.name, `SNOW_CAPS:${cap.id}.name`)
    assertLatLng(cap.lat, cap.lng, `SNOW_CAPS:${cap.id}`)
    assert.equal(Number.isFinite(cap.radius) && cap.radius > 0, true, `SNOW_CAPS:${cap.id} radius 非法`)
  }
})
