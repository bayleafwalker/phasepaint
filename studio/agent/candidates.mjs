// The project always comes from the outer request. A selector can safely
// travel with its bundle, including into a store with another project that
// happens to contain the same proposal IDs.
const version=({revision,digest})=>({revision,digest})
const proposed=p=>({...version(p),proposal:p.proposal,candidateDigest:p.details.candidateDigest})

export function summarizeHistory({versions,proposals}) {
  return {
    versions:versions.map(row=>({view:version(row),action:row.note.action??'create'})),
    proposals:proposals.map(p=>({view:proposed(p),intent:p.details.intent,decision:p.decision,
      verified:p.details.evidence?.verification?.ok}))
  }
}

// Resolve compact selectors inside the same read transaction as candidate
// zero. Only the private copy of the arguments receives expanded sources.
// For inline, unpersisted alternatives there is no view to reopen.
export function resolveCandidates(db,base,candidates) {
  const views=[version(base)]
  let saved=false
  for(const [i,input] of candidates.entries()) {
    if(input.version!==undefined||input.format!==undefined) {
      views.push(null)
      continue
    }
    saved=true
    const proposal=input.proposal&&db.proposal(base.project,input.proposal)
    const row=db.read(base.project,input.revision??proposal?.revision)
    if((proposal&&(proposal.revision!==row.revision||proposal.digest!==row.digest))||
        (input.digest!==undefined&&input.digest!==row.digest)||
        (input.candidateDigest!==undefined&&input.candidateDigest!==proposal.details.candidateDigest))
      throw Error('Stale candidate '+(i+1)+'. Read this project’s history again.')
    views.push(proposal?proposed(proposal):version(row))
    candidates[i]=proposal?proposal.source:row.source
  }
  return saved?views:undefined
}
