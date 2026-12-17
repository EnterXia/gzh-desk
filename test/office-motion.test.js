import test from 'node:test'
import assert from 'node:assert/strict'
import { officeDesks, officeTransitions, manuscript } from '../client/features/writing/office-state.js'
import { groupDesks } from '../client/departments.js'
import { teamFor, applyEvent } from '../client/pipeline.js'
import { compose } from '../shared/workflows/writing.js'

const departments=groupDesks(teamFor('standard',{web:{},code:{}}))
const room=session=>officeDesks(departments,session)
const flight=(before,next)=>officeTransitions(before,next,room(next),departments)
const start=(task,time,round=0)=>({task,started:time,round})
const done=(task,time,text)=>({task,ended:time,text})
const base={steps:{},phase:'running',round:0}

test('跳过研究时直接派给写手，同一工位从提纲转为正文不会重复飞页',()=>{
  const plan=applyEvent(base,start('outline',1))
  assert.deepEqual(flight(base,plan),[{from:0,to:2,revision:false}])
  const outline=applyEvent(plan,{...done('outline',2),response:{titles:['旧书市集'],structure:[{heading:'街角'}]}})
  const paused={...outline,phase:'paused',checkpoint:'outline'}
  assert.equal(manuscript(paused).state,'待确认')
  assert.deepEqual(manuscript(paused).entries,['街角'])
  const draft=applyEvent(outline,start('draft',3))
  assert.deepEqual(flight(paused,draft),[])
  assert.equal(room(draft)[2].action,'起草正文')
  assert.equal(manuscript(draft).heading,'初稿')
  assert.equal(manuscript(draft).count,0)
  assert.equal(manuscript(draft).title,'旧书市集')
  assert.equal(manuscript(applyEvent(draft,done('draft',4,'旧书市集'))).count,4)
})

test('并行审校共用一张交接稿，完成其一时另一项继续亮屏，修订稿返回写手',()=>{
  const first=applyEvent(applyEvent(base,start('draft',1)),done('draft',2,'正文'))
  const check=applyEvent(applyEvent(first,start('voice',3)),start('code',3))
  assert.equal(room(check)[3].action,'并行审校')
  assert.deepEqual(flight(first,check),[{from:2,to:3,revision:false}])
  const partial=applyEvent(check,done('voice',4))
  assert.equal(room(partial)[3].action,'核对代码')
  assert.deepEqual(flight(check,partial),[])
  const revise=applyEvent(applyEvent(partial,done('code',5)),start('revise',6,1))
  assert.deepEqual(flight(partial,revise),[{from:3,to:2,revision:true}])
  assert.equal(manuscript(revise).version,2)
  assert.equal(manuscript(revise).count,2)
  assert.deepEqual(flight(revise,{...revise}),[])
})

test('暂停、中断或保存故障不交稿，已采用正文但未定稿另行标记',()=>{
  const draft=applyEvent(base,start('draft',1))
  for(const phase of ['error','stopped','paused','blocked','saving']) {
    const state={...draft,phase}
    assert.equal(manuscript(state).delivered,false)
    assert.deepEqual(flight(draft,state),[])
    assert.ok(!room(state).some(d=>d.id==='writing' && d.mode==='live'))
  }
  const adopted={...base,phase:'done',adopted:true}
  assert.equal(manuscript(adopted).state,'待定稿')
  assert.deepEqual(flight(draft,adopted),[])
})

test('真实工作流在保存后才向事实顾问送稿，失败提示不撤回已交稿状态',async()=>{
  let session={...base,leader:true}
  const article={id:'demo',title:'旧书市集',body:''}
  const deliveries={
    chief:{brief:'实地观察',research:true},
    research:{matrix:[{claim:'周末开放',sources:[]}]},
    outline:{direction:'现场',thesis:'见闻',titles:['逛旧书市集'],digest:'市集记录',structure:[{heading:'书摊'}]},
    voice:{summary:'通过',edits:[],blockers:[]},
    finalize:{titles:['市集的周末'],titleIndex:0,options:['一日见闻'],digestIndex:0},
    reader:{summary:'可读',edits:[],blockers:[]},
  }
  let afterSave
  const request=async({task})=>{
    if(task==='fact') throw Error('核对服务中断')
    return task==='draft'?{engine:'model',text:'摊主正在整理旧书。'}:{engine:'model',data:deliveries[task]}
  }
  const history=[]
  await compose(article,'',request,event=>{
    session=applyEvent(session,event)
    history.push(session)
  },{leader:true,afterSave:fn=>{afterSave=fn}})
  const saving={...session,phase:'saving'}
  assert.equal(manuscript(saving).state,'保存中')
  session={...saving,phase:'done'}
  assert.equal(manuscript(session).title,'市集的周末')
  assert.deepEqual(flight(saving,session),[{from:4,to:0,print:true}])
  const saved=session
  await afterSave()
  const checking=history.find(s=>s.steps.fact && !s.steps.fact.failure)
  assert.deepEqual(flight(saved,checking),[{from:4,to:5,revision:false}])
  assert.equal(room(checking)[5].action,'核对事实')
  assert.equal(manuscript(session).state,'已交稿')
  assert.deepEqual(flight(saved,session),[])
  assert.deepEqual(flight({steps:{}},session),[])
})
