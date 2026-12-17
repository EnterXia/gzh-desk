import { departmentMode, officeMode } from '../../departments.js'
import { needsFinalization } from '../../pipeline.js'
import { wordCount } from '../../../shared/markdown.js'

const actions = {
  chief:'分派选题', decision:'汇总意见', web:'检索资料', research:'整理证据',
  outline:'拟定提纲', draft:'起草正文', revise:'修订正文', review:'通读审稿',
  voice:'校对语气', code:'核对代码', finalize:'拟定标题', gate:'检查版式',
  reader:'读者盲审', fact:'核对事实',
}
const phaseLabels = {
  saving:'保存中', paused:'待确认', blocked:'待决定', stopped:'已停止', error:'已中断',
}
const finished = row => row?.ended && !row.failure

// 每个工位可并行处理多个任务。只用当前快照决定屏幕和动作，不靠定时器推进写作。
export function officeDesks(departments, {steps,phase}, busyRole) {
  const chief = ['chief','decision'].find(key=>officeMode(steps[key],phase,false)==='live')
  const desks = departments.map(({id,name,members})=>{
    const mode = departmentMode(members,steps,phase,busyRole)
    const active = members.map(([key])=>key)
      .filter(key=>officeMode(steps[key],phase,busyRole===key)==='live')
    return {id,name,mode,active,action:active.length>1?'并行审校':actions[active[0]],
      title:members.map(([key,label])=>active.includes(key)?actions[key]:label).join('、')}
  })
  const action = actions[chief] || (phase==='saving'?'保存中':phase==='running'?'跟稿中':
    phase==='done'?'已收稿':phaseLabels[phase] || '待命')
  return [{id:'chief',name:'阿 Q',mode:chief || phase==='saving'?'live':'chief',action,
    active:chief?[chief]:[]},...desks]
}

export function manuscript(session,article={}) {
  const {steps,phase,round=0}=session
  const {outline,finalize,web,research,draft,revise}=steps
  const delivered=phase==='done' && !needsFinalization(session)
  const title=(finished(finalize) && finalize.round===round && finalize.text?.split('\n')[0])
    || (finished(outline) && outline.response?.titles?.[0]) || article.topic?.title || article.title || '未命名文章'
  const previous=[...(revise?.versions??[]),revise].reverse().find(finished)
  const body=session.finishOnly ? article.body : previous?.text || (finished(draft) && draft.text)
  const read=(step,key,field)=>{
    const rows=step?.response?.[key]
    if (!finished(step) || !Array.isArray(rows)) return []
    return rows.map(row=>row?.[field]).filter(text=>typeof text==='string' && text.trim()).slice(0,3)
  }
  const sections=read(outline,'structure','heading')
  const materials=read(research,'matrix','claim')
  const entries=sections.length ? sections : materials.length ? materials : read(web,'sources','title')
  const state=phase==='done' ? (delivered?'已交稿':'待定稿') : phaseLabels[phase]
  const count=body ? wordCount(body) : 0
  const drafting=officeMode(draft,phase,false)==='live'
  const heading=count ? count+' 字' : drafting ? '初稿' : entries.length ? (sections.length?'提纲':'资料') : '本轮稿件'
  return {title,heading,entries,count,state,delivered,version:round+1}
}

// 交接只发生在真实步骤切换时。恢复历史快照、暂停和同一工位内部切换均不重播。
export function officeTransitions(before,session,desks,departments) {
  const {steps,phase}=session
  if (!before || !['running','saving','done'].includes(phase)) return []
  const flights=[]
  const slotFor=key=>departments.findIndex(d=>d.members.some(([task])=>task===key))+1
  const publisher=slotFor('finalize')
  const completed=Object.entries(steps).filter(([,row])=>finished(row))
    .sort((a,b)=>b[1].ended-a[1].ended)
  for (const [to,desk] of desks.entries()) {
    const key=desk.active.find(task=>steps[task]?.started && steps[task].started!==before.steps[task]?.started)
    if (!key || key==='chief') continue
    const last=completed.find(([,row])=>row.ended<=steps[key].started)
    const from=key==='fact' && steps[key].advisory ? publisher : last ? slotFor(last[0]) : 0
    if (from!==to) flights.push({from,to,revision:key==='revise'})
  }
  if (phase==='done' && ['running','saving'].includes(before.phase) && !needsFinalization(session)) {
    flights.push({from:publisher,to:0,print:true})
  }
  return flights
}
