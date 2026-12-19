import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseDeepLink,
  buildDeepLink,
  formatDateParam,
  isValidDateParam,
} from '../src/utils/deeplink.js'
import { parseDate } from '../src/utils/geo.js'

const RANGE = { start: parseDate('1934-10-01'), end: parseDate('1936-10-31') }
const OPTS = { eventIds: ['f1-yudu', 'f1-xiangjiang'], armyKeys: ['first', 'n25'], range: RANGE }

test('parseDeepLink extracts date, event and army from a full sandbox hash', () => {
  const link = parseDeepLink('#/sandbox?date=1935-05-25&event=f1-xiangjiang&army=first', OPTS)
  assert.equal(link.date, '1935-05-25')
  assert.equal(link.time, parseDate('1935-05-25'))
  assert.equal(link.event, 'f1-xiangjiang')
  assert.equal(link.army, 'first')
})

test('parseDeepLink returns empty defaults when there are no parameters', () => {
  assert.deepEqual(parseDeepLink('#/sandbox', OPTS), {
    date: null,
    time: null,
    event: null,
    army: null,
  })
  assert.deepEqual(parseDeepLink('', OPTS), {
    date: null,
    time: null,
    event: null,
    army: null,
  })
  assert.deepEqual(parseDeepLink(undefined, OPTS), {
    date: null,
    time: null,
    event: null,
    army: null,
  })
})

test('parseDeepLink ignores invalid date, event and army values', () => {
  const badDate = parseDeepLink('#/sandbox?date=1935-02-30&event=nope&army=second', OPTS)
  assert.equal(badDate.date, null)
  assert.equal(badDate.time, null)
  assert.equal(badDate.event, null)
  assert.equal(badDate.army, null)

  const junk = parseDeepLink('#/sandbox?date=not-a-date&event=&army=%20', OPTS)
  assert.deepEqual(junk, { date: null, time: null, event: null, army: null })
})

test('parseDeepLink clamps out-of-range dates to the seek domain', () => {
  const early = parseDeepLink('#/sandbox?date=1930-01-01', OPTS)
  assert.equal(early.date, '1934-10-01')
  assert.equal(early.time, RANGE.start)

  const late = parseDeepLink('#/sandbox?date=1940-12-31', OPTS)
  assert.equal(late.date, '1936-10-31')
  assert.equal(late.time, RANGE.end)
})

test('parseDeepLink accepts bare query strings and keeps valid params when another is invalid', () => {
  const link = parseDeepLink('?date=1935-01-15&event=missing&army=n25', OPTS)
  assert.equal(link.date, '1935-01-15')
  assert.equal(link.event, null)
  assert.equal(link.army, 'n25')
})

test('buildDeepLink constructs a sandbox hash with only present params', () => {
  assert.equal(buildDeepLink(), '#/sandbox')
  assert.equal(buildDeepLink({}), '#/sandbox')
  assert.equal(buildDeepLink({ date: '1935-05-25' }), '#/sandbox?date=1935-05-25')
  assert.equal(
    buildDeepLink({ date: '1935-05-25', event: 'f1-xiangjiang', army: 'first' }),
    '#/sandbox?date=1935-05-25&event=f1-xiangjiang&army=first',
  )
  assert.equal(
    buildDeepLink({ date: parseDate('1936-10-22'), event: '  f1-yudu  ', army: ' ' }),
    '#/sandbox?date=1936-10-22&event=f1-yudu',
  )
})

test('buildDeepLink drops invalid dates and round-trips through parseDeepLink', () => {
  assert.equal(buildDeepLink({ date: '1935-02-30' }), '#/sandbox')
  assert.equal(buildDeepLink({ date: Number.NaN }), '#/sandbox')

  const hash = buildDeepLink({ date: '1935-05-25', event: 'f1-yudu', army: 'n25' })
  assert.deepEqual(parseDeepLink(hash, OPTS), {
    date: '1935-05-25',
    time: parseDate('1935-05-25'),
    event: 'f1-yudu',
    army: 'n25',
  })
})

test('date helpers validate calendar dates in +08:00', () => {
  assert.equal(isValidDateParam('1935-05-25'), true)
  assert.equal(isValidDateParam('1935-02-30'), false)
  assert.equal(isValidDateParam('1935-5-25'), false)
  assert.equal(formatDateParam(parseDate('1935-05-25')), '1935-05-25')
  assert.equal(formatDateParam(Number.NaN), '')
})
