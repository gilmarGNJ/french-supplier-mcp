// Compare a proposed establishment update with evidence supplied by the merchant.
// Code syntax and consistency only. No classification lookup or CRM writes.
const fields = ['proposed', 'company', 'site', 'status', 'effectiveDate']

function invalid() {
  throw new RangeError('Invalid establishment update')
}

function readRow(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid()
  const proto = Object.getPrototypeOf(input)
  if (proto !== Object.prototype && proto !== null) invalid()
  if (Reflect.ownKeys(input).length !== fields.length) invalid()

  const row = {}
  for (const field of fields) {
    const property = Object.getOwnPropertyDescriptor(input, field)
    if (!property?.enumerable || !Object.hasOwn(property, 'value')) invalid()
    row[field] = property.value
  }
  return row
}

function isCode(value) {
  return typeof value === 'string' && value.length === 6 &&
    /^[0-9]{2}\.[0-9]{2}[A-Z]$/.test(value) && !value.startsWith('00')
}

// Use a civil date, independent of the host time zone and today's date.
function isEffectiveDate(value) {
  if (typeof value !== 'string' || value.length !== 10 ||
      !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (year < 2027 || month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day <= days[month - 1]
}

function compare({ proposed, company, site, status }) {
  if (status === 'closed') return { decision: 'REVIEW', reason: 'establishment_closed' }
  if (site === null) return { decision: 'UNKNOWN', reason: 'no_explicit_site_naf25' }
  if (site === proposed) return { decision: 'CONSISTENT', reason: 'explicit_site_evidence' }
  return {
    decision: 'REVIEW',
    reason: proposed === company ? 'company_code_used_for_site' : 'site_code_mismatch'
  }
}

export function assess(input) {
  const request = readRow(input)
  const { proposed, company, site, status, effectiveDate } = request
  if (!isCode(proposed) || (company !== null && !isCode(company)) ||
      (site !== null && !isCode(site)) || (status !== 'active' && status !== 'closed') ||
      !isEffectiveDate(effectiveDate)) invalid()
  return { request, result: compare(request) }
}
