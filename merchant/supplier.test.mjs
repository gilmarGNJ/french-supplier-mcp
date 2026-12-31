// Run with Node 22 using `node --test supplier.test.mjs`.
// Provide all five fields. Use null for missing evidence and a civil date in 2027 or later.
// CONSISTENT means the merchant's site evidence agrees. No registry is consulted.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assess } from './supplier.mjs'

const row = Object.freeze({
  proposed: '68.20H', company: '68.20H', site: '52.10H',
  status: 'active', effectiveDate: '2027-01-02'
})

test('A company code alone cannot replace a different site code', () => {
  const expected = {
    request: row, result: { decision: 'REVIEW', reason: 'company_code_used_for_site' }
  }
  const reversed = Object.fromEntries(Object.entries(row).reverse())
  for (const input of [row, reversed, Object.assign(Object.create(null), row)]) {
    const report = assess(input)
    assert.deepEqual(report, expected)
    assert.notEqual(report.request, input)
    assert.equal(JSON.stringify(report), JSON.stringify(expected))
  }
})

test('Closed sites take priority, followed by missing evidence and site comparisons', () => {
  for (const [changes, decision, reason] of [
    [{ status: 'closed', site: row.proposed }, 'REVIEW', 'establishment_closed'],
    [{ status: 'closed', site: null, company: null }, 'REVIEW', 'establishment_closed'],
    [{ site: null }, 'UNKNOWN', 'no_explicit_site_naf25'],
    [{ site: null, company: null }, 'UNKNOWN', 'no_explicit_site_naf25'],
    [{ proposed: row.site }, 'CONSISTENT', 'explicit_site_evidence'],
    [{ company: null, proposed: row.site }, 'CONSISTENT', 'explicit_site_evidence'],
    [{ site: row.company }, 'CONSISTENT', 'explicit_site_evidence'],
    [{ company: null }, 'REVIEW', 'site_code_mismatch'],
    [{ proposed: '62.10Y' }, 'REVIEW', 'site_code_mismatch']
  ]) {
    assert.deepEqual(assess({ ...row, ...changes }).result, { decision, reason })
  }
})

function reject(input) {
  assert.throws(() => assess(input), { name: 'RangeError', message: 'Invalid establishment update' })
}

test('Only complete plain rows are accepted. Extra data is never echoed', () => {
  for (const input of [
    null, undefined, [], [row], 0, 'row', {}, { ...row, extra: 'unexpected' },
    Object.create(row), { ...row, [Symbol()]: true },
    Object.defineProperty({ ...row }, 'extra', { value: true }),
    { ...row, get company() { throw new Error('must not read accessors') } }
  ]) reject(input)
  for (const field of Object.keys(row)) {
    const copy = { ...row }
    delete copy[field]
    reject(copy)
    reject({ ...row, [field]: undefined })
  }
})

test('Code syntax and site status are strict, even when the site is closed', () => {
  for (const field of ['proposed', 'site', 'company']) {
    for (const code of ['', '00.00A', '6820H', '68.20h', '68.20H\n', ' 68.20H',
      '68.20', '68-20H', '68.201', 68.2, false, [row.proposed], {}]) {
      reject({ ...row, status: 'closed', [field]: code })
    }
  }
  reject({ ...row, proposed: null })
  for (const status of ['ACTIVE', 'Closed', 'active ', true, null, ['active']]) {
    reject({ ...row, status })
  }
})

test('The date is a Gregorian day without time, from 2027-01-01 inclusive', () => {
  for (const effectiveDate of ['2027-01-01', '2028-02-29', '2400-02-29', '9999-12-31']) {
    assert.equal(assess({ ...row, effectiveDate }).request.effectiveDate, effectiveDate)
  }
  for (const effectiveDate of [null, 20270101, '2026-12-31', '2027-02-29', '2100-02-29',
    '2027-04-31', '2027-00-01', '2027-01-00', '2027-13-01', '2027-1-2',
    '2027-01-01T00:00:00Z', '2027-01-01\n']) reject({ ...row, effectiveDate })
})
