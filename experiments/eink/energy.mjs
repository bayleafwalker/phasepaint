// A day of energy from the real schedule and the figures below. Nothing here was
// measured on hardware. node energy.mjs
import {open} from './plan.mjs'
import {panels} from './panels.mjs'

const path = new URL('../living/ferry/last-ferry.qfp.gz', import.meta.url)
const day = Date.UTC(2027,0,3)/1000
const volts = 3.3
const panelWatts = {mono:0.0264, spectra6:0.070}   // datasheet: 26.4 mW typ; < 70 mW typ
const awakeAmps = 0.028, sleepAmps = 5e-6          // datasheet: ESP32-C3 160 MHz running; deep sleep
const awakeSeconds = 1                             // estimated: boot, render, send, per wake
const batteryJoules = 2.0*3.7*3600                 // estimated: a 2000 mAh cell, no losses

for (const name of ['mono','spectra6']) for (const interval of [180,900,3600]) {
  const plan = await open(path, {...panels[name], interval})
  let wakes = 0, full = 0
  for (const s of plan.schedule(day, day+86400)) { wakes++; if (s.full) full++ }
  const q = plan.panel
  const panel = panelWatts[name]*(full*q.fullSeconds+(wakes-full)*(q.partialSeconds ?? 0))
  const awake = wakes*awakeSeconds*awakeAmps*volts, sleep = (86400-wakes*awakeSeconds)*sleepAmps*volts
  const total = panel+awake+sleep
  console.log(`${name.padEnd(8)} every ${String(interval).padStart(4)} s: ${String(wakes).padStart(3)} refreshes (${String(full).padStart(3)} full); panel ${panel.toFixed(1)} J + awake ${awake.toFixed(1)} J + sleep ${sleep.toFixed(1)} J = ${total.toFixed(0)} J/day; ${Math.round(batteryJoules/total)} days`)
}
// EU product information sheet, QM43C: 74.0 W on (SDR), 0.5 W standby.
console.log(`43-inch LCD sign: ${(74*86400/1e6).toFixed(1)} MJ/day on all day (${(74*24/1000).toFixed(2)} kWh); ${(74*8760/1000).toFixed(0)} kWh/year`)
