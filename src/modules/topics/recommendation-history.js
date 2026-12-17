import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { pluginHome, writeFileAtomic } from '../../store.js'

export function authorOf(state) {
  return state.activeDnaId || state.dnAs?.[0]?.id || ''
}

// 只存条件指纹，历史不复制模型配置、作者档案和中间提示词。
export function discoveryKey(settings,state,direction,keywords,count) {
  const dnaId=authorOf(state)
  const dna=state.dnAs?.find(d=>d.id===dnaId)
  const {useWeb,supplementWeb,sources}=settings.discovery??{}
  const context=[dnaId,direction,keywords,count,sources,!!(useWeb && supplementWeb),
    settings.models?.topics,state.profile,dna?.domain,dna?.niche,dna?.layers?.l3?.markdown,
    settings.feedback?.filter(f=>f.dnaId===dnaId)]
  return createHash('sha256').update(JSON.stringify(context)).digest('hex')
}

export class RecommendationHistory {
  constructor(file=join(pluginHome(),'recommendations.json')) {
    this.file=file
    this.chain=Promise.resolve()
  }

  async read() {
    if (!this.records) {
      try {
        const records=JSON.parse(await readFile(this.file,'utf8'))
        if (!Array.isArray(records) || records.some(r=>!r?.recordId || !Array.isArray(r.topics) || r.topics.some(t=>!t?.title))) {
          throw Error('推荐历史格式异常')
        }
        this.records??=records
      } catch(error) {
        if (error.code!=='ENOENT') throw error
        this.records??=[]
      }
    }
    return this.records
  }

  async find(dnaId,match) {
    await this.chain
    return (await this.read()).find(r=>r.dnaId===dnaId && match(r))
  }

  async list(dnaId) {
    await this.chain
    return (await this.read()).filter(r=>r.dnaId===dnaId).map(r=>({
      recordId:r.recordId,direction:r.direction,keywords:r.keywords,generatedAt:r.generatedAt,
      count:r.topics.length,titles:r.topics.map(t=>t.title),source:r.source,
    }))
  }

  mutate(change) {
    const task=this.chain.then(async()=>{
      const next=change(await this.read())
      await writeFileAtomic(this.file,JSON.stringify(next))
      this.records=next
    })
    this.chain=task.catch(()=>{})
    return task
  }

  async save(snapshot) {
    const {activity,directions,...fields}=snapshot
    const record={...fields,recordId:randomUUID()}
    await this.mutate(rows=>[record,...rows].slice(0,100))
    return record.recordId
  }

  remove(dnaId,id) {
    return this.mutate(rows=>{
      const next=rows.filter(r=>r.dnaId!==dnaId || r.recordId!==id)
      if(next.length===rows.length) throw Object.assign(Error('推荐记录不存在'),{status:404})
      return next
    })
  }
}
