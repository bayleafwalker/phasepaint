import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'

export function digest(source) {
  return createHash('sha256').update(JSON.stringify(source)).digest('hex')
}

const createProposals=`CREATE TABLE IF NOT EXISTS proposals (
  project TEXT, proposal TEXT, revision INTEGER, digest TEXT,
  source TEXT, details TEXT, decision TEXT, PRIMARY KEY(project,proposal))`

// A proposal must keep its ID when two copies of a project live in one store.
// Upgrade the original UUID-only key atomically with the first successful write.
function scopeProposals(db) {
  const columns=db.prepare('PRAGMA table_info(proposals)').all()
  if(columns.some(c=>c.name==='project'&&c.pk)) return
  db.exec(`ALTER TABLE proposals RENAME TO unscoped_proposals;
    ${createProposals};
    INSERT INTO proposals SELECT * FROM unscoped_proposals;
    DROP TABLE unscoped_proposals;`)
}

// Serialize compare-and-append across CLI processes. Never hold a transaction
// while waiting for Chromium or a client decision.
export function transaction(write,fn) {
  const home=process.env.PHASEPAINT_HOME || join(homedir(),'.phasepaint')
  mkdirSync(home,{recursive:true,mode:0o700})
  const db=new DatabaseSync(join(home,'studio.sqlite'))
  try {
    db.exec(`PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS versions (
        project TEXT, revision INTEGER, kind TEXT, digest TEXT, source TEXT, note TEXT,
        PRIMARY KEY(project,revision));
      ${createProposals};
      CREATE TABLE IF NOT EXISTS mask_jobs (
        project TEXT, job TEXT, record TEXT, PRIMARY KEY(project,job));
      CREATE TABLE IF NOT EXISTS materials (
        project TEXT, name TEXT, entry TEXT, PRIMARY KEY(project,name));
    `)
    db.exec(write?'BEGIN IMMEDIATE':'BEGIN')
    if(write) scopeProposals(db)
    const result=fn({
      read(project,revision) {
        const row=revision===undefined
          ? db.prepare('SELECT * FROM versions WHERE project=? ORDER BY revision DESC LIMIT 1').get(project)
          : db.prepare('SELECT * FROM versions WHERE project=? AND revision=?').get(project,revision)
        if(!row) throw Error('Unknown project or revision')
        const source=JSON.parse(row.source)
        if(digest(source)!==row.digest) throw Error('Stored revision digest mismatch')
        return {...row,source,note:JSON.parse(row.note)}
      },
      append(project,kind,revision,source,note) {
        const handle={project,kind,revision,digest:digest(source)}
        db.prepare('INSERT INTO versions VALUES (?,?,?,?,?,?)')
          .run(project,revision,kind,handle.digest,JSON.stringify(source),JSON.stringify(note))
        return handle
      },
      propose({project,revision,digest},source,details,proposal=randomUUID()) {
        db.prepare('INSERT INTO proposals VALUES (?,?,?,?,?,?,NULL)')
          .run(project,proposal,revision,digest,JSON.stringify(source),JSON.stringify(details))
        return proposal
      },
      proposal(project,id) {
        const row=db.prepare('SELECT * FROM proposals WHERE project=? AND proposal=?').get(project,id)
        if(!row) throw Error('Unknown proposal')
        const source=JSON.parse(row.source),details=JSON.parse(row.details)
        if(digest(source)!==details.candidateDigest) throw Error('Stored proposal digest mismatch')
        return {...row,source,details}
      },
      decide(project,id,decision) {
        db.prepare('UPDATE proposals SET decision=? WHERE project=? AND proposal=?').run(JSON.stringify(decision),project,id)
      },
      maskJob(project,id) {
        const row=db.prepare('SELECT record FROM mask_jobs WHERE project=? AND job=?').get(project,id)
        return row&&JSON.parse(row.record)
      },
      saveMaskJob(project,id,record) {
        db.prepare(`INSERT INTO mask_jobs (project,job,record) VALUES (?,?,?)
          ON CONFLICT(project,job) DO UPDATE SET record=excluded.record`).run(project,id,JSON.stringify(record))
      },
      saveMaterial(project,name,entry) {
        return db.prepare('INSERT INTO materials VALUES (?,?,?) ON CONFLICT(project,name) DO NOTHING')
          .run(project,name,JSON.stringify(entry)).changes===1
      },
      forgetMaterial(project,name) {
        return db.prepare('DELETE FROM materials WHERE project=? AND name=?').run(project,name).changes===1
      },
      materials() {
        return db.prepare('SELECT entry FROM materials ORDER BY project,name').all().map(row=>JSON.parse(row.entry))
      },
      material(project,name) {
        const row=db.prepare('SELECT entry FROM materials WHERE project=? AND name=?').get(project,name)
        return row&&JSON.parse(row.entry)
      },
      history(project,corpus=false) {
        const rows=table=>db.prepare('SELECT '+(corpus?'*':table==='versions'?'revision,digest,note':'proposal,revision,digest,details,decision')+
          ' FROM '+table+' WHERE project=? ORDER BY rowid').all(project).map(row=>{
            for(const key of ['source','note','details','decision']) if(row[key]) row[key]=JSON.parse(row[key])
            return row
          })
        return {versions:rows('versions'),proposals:rows('proposals')}
      }
    })
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}
