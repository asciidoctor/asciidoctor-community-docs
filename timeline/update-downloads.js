'use strict'

// Refreshes timeline/gem-downloads.json, the total number of downloads of the asciidoctor gem
// over time, which is drawn in the background of the timeline.
//
// Usage: node timeline/update-downloads.js
//
// The history comes from bestgems.org, which records the daily totals reported by rubygems.org.
// Only the first day of each quarter and the latest day are kept.

const fs = require('node:fs')
const path = require('node:path')

const GEM = 'asciidoctor'
const SOURCE = `https://bestgems.org/api/v1/gems/${GEM}/total_downloads.json`
const output = path.join(__dirname, 'gem-downloads.json')

;(async () => {
  const response = await fetch(SOURCE)
  if (!response.ok) throw new Error(`${SOURCE} responded with ${response.status}`)
  const days = (await response.json()).sort((a, b) => a.date.localeCompare(b.date))
  if (!days.length) throw new Error(`${SOURCE} returned no data`)
  const points = []
  let quarter
  for (const day of days) {
    const key = `${day.date.slice(0, 4)}-${Math.floor((+day.date.slice(5, 7) - 1) / 3)}`
    if (key !== quarter) {
      quarter = key
      points.push([day.date, day.total_downloads])
    }
  }
  const latest = days[days.length - 1]
  if (points[points.length - 1][0] !== latest.date) points.push([latest.date, latest.total_downloads])
  const lines = points.map((point) => `    ${JSON.stringify(point)}`).join(',\n')
  fs.writeFileSync(output, `{\n  "gem": "${GEM}",\n  "source": "${SOURCE}",\n  "points": [\n${lines}\n  ]\n}\n`)
  console.log(`${points.length} points, ${latest.total_downloads} downloads on ${latest.date} → ${path.relative(process.cwd(), output)}`)
})().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
