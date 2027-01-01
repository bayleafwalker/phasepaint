import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'

export function digest(source) {
  return createHash('sha256').update(JSON.stringify(source)).digest('hex')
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
      CREATE TABLE IF NOT EXISTS proposals (
        project TEXT, proposal TEXT PRIMARY KEY, revision INTEGER, digest TEXT,
        source TEXT, details TEXT, decision TEXT);
    `)
    db.exec(write?'BEGIN IMMEDIATE':'BEGIN')
    const result=fn({
      read(project,revision) {
        const row=revision===undefined
          ? db.prepare('SELECT * FROM versions WHERE project=? ORDER BY revision DESC LIMIT 1').get(project)
          : db.prepare('SELECT * FROM versions WHERE project=? AND revision=?').get(project,revision)
        if(!row) throw Error('Unknown project or revision')
        return {...row,source:JSON.parse(row.source),note:JSON.parse(row.note)}
      },
      append(project,kind,revision,source,note) {
        const handle={project,kind,revision,digest:digest(source)}
        db.prepare('INSERT INTO versions VALUES (?,?,?,?,?,?)')
          .run(project,revision,kind,handle.digest,JSON.stringify(source),JSON.stringify(note))
        return handle
      },
      propose({project,revision,digest},source,details) {
        const proposal=randomUUID()
        db.prepare('INSERT INTO proposals VALUES (?,?,?,?,?,?,NULL)')
          .run(project,proposal,revision,digest,JSON.stringify(source),JSON.stringify(details))
        return proposal
      },
      proposal(project,id) {
        const row=db.prepare('SELECT * FROM proposals WHERE project=? AND proposal=?').get(project,id)
        if(!row) throw Error('Unknown proposal')
        return {...row,source:JSON.parse(row.source),details:JSON.parse(row.details)}
      },
      decide(id,decision) {
        db.prepare('UPDATE proposals SET decision=? WHERE proposal=?').run(JSON.stringify(decision),id)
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
