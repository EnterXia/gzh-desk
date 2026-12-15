import React from 'react'
import { scarves } from './office.jsx'
import { Icon } from './ui.jsx'
import { officeMode, departmentMode } from './departments.js'

const profiles = {
  topics:['选题主编','从热榜和公开资料中找线索，结合账号方向筛出值得写的题目。','hunter','推荐选题'],
  writing:['创作主编','把选题拆成提纲，按作者的风格档案起草、修订，再选定标题和摘要。','draft','交给主笔'],
  editing:['审校主编','检查事实与表达，安排读者盲审，汇总需要作者确认的问题。','reader','查看读者意见'],
  publishing:['出版主管','管理风格档案和稿件，安排发布日程，跟进待发布文章。','articles','打开稿件库'],
}
const skills = {
  hunter:['ideas','热点筛选'], web:['search','联网检索'], research:['book','整理证据'],
  outline:['layers','梳理结构'], draft:['write','撰写初稿'], revise:['edit','修改正文'], finalize:['heading','标题与摘要'],
  review:['book','通读审稿'], fact:['search','核对来源'], voice:['dna','校验风格'], code:['settings','静态审读'],
  gate:['check','格式检查'], reader:['eye','独立盲审'], articles:['folder','整理稿件'], schedule:['schedule','安排发布'], dna:['dna','蒸馏写法'],
}
const labels = {live:'工作中', done:'已交稿', halt:'已中断', return:'待核对', wait:'待命'}
const positions = {
  2:[[21,24],[79,76]],
  3:[[21,24],[79,24],[50,83]],
  4:[[20,24],[80,24],[20,79],[80,79]],
  5:[[20,23],[80,23],[17,73],[50,85],[83,73]],
}

function Cat({color, asleep=false}) {
  return <g>
    <path d="M-20 29Q-25 54-17 65H20Q24 46 17 28" fill="#18191e"/>
    <g className={asleep?'gz-lead-nap':''}>
      <path d="M-24 10L-23-13Q-22-16-19-14L-8-6Q0-9 10-6L22-15Q25-16 24-8L23 9C33 42-35 42-24 10" fill="#17181d"/>
      {asleep ? <path stroke="white" strokeWidth="2.7" fill="none" d="M-11 13q5 8 10 0M8 13q5 8 10 0"/> :
        [-6,13].map(x=><g key={x}><ellipse cx={x} cy="12" rx="5" ry="7" fill="white"/><circle cx={x+2} cy="12" r="3"/></g>)}
      <path d="M-22 27Q0 33 22 26V36Q0 43-22 37ZM-13 35L-21 51L-12 55L-6 36" fill={color}/>
    </g>
  </g>
}

export function Island({color, live}) {
  return <svg viewBox="0 0 300 240" aria-hidden="true">
    <path fill="#dfe1e5" d="M5 157L150 85L295 157V164L150 236L5 164Z"/>
    <path fill="#f9fafb" stroke="#fff" d="M5 157L150 85L295 157L150 229Z"/>
    <path fill="#31394b" opacity=".09" d="M40 160L149 107L239 148L140 203Z"/>
    <path fill="#c8cbd1" d="M144 92V150L157 155V99M225 131V182L238 176V126M128 133V179L138 184V137"/>
    <path fill="#edeef0" d="M91 111L155 79L246 123V132L182 164L91 120Z"/>
    <path fill="white" d="M91 111L155 79L246 123L182 155Z"/>
    <path fill="#dadddf" d="M182 155L246 123V132L182 164Z"/>
    <path fill="#b0b4bc" d="M184 96L194 101V115L203 120L194 125L170 114L184 109Z"/>
    <path fill="#c5c9d1" d="M152 43L157 40L225 73V123L220 126L152 93Z"/>
    <path fill={live?'#639cf2':'#24262d'} d="M154 47L218 78V121L154 91Z"/>
    {live && <path stroke="white" opacity=".84" strokeWidth="3" d="M164 63l37 18M164 73l25 12M164 83l43 21"/>}
    <path fill="#d6dae1" d="M131 109L148 101L190 122L173 130Z"/>
    <path stroke="#fff" strokeDasharray="3 2" strokeWidth="2" d="M138 109l36 17M143 106l36 17"/>
    <path d="M112 159v24m-21 10 21-10 20 10m-39-18 19 8 19-8" fill="none" stroke="#adb2ba" strokeWidth="4"/>
    <g transform="translate(113 77)">
      <Cat color={color} asleep={!live}/>
      {live ? [0,1].map(i=><path key={i} className="gz-lead-arm" style={{animationDelay:i?'-95ms':'0ms'}} d={i?'M9 48Q24 57 47 42':'M14 44Q27 44 32 32'} stroke="#191a20" strokeWidth="11" strokeLinecap="round" fill="none"/>) :
        <text x="-38" y="-5" fill="#798499" fontSize="13" className="gz-snore">z Z</text>}
    </g>
    <path fill="#e3e5e9" d="M76 121L84 117L130 139V173L123 177L78 155Z"/>
    <path fill="#fdfdfd" d="M76 121L123 144V177L78 155Z"/>
  </svg>
}

export function DepartmentScene({department, steps, phase, busyRole, focus, select, color, overview, openLead}) {
  const {members,id,name} = department
  const mode = departmentMode(members,steps,phase,busyRole)
  return <div className="gz-department" role="group" aria-label={name} key={id} style={{'--lead':color}}>
    <button type="button" className="gz-island" aria-label={profiles[id][0]+'，查看部门资料'} onClick={openLead} aria-pressed={overview}>
      <strong>{profiles[id][0]}</strong>
      <Island color={color} live={mode==='live'}/>
    </button>
    {members.map(([key,label],i)=>{
      const [x,y] = positions[members.length][i]
      const state = officeMode(steps[key],phase,busyRole===key)
      return <button type="button" key={key} className="gz-satellite" data-mode={state}
        style={{left:x+'%',top:y+'%', '--tile':scarves[key]}} onClick={()=>select(key)} aria-pressed={!overview && focus===key}
        aria-label={label+'，'+labels[state]}>
        <strong>{label}</strong>
        <small>{state==='wait'?skills[key][1]:labels[state]}</small>
        <span className="gz-tiles" aria-hidden="true">
          <i/><i/><i/><i/><i><Icon name={skills[key][0]} size={30}/></i>
        </span>
      </button>
    })}
  </div>
}

export function DepartmentProfile({department,steps,phase,busyRole,color,select, current, start, disabled}) {
  const {members,id} = department
  const [title,description,primary,action] = profiles[id]
  const mode = departmentMode(members,steps,phase,busyRole)
  const records = members.flatMap(([key,name])=>{
    const step = steps[key]
    return step ? [...(step.versions ?? []),step].map(row=>({name,key,row})) : []
  }).sort((a,b)=>b.row.started-a.row.started)
  const create = !current && ['writing','editing'].includes(id)
  return <section className="gz-dept-profile" style={{'--lead':color}}>
    <div className="gz-dept-identity">
      <svg viewBox="-43 -32 86 86" aria-hidden="true"><Cat color={color}/></svg>
      <div><strong>{title}</strong><small>{department.name} · {labels[mode]}</small></div>
    </div>
    <p>{description}</p>
    <h3>部门成员</h3>
    {members.map(([key,name])=><button type="button" key={key} onClick={()=>select(key)}>
      <Icon name={skills[key][0]} size={16}/>{name}<small>{skills[key][1]}</small><Icon name="chevronRight" size={13}/>
    </button>)}
    <h3>本稿执行记录</h3>
    {records.length===0 && <small>本部门还没有参与这篇稿件</small>}
    {records.slice(0,3).map(({key,name,row},i)=><button type="button" key={i} onClick={()=>select(key,row.started)}>
      {name} · V{(row.round??0)+1}<small>{labels[officeMode(row,phase,false)]} · {new Date(row.started).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</small>
    </button>)}
    <button type="button" className="gz-dept-action" disabled={create && disabled} onClick={()=>create?start():select(primary)}>{create?'新建文章':action}</button>
  </section>
}
