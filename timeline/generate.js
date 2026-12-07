'use strict'

// Generates the timeline of the History page from a YAML file, as an interactive SVG and as an
// AsciiDoc description list (a partial included by the page).
//
// Usage: node timeline/generate.js [input.yml] [output.svg] [output.adoc]
//
// The SVG is self-contained (styles and script are embedded). It stays fully readable as a
// static image. When it is embedded with `image::history-timeline.svg[opts=interactive]`,
// events reveal their details on hover, focus or click, and the legend filters the lanes.

const fs = require('node:fs')
const path = require('node:path')
const YAML = require('yaml')

const ROOT = path.join(__dirname, '..')
const input = path.resolve(process.argv[2] || path.join(__dirname, 'history.yml'))
const output = path.resolve(process.argv[3] || path.join(ROOT, 'about/images/history-timeline.svg'))
const listOutput = path.resolve(process.argv[4] || path.join(ROOT, 'about/partials/history-timeline.adoc'))

// Layout (in SVG user units). The width matches the content column of docs.asciidoctor.org.
const WIDTH = 820
const DATE_X = 72 // right edge of the date column
const TRACK_X = 100 // center of the first track
const TRACK_GAP = 22
const LABEL_GAP = 24 // space between the last track and the labels
const PADDING_RIGHT = 12
const LEGEND_LINE_HEIGHT = 28
const YEAR_HEIGHT = 48
const GAP_HEIGHT = 34
const EVENT_HEIGHT = 28
const LINE_HEIGHT = 18
const TAIL_HEIGHT = 36
const TITLE_SIZE = 14
const POPULARITY_WIDTH = 140 // width of the popularity area at its maximum
// Fonts served by the UI of docs.asciidoctor.org. Anywhere else, the fallback fonts are used.
const FONT_BASE_URL = '/_/font'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function fail (message) {
  console.error(`${path.relative(process.cwd(), input)}: ${message}`)
  process.exit(1)
}

function esc (value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function round (n) {
  return Math.round(n * 10) / 10
}

// Rough estimate of the width of a text set in Roboto, good enough to wrap titles.
function textWidth (text, size, bold) {
  let em = 0
  for (const ch of text) {
    if (ch === ' ') em += 0.25
    else if (/[il.,:;'|!]/.test(ch)) em += 0.26
    else if (/[jtfrI()[\]-]/.test(ch)) em += 0.35
    else if (/[mw]/.test(ch)) em += 0.86
    else if (/[MW]/.test(ch)) em += 0.9
    else if (/[A-Z]/.test(ch)) em += 0.66
    else if (/[0-9]/.test(ch)) em += 0.57
    else em += 0.55
  }
  return em * size * (bold ? 1.04 : 1)
}

function wrap (text, size, bold, maxWidth) {
  const lines = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word
    if (line && textWidth(candidate, size, bold) > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)
  return lines
}

function load () {
  const data = YAML.parse(fs.readFileSync(input, 'utf8'))
  if (!Array.isArray(data.lanes) || !data.lanes.length) fail('at least one lane is required')
  if (!Array.isArray(data.events) || !data.events.length) fail('at least one event is required')
  const lanes = new Map()
  data.lanes.forEach((lane, index) => {
    if (!lane.id || !lane.name || !lane.color) fail(`lane #${index + 1} must define id, name and color`)
    if (lanes.has(lane.id)) fail(`duplicate lane id "${lane.id}"`)
    lanes.set(lane.id, { ...lane, index, x: TRACK_X + index * TRACK_GAP })
  })
  for (const lane of lanes.values()) {
    if (lane.from && !lanes.has(lane.from)) fail(`lane "${lane.id}" branches off from unknown lane "${lane.from}"`)
  }
  const events = data.events.map((event, index) => {
    const where = `event #${index + 1}${event.title ? ` (${event.title})` : ''}`
    if (!event.title) fail(`${where} has no title`)
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(event.date))
    if (!match || +match[2] < 1 || +match[2] > 12 || +match[3] < 1 || +match[3] > 31) {
      fail(`${where} must have a date formatted as YYYY-MM-DD`)
    }
    if (!lanes.has(event.lane)) fail(`${where} references unknown lane "${event.lane}"`)
    for (const link of event.links || []) {
      if (!link.label || !link.url) fail(`${where} has a link without label or url`)
    }
    return { ...event, date: match[0], year: +match[1], month: +match[2], day: +match[3], order: index }
  })
  events.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order)
  let popularity
  if (data.popularity) {
    if (!data.popularity.data) fail('popularity must reference a data file')
    const file = path.resolve(path.dirname(input), data.popularity.data)
    const points = JSON.parse(fs.readFileSync(file, 'utf8')).points
    if (!Array.isArray(points) || !points.length) fail(`${data.popularity.data} has no points`)
    points.sort((a, b) => a[0].localeCompare(b[0]))
    popularity = { ...data.popularity, points }
  }
  return { ...data, lanes, events, popularity }
}

function layout ({ lanes, events }, top) {
  const labelX = TRACK_X + (lanes.size - 1) * TRACK_GAP + LABEL_GAP
  const labelWidth = WIDTH - PADDING_RIGHT - labelX
  const rows = []
  let y = top
  let year
  for (const event of events) {
    if (event.year !== year) {
      if (year !== undefined && event.year - year > 1) {
        const label = event.year - year === 2 ? `${year + 1}` : `${year + 1}–${event.year - 1}`
        rows.push({ type: 'gap', label, y, height: GAP_HEIGHT })
        y += GAP_HEIGHT
      }
      rows.push({ type: 'year', year: event.year, y, height: YEAR_HEIGHT })
      y += YEAR_HEIGHT
      year = event.year
    }
    const lines = wrap(event.title, TITLE_SIZE, event.highlight, labelWidth)
    const height = EVENT_HEIGHT + (lines.length - 1) * LINE_HEIGHT
    const lane = lanes.get(event.lane)
    const row = { type: 'event', event, lane, lines, y, height, cy: y + EVENT_HEIGHT / 2 }
    if (lane.startY === undefined) {
      lane.startY = row.cy
      lane.startDate = event.date
    }
    rows.push(row)
    y += height
  }
  for (const lane of lanes.values()) {
    if (lane.startY === undefined) fail(`lane "${lane.id}" has no event`)
    if (lane.from && lanes.get(lane.from).startDate > lane.startDate) {
      fail(`lane "${lane.id}" starts before "${lane.from}", the lane it branches off from`)
    }
  }
  return { rows, labelX, labelWidth, height: y + TAIL_HEIGHT }
}

function renderLegend (lanes) {
  const out = []
  let x = 0.5
  let y = 0.5
  for (const lane of lanes.values()) {
    const width = 24 + textWidth(lane.name, 12.5, true) + 10
    if (x > 1 && x + width > WIDTH) {
      x = 0.5
      y += LEGEND_LINE_HEIGHT
    }
    out.push(
      `<g class="chip" data-lane="${esc(lane.id)}" style="--lane:${esc(lane.color)}" role="button" tabindex="0" aria-pressed="false" aria-label="${esc(`Highlight ${lane.name}`)}">` +
      `<rect x="${round(x)}" y="${y}" width="${round(width)}" height="22" rx="11"/>` +
      `<circle cx="${round(x + 12)}" cy="${y + 11}" r="4.5"/>` +
      `<text x="${round(x + 22)}" y="${y + 15.3}">${esc(lane.name)}</text></g>`
    )
    x += width + 5
  }
  return { markup: out.join('\n'), height: y + LEGEND_LINE_HEIGHT }
}

// Value of a series of [date, value] points at the given date (linear interpolation, 0 before the first point).
function valueAt (points, date) {
  if (date < points[0][0]) return 0
  const next = points.findIndex((point) => point[0] > date)
  if (next === -1) return points[points.length - 1][1]
  const [d0, v0] = points[next - 1]
  const [d1, v1] = points[next]
  return v0 + ((Date.parse(date) - Date.parse(d0)) / (Date.parse(d1) - Date.parse(d0))) * (v1 - v0)
}

function formatCount (value) {
  if (value >= 1e6) return `${round(value / 1e6)} M`
  if (value >= 1e3) return `${round(value / 1e3)} k`
  return String(value)
}

// Area that grows from the right edge as the value of the series (e.g. downloads) increases over time.
// The vertical axis follows the events, not a linear time scale, so only the trend is meaningful.
function renderPopularity (popularity, rows, height) {
  if (!popularity) return ''
  const samples = rows
    .filter((row) => row.type === 'event')
    .map((row) => ({ y: row.cy, value: valueAt(popularity.points, row.event.date) }))
  const max = Math.max(...samples.map((sample) => sample.value))
  if (!max) return ''
  const x = (value) => round(WIDTH - (value / max) * POPULARITY_WIDTH)
  const first = samples.findIndex((sample) => sample.value > 0)
  const visible = samples.slice(Math.max(first - 1, 0))
  const curve = visible.map((sample) => `${x(sample.value)} ${sample.y}`).join('L')
  const lastX = x(visible[visible.length - 1].value)
  const out = [
    `<path class="area" d="M${WIDTH} ${visible[0].y}L${curve}V${height}H${WIDTH}Z"/>`,
    `<path class="curve" d="M${curve}V${height}"/>`,
  ]
  for (const milestone of popularity.milestones || []) {
    const i = samples.findIndex((sample) => sample.value >= milestone)
    if (i < 1) continue
    const [a, b] = [samples[i - 1], samples[i]]
    const y = round(a.y + ((milestone - a.value) / (b.value - a.value)) * (b.y - a.y))
    out.push(`<circle cx="${x(milestone)}" cy="${y}" r="2.5"/><text x="${x(milestone) - 6}" y="${y + 3.5}">${formatCount(milestone)}</text>`)
  }
  const caption = popularity.label ? `\n<text class="popularity-caption" x="${WIDTH - 4}" y="${height - 8}">${esc(popularity.label)}</text>` : ''
  return `<g class="popularity" mask="url(#tail)" data-x="${lastX}">\n${out.join('\n')}\n</g>${caption}`
}

function renderTracks (lanes, rows, height) {
  const gaps = rows.filter((row) => row.type === 'gap')
  const out = []
  for (const lane of lanes.values()) {
    const parts = []
    if (lane.from) {
      const fromX = lanes.get(lane.from).x
      const y = lane.startY
      parts.push(`<path class="branch" d="M${fromX} ${round(y - 24)}C${fromX} ${round(y - 8)} ${lane.x} ${round(y - 18)} ${lane.x} ${y}"/>`)
    }
    // Solid line, interrupted by a dashed segment wherever years without events are skipped.
    let y = lane.startY
    for (const gap of gaps) {
      if (gap.y < y) continue
      parts.push(`<path d="M${lane.x} ${y}V${gap.y + 5}"/>`)
      parts.push(`<path class="skipped" d="M${lane.x} ${gap.y + 5}V${gap.y + gap.height - 5}"/>`)
      y = gap.y + gap.height - 5
    }
    parts.push(`<path d="M${lane.x} ${y}V${height}"/>`)
    out.push(`<g class="track" data-lane="${esc(lane.id)}" style="--lane:${esc(lane.color)}">${parts.join('')}</g>`)
  }
  return out.join('\n')
}

function renderRows (rows, labelX) {
  const out = []
  for (const row of rows) {
    if (row.type === 'year') {
      const y = row.y + row.height - 14
      out.push(`<g class="year"><path d="M0 ${y + 7.5}H${WIDTH}"/><text x="${DATE_X}" y="${y}">${row.year}</text></g>`)
    } else if (row.type === 'gap') {
      out.push(`<text class="gap" x="${DATE_X}" y="${row.y + row.height / 2 + 4}">${esc(row.label)}</text>`)
    }
  }
  rows.filter((row) => row.type === 'event').forEach((row, index) => {
    const { event, lane, cy } = row
    const date = `${MONTHS[event.month - 1].slice(0, 3)} ${String(event.day).padStart(2, '0')}`
    const dot = event.highlight
      ? `<circle class="dot" cx="${lane.x}" cy="${cy}" r="6.5"/>`
      : `<circle class="dot" cx="${lane.x}" cy="${cy}" r="4.2"/>`
    const tspans = row.lines
      .map((line, i) => `<tspan x="${labelX}" ${i ? `dy="${LINE_HEIGHT}"` : `y="${cy + 5}"`}>${esc(line)}</tspan>`)
      .join('')
    out.push(
      `<g class="event${event.highlight ? ' highlight' : ''}" id="e${index}" data-lane="${esc(lane.id)}" data-y="${row.y}" data-h="${row.height}" style="--lane:${esc(lane.color)}" tabindex="0" role="listitem">` +
      `<rect class="hit" x="0" y="${row.y + 1}" width="${WIDTH}" height="${row.height - 2}" rx="5"/>` +
      `<path class="link" d="M${lane.x + 10} ${cy}H${labelX - 8}"/>` +
      dot +
      `<text class="date" x="${DATE_X}" y="${cy + 4}">${date}</text>` +
      `<text class="title">${tspans}</text></g>`
    )
  })
  return out.join('\n')
}

function style () {
  const face = (family, weight, file) =>
    `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;src:local("${family}"),url(${FONT_BASE_URL}/${file}) format("woff2")}`
  return `
${face('Roboto', 400, 'roboto-latin-400-normal.woff2')}
${face('Roboto', 500, 'roboto-latin-500-normal.woff2')}
${face('Roboto Mono', 400, 'roboto-mono-latin-400-normal.woff2')}
${face('Comfortaa', 400, 'comfortaa-latin-400-normal.woff2')}
svg{--carmine:#e40046;--charcoal:#191919;--text:#24262b;--muted:#5d5d5d;--rule:#e1e1e1;--panel:#fafafa;font-family:Roboto,"Helvetica Neue",Arial,sans-serif;font-size:${TITLE_SIZE}px;fill:var(--text)}
.chip{cursor:pointer;outline:none}
.chip rect{fill:#fff;stroke:var(--rule)}
.chip circle{fill:var(--lane)}
.chip text{font-size:12.5px;font-weight:500;fill:var(--muted)}
.chip:hover rect,.chip:focus-visible rect{stroke:var(--lane)}
.chip.on rect{fill:var(--lane);stroke:var(--lane)}
.chip.on text,.chip.on circle{fill:#fff}
.year path{stroke:var(--rule);fill:none}
.year text{font-family:Comfortaa,Roboto,sans-serif;font-size:21px;fill:var(--charcoal);text-anchor:end;paint-order:stroke;stroke:#fff;stroke-width:5px;stroke-linejoin:round}
.gap{font-family:"Roboto Mono",ui-monospace,Menlo,Consolas,monospace;font-size:10.5px;fill:#8e8e8e;text-anchor:end}
.popularity .area{fill:var(--carmine);fill-opacity:.07}
.popularity .curve{fill:none;stroke:var(--carmine);stroke-opacity:.4}
.popularity circle{fill:#fff;stroke:var(--carmine)}
.popularity text,.popularity-caption{font-family:"Roboto Mono",ui-monospace,Menlo,Consolas,monospace;font-size:10px;fill:var(--carmine);text-anchor:end}
.track path{fill:none;stroke:var(--lane);stroke-width:2.5;stroke-linecap:round}
.track .skipped{stroke-dasharray:.1 6}
.event{outline:none;cursor:default}
.event .hit{fill:transparent}
.event .link{stroke:var(--lane);stroke-opacity:.22;fill:none}
.event .dot{fill:#fff;stroke:var(--lane);stroke-width:2.5}
.event.highlight .dot{fill:var(--lane);stroke:#fff;stroke-width:2}
.event .date{font-family:"Roboto Mono",ui-monospace,Menlo,Consolas,monospace;font-size:11px;fill:#8e8e8e;text-anchor:end}
.event.highlight .title{font-weight:500;fill:var(--charcoal)}
.event:hover .hit,.event:focus-visible .hit,.event.active .hit{fill:rgba(25,25,25,.035)}
.event:hover .link,.event:focus-visible .link,.event.active .link{stroke-opacity:.7}
.event:hover .date,.event:focus-visible .date,.event.active .date{fill:var(--muted)}
.event:focus-visible .hit{stroke:var(--lane);stroke-opacity:.6}
.interactive .event{cursor:pointer}
.track,.event{transition:opacity .15s}
.filtering .track:not(.on),.filtering .event:not(.on){opacity:.14}
.card{pointer-events:none;overflow:visible}
.card[hidden]{display:none}
.card div.body{pointer-events:auto;box-sizing:border-box;margin:0;padding:10px 14px 12px;background:#fff;border:1px solid var(--rule);border-left:3px solid var(--lane);border-radius:4px;box-shadow:0 4px 14px rgba(25,25,25,.14);font:13px/1.5 Roboto,"Helvetica Neue",Arial,sans-serif;color:#24262b}
.card .meta{margin:0;font:11px/1.4 "Roboto Mono",ui-monospace,Menlo,Consolas,monospace;color:#5d5d5d}
.card .meta b{font-weight:400;color:var(--lane)}
.card h3{margin:2px 0 0;font-size:14px;font-weight:500;color:#191919}
.card p{margin:6px 0 0}
.card .by{color:#5d5d5d}
.card ul{margin:8px 0 0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:4px 14px}
.card a{color:#e40046;text-decoration:none}
.card a:hover,.card a:focus{text-decoration:underline}
.card a::after{content:" ↗";font-size:11px}
@media (prefers-reduced-motion:reduce){.track,.event{transition:none}}
`.trim()
}

// Runs in the browser, inside the SVG document.
function script () {
  const XHTML = 'http://www.w3.org/1999/xhtml'
  const svg = document.documentElement
  const data = JSON.parse(document.getElementById('timeline-data').textContent)
  const card = document.getElementById('card')
  const body = card.firstElementChild
  const events = Array.from(document.querySelectorAll('.event'))
  const chips = Array.from(document.querySelectorAll('.chip'))
  const filterable = Array.from(document.querySelectorAll('.track, .event, .chip'))
  let current = null
  let pinned = false
  let timer

  svg.classList.add('interactive')

  function el (name, text, parent) {
    const node = document.createElementNS(XHTML, name)
    if (text) node.textContent = text
    if (parent) parent.appendChild(node)
    return node
  }

  function show (target) {
    clearTimeout(timer)
    if (current === target) return
    if (current) current.classList.remove('active')
    current = target
    target.classList.add('active')
    const event = data.events[+target.id.slice(1)]
    body.textContent = ''
    const meta = el('p', '', body)
    meta.className = 'meta'
    meta.appendChild(document.createTextNode(event.date + ' · '))
    el('b', event.lane, meta)
    el('h3', event.title, body)
    if (event.description) el('p', event.description, body)
    if (event.by) el('p', 'By ' + event.by, body).className = 'by'
    if (event.links.length) {
      const list = el('ul', '', body)
      event.links.forEach(function (link) {
        const a = el('a', link.label, el('li', '', list))
        a.setAttribute('href', link.url)
        a.setAttribute('target', '_blank')
        a.setAttribute('rel', 'noopener')
      })
    }
    card.style.setProperty('--lane', target.style.getPropertyValue('--lane'))
    card.setAttribute('height', 400)
    card.removeAttribute('hidden')
    // Place the card under the event, or above it when there is not enough room.
    const scale = svg.getScreenCTM().a || 1
    const height = body.getBoundingClientRect().height / scale
    const top = +target.dataset.y
    const below = top + +target.dataset.h
    const total = svg.viewBox.baseVal.height
    card.setAttribute('height', Math.ceil(height) + 2)
    card.setAttribute('y', below + height + 8 > total ? top - height : below)
  }

  function hide () {
    clearTimeout(timer)
    if (current) current.classList.remove('active')
    current = null
    pinned = false
    card.setAttribute('hidden', '')
  }

  function hideSoon () {
    clearTimeout(timer)
    if (!pinned) timer = setTimeout(hide, 180)
  }

  events.forEach(function (target) {
    target.addEventListener('mouseenter', function () { if (!pinned) show(target) })
    target.addEventListener('mouseleave', hideSoon)
    target.addEventListener('focus', function () { if (!pinned) show(target) })
    target.addEventListener('blur', hideSoon)
    target.addEventListener('click', function (e) {
      e.stopPropagation()
      if (pinned && current === target) return hide()
      pinned = false
      show(target)
      pinned = true
    })
    target.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      }
    })
  })
  card.addEventListener('mouseenter', function () { clearTimeout(timer) })
  card.addEventListener('mouseleave', hideSoon)
  card.addEventListener('focusin', function () { clearTimeout(timer) })
  card.addEventListener('click', function (e) { e.stopPropagation() })
  svg.addEventListener('click', hide)
  svg.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide() })

  // Legend: select one or more lanes to fade out the others.
  const selected = new Set()
  function toggle (chip) {
    const lane = chip.dataset.lane
    if (selected.has(lane)) selected.delete(lane)
    else selected.add(lane)
    svg.classList.toggle('filtering', selected.size > 0)
    filterable.forEach(function (node) { node.classList.toggle('on', selected.has(node.dataset.lane)) })
    chips.forEach(function (node) { node.setAttribute('aria-pressed', String(selected.has(node.dataset.lane))) })
  }
  chips.forEach(function (chip) {
    chip.addEventListener('click', function (e) {
      e.stopPropagation()
      toggle(chip)
    })
    chip.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        toggle(chip)
      }
    })
  })
}

function render (data) {
  const { lanes, events } = data
  const legend = renderLegend(lanes)
  const { rows, labelX, labelWidth, height } = layout(data, legend.height)
  const cardData = {
    events: events.map((event) => ({
      date: `${MONTHS[event.month - 1]} ${event.day}, ${event.year}`,
      lane: lanes.get(event.lane).name,
      title: event.title,
      description: event.description ? String(event.description).trim() : undefined,
      by: event.by,
      links: event.links || [],
    })),
  }
  const cdata = (text) => `<![CDATA[${text.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`
  const fadeY = round(1 - TAIL_HEIGHT / height)
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated by timeline/generate.js from timeline/${path.basename(input)}. Do not edit, run \`npm run timeline\` instead. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}" height="${height}" role="img" aria-labelledby="timeline-title timeline-desc">
<title id="timeline-title">${esc(data.title || 'Timeline')}</title>
<desc id="timeline-desc">${esc(String(data.description || '').trim())}</desc>
<style>${cdata(style())}</style>
<defs>
<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="${fadeY}" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
<mask id="tail" maskUnits="userSpaceOnUse" x="0" y="0" width="${WIDTH}" height="${height}"><rect width="${WIDTH}" height="${height}" fill="url(#fade)"/></mask>
</defs>
<g class="legend">
${legend.markup}
</g>
${renderPopularity(data.popularity, rows, height)}
<g class="tracks" mask="url(#tail)">
${renderTracks(lanes, rows, height)}
</g>
<g class="rows" role="list">
${renderRows(rows, labelX)}
</g>
<foreignObject id="card" class="card" x="${labelX - 6}" y="0" width="${Math.min(labelWidth + 6, 520)}" height="400" hidden=""><div xmlns="http://www.w3.org/1999/xhtml" class="body"></div></foreignObject>
<script type="application/json" id="timeline-data">${cdata(JSON.stringify(cardData))}</script>
<script>${cdata(`(${script.toString()})()`)}</script>
</svg>
`
}

// The title, description and link labels are written as is, so they are interpreted as AsciiDoc.
function renderList ({ events }) {
  const entries = events.map((event) => {
    const date = `${MONTHS[event.month - 1].slice(0, 3)} ${String(event.day).padStart(2, '0')}, ${event.year}`
    const lines = [`${date}:: ${event.title}${event.by ? ` by ${event.by}` : ''}`]
    if (event.description) lines.push(String(event.description).trim().replace(/\s*\n\s*/g, ' '))
    if (event.links && event.links.length) lines.push(event.links.map((link) => `${link.url}[${link.label}]`).join(', '))
    return lines.join(' +\n')
  })
  return [
    `// Generated by timeline/generate.js from timeline/${path.basename(input)}. Do not edit, run \`npm run timeline\` instead.`,
    '[horizontal,labelwidth=20%]',
    ...entries,
    '',
  ].join('\n')
}

const data = load()
for (const [file, content] of [[output, render(data)], [listOutput, renderList(data)]]) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
  console.log(`${data.events.length} events → ${path.relative(process.cwd(), file)}`)
}
