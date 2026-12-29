const camera = waterCamera(previous, editor, identity)
const dialog = $('cameraReview')
let proposals = [],
  cursor = 0
const issues = new WeakMap()
function issueFor(row) {
  if (!issues.has(row.target))
    issues.set(row.target, editor.apply([row.target]).rows[0].issue)
  return [issues.get(row.target), row.reason].filter(Boolean).join(' · ')
}
function showProposal() {
  const row = proposals[cursor],
    { original: s, best, target: t, src } = row
  const reason = issueFor(row)
  $('editNumber').textContent = cursor + 1 + ' / ' + proposals.length
  $('editMatch').textContent =
    s.name +
    ' · ' +
    s.op +
    ' · (' +
    s.x +
    ', ' +
    s.y +
    ') → (' +
    t.x +
    ', ' +
    t.y +
    ')'
  $('confidence').dataset.review = reason ? 'yes' : 'no'
  $('confidence').textContent =
    (reason || 'Distinct match') +
    (row.support ? ' · suggested by ' + row.support + ' nearby points' : '') +
    (src
      ? ' · patch error ' +
        best.error.toFixed(1) +
        ' · margin ' +
        best.gap.toFixed(1)
      : '') +
    (row.approved ? ' · accepted' : '')
  $('targetX').value = t.x
  $('targetY').value = t.y
  const fresh = camera.patch(t.x, t.y)
  const values = [...(src ?? []), ...fresh].filter((_, i) => i % 2 === 0)
  const low = Math.min(...values),
    high = Math.max(...values)
  const gain = Math.min(4, 255 / Math.max(1, high - low))
  function picture(id, data, dx, dy) {
    const ctx = $(id).getContext('2d')
    for (let i = 0; i < 289; i++) {
      const n = data
        ? Math.round(127.5 + (data[i * 2] - (low + high) / 2) * gain)
        : 24
      ctx.fillStyle = 'rgb(' + n + ' ' + n + ' ' + n + ')'
      ctx.fillRect((i % 17) * 10, Math.floor(i / 17) * 10, 10, 10)
    }
    if (!data) {
      ctx.fillStyle = '#ffda8b'
      ctx.fillText('No saved reference', 27, 87)
    } else if (Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
      ctx.fillStyle = '#102320'
      ctx.fillRect(0, 148, 170, 22)
      ctx.fillStyle = '#ffda8b'
      ctx.fillText('Brush outside this view', 23, 163)
    } else {
      ctx.strokeStyle = '#ffda8b'
      ctx.lineWidth = 2
      ctx.strokeRect(80 + dx * 10, 80 + dy * 10, 10, 10)
    }
  }
  picture('sourcePatch', src, s.x - row.anchor.x, s.y - row.anchor.y)
  picture('targetPatch', fresh, 0, 0)
  const left = proposals.filter(
    (entry) => !entry.approved && issueFor(entry),
  ).length
  $('pending').textContent = left
    ? left + ' uncertain. Accept each or keep original coordinates.'
    : 'Ready to apply. Undo restores the previous edits.'
  $('nextPending').disabled = !left
  $('transfer').disabled = !!left
  $('approve').disabled = row.approved
  $('prevEdit').disabled = cursor === 0
  $('nextEdit').disabled = cursor + 1 === proposals.length
}
async function stage(draft) {
  const review = camera.prepare(draft)
  if (review.same || !review.rows.length)
    return install(review.rows.map((r) => r.target))
  proposals = review.rows
  cursor = 0
  showProposal()
  dialog.showModal()
}
$('nextPending').onclick = () => {
  for (let i = 1; i <= proposals.length; i++) {
    const index = (cursor + i) % proposals.length
    if (!proposals[index].approved && issueFor(proposals[index])) {
      cursor = index
      showProposal()
      break
    }
  }
}
$('prevEdit').onclick = () => {
  cursor--
  showProposal()
}
$('nextEdit').onclick = () => {
  cursor++
  showProposal()
}
$('cancelTransfer').onclick = () => dialog.close()
$('resetMatch').onclick = () => {
  const row = proposals[cursor]
  row.target = { ...row.proposal }
  row.approved = false
  showProposal()
}
$('approve').onclick = () => {
  proposals[cursor].approved = true
  const next = proposals.findIndex(
    (entry) => !entry.approved && issueFor(entry),
  )
  if (next >= 0) cursor = next
  showProposal()
}
function adjust(x, y) {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    x >= w ||
    y < 0 ||
    y >= h
  ) {
    $('pending').textContent = 'Choose a point inside the painting.'
    return
  }
  const row = proposals[cursor]
  row.target = { ...row.target, x, y }
  row.approved = false
  showProposal()
}
$('targetX').max = w - 1
$('targetY').max = h - 1
$('adjust').onclick = () =>
  adjust($('targetX').valueAsNumber, $('targetY').valueAsNumber)
for (const [id, x, y] of [
  ['Left', -1, 0],
  ['Right', 1, 0],
  ['Up', 0, -1],
  ['Down', 0, 1],
]) {
  $('nudge' + id).onclick = () =>
    adjust(proposals[cursor].target.x + x, proposals[cursor].target.y + y)
}
for (const [id, fixed] of [
  ['transfer', false],
  ['fixedTransfer', true],
]) {
  $(id).onclick = () =>
    run(async () => {
      const chosen = proposals.map((r) =>
        fixed ? { ...r.original, anchor: r.anchor } : r.target,
      )
      await install(chosen)
      dialog.close()
    })
}
