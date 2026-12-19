/**
 * @file 沙盘深链工具：解析/构造 `#/sandbox?date=YYYY-MM-DD&event=<eventId>&army=<armyKey>`
 *
 * 职责：纯函数解析/构造深链查询参数；不读数据仓库、不碰 DOM。
 * 合法性校验所需的事件 id / 部队 key / 时间域由调用方传入（`utils/` 不 import `mock/`）。
 * 非法 date/event/army 一律忽略（返回 null），不抛错。
 */
import { clamp, parseDate } from './geo.js'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * 时间戳 → 东八区 `YYYY-MM-DD`（与 `parseDate` 同一时区口径）
 * @param {number} ms 时间戳
 * @returns {string} 日期串；非法时间戳返回空串
 */
export function formatDateParam(ms) {
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms + 8 * 3600 * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * 日期参数是否为真实存在的 `YYYY-MM-DD`（拒绝 2 月 30 日这类会被 Date 进位的值）
 * @param {string} s 日期串
 * @returns {boolean}
 */
export function isValidDateParam(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const t = parseDate(s)
  return Number.isFinite(t) && formatDateParam(t) === s
}

function toSet(v) {
  if (v == null) return null
  if (v instanceof Set) return v
  if (Array.isArray(v)) return new Set(v)
  if (typeof v[Symbol.iterator] === 'function') return new Set(v)
  return null
}

/**
 * 解析深链查询参数
 *
 * @param {string} hash 当前 location.hash（也接受仅含 `?query` 的串）
 * @param {object} [opts]
 * @param {Iterable<string>} [opts.eventIds] 合法事件 id 集合；提供时不在集合内的 event 忽略
 * @param {Iterable<string>} [opts.armyKeys] 合法部队 key 集合；提供时不在集合内的 army 忽略
 * @param {{start:number, end:number}} [opts.range] 时间域（`T_START`/`T_END`）；
 *        date 按 seek 语义夹取到闭区间 [start, end]
 * @returns {{date: string|null, time: number|null, event: string|null, army: string|null}}
 */
export function parseDeepLink(hash, opts = {}) {
  const out = { date: null, time: null, event: null, army: null }
  if (typeof hash !== 'string') return out
  const qIdx = hash.indexOf('?')
  if (qIdx < 0) return out
  const params = new URLSearchParams(hash.slice(qIdx + 1))

  const rawDate = params.get('date')
  if (rawDate && isValidDateParam(rawDate)) {
    let time = parseDate(rawDate)
    const range = opts.range
    if (range && Number.isFinite(range.start) && Number.isFinite(range.end)) {
      time = clamp(time, range.start, range.end)
    }
    out.time = time
    out.date = formatDateParam(time)
  }

  const eventIds = toSet(opts.eventIds)
  const rawEvent = (params.get('event') || '').trim()
  if (rawEvent && (!eventIds || eventIds.has(rawEvent))) out.event = rawEvent

  const armyKeys = toSet(opts.armyKeys)
  const rawArmy = (params.get('army') || '').trim()
  if (rawArmy && (!armyKeys || armyKeys.has(rawArmy))) out.army = rawArmy

  return out
}

/**
 * 构造深链 hash（参数按 date → event → army 顺序，空参数不写入）
 *
 * @param {object} [params]
 * @param {string|number|null} [params.date] `YYYY-MM-DD` 或时间戳（按东八区格式化）
 * @param {string|null} [params.event] 事件 id
 * @param {string|null} [params.army] 部队 key
 * @returns {string} `#/sandbox` 或 `#/sandbox?date=...&event=...&army=...`
 */
export function buildDeepLink({ date, event, army } = {}) {
  const q = new URLSearchParams()
  if (typeof date === 'number') {
    const s = formatDateParam(date)
    if (s) q.set('date', s)
  } else if (typeof date === 'string' && isValidDateParam(date)) {
    q.set('date', date)
  }
  if (typeof event === 'string' && event.trim()) q.set('event', event.trim())
  if (typeof army === 'string' && army.trim()) q.set('army', army.trim())
  const qs = q.toString()
  return qs ? `#/sandbox?${qs}` : '#/sandbox'
}
