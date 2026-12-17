import test from 'node:test'
import assert from 'node:assert/strict'
import { readHealth } from '../client/features/topics/health.js'

test('旧后台缺少状态接口时按原榜排名恢复前三条，不发起采集',async()=>{
  const calls=[]
  const rows=await readHealth(async path=>{
    calls.push(path)
    if(path==='topics/health') throw Object.assign(Error('接口不存在'),{status:404})
    return {health:[{id:'a',count:4},{id:'b',error:'超时'}],
      events:[4,2,3,1].map(rank=>({entries:[{sourceId:'a',rank,title:'文章'+rank}]}))}
  },new AbortController().signal)
  assert.deepEqual(calls,['topics/health','topics/intelligence'])
  assert.deepEqual(rows[0].top,['文章1','文章2','文章3'])
  assert.equal(rows[1].error,'超时')
  assert.deepEqual(rows[1].top,[])
})

test('新版接口只读一次，鉴权失败和取消操作不再请求旧接口',async()=>{
  let calls=0
  const signal=new AbortController().signal
  assert.deepEqual(await readHealth(async()=>{calls++;return {health:[{id:'a'}]}},signal),[{id:'a'}])
  await assert.rejects(()=>readHealth(async()=>{calls++;throw Object.assign(Error('鉴权失败'),{status:401})},signal),/鉴权失败/)
  await assert.rejects(()=>readHealth(async()=>{calls++;throw Object.assign(Error('取消'),{status:404})},AbortSignal.abort()),/取消/)
  assert.equal(calls,3)
})

const {mapActivity}=await import('../client/features/topics/map-activity.js')
const sources=[{id:'github'},{id:'baidu'}]
test('原站请求只点亮当前来源，本地筛选只回显不触发采集',()=>{
  const input={sources,health:new Map(),tab:'hot',active:'github',reading:'search'}
  const search=mapActivity(input)
  assert.equal(search.label,'原站搜索')
  assert.deepEqual(search.nodes.map(n=>n.moving),[true,false])
  const feedback={ids:['baidu'],label:'匹配 · 2 个事件'}
  const result=mapActivity({...input,reading:false,feedback})
  assert.equal(result.working,false)
  assert.deepEqual(result.flash,feedback)
})

test('批量采集按实际返回时间逐站结束，不把上一轮失败当作本次完成',()=>{
  const health=new Map([['github',{attempt:98,error:'超时'}],['baidu',{attempt:102}]])
  const input={sources,health,tab:'trends',collecting:100}
  const map=mapActivity(input)
  assert.equal(map.label,'采集中 · 1/2')
  assert.deepEqual(map.nodes.map(n=>n.moving),[true,false])
  health.set('github',{attempt:110,error:'超时'})
  assert.equal(mapActivity(input).label,'采集中 · 2/2')
  assert.equal(mapActivity({...input,collecting:null}).working,false)
})

test('推荐只点亮正在处理的角色，采集材料期间不显示角色在运行',()=>{
  const input={tab:'recommend',scan:{phase:'sources'}}
  assert.ok(!mapActivity(input).nodes.some(n=>n.moving))
  input.scan={phase:'analyst',activity:[{role:'planner',status:'done'},{role:'analyst',status:'running'}]}
  assert.deepEqual(mapActivity(input).nodes.filter(n=>n.moving).map(n=>n.id),['analyst'])
  input.scan.activity[1].status='error'
  assert.ok(!mapActivity(input).nodes.some(n=>n.moving))
})
