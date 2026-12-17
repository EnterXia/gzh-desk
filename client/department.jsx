import React from 'react'
import { Whale } from './whale.jsx'
import { scarves } from './office.jsx'
import { Icon } from './ui.jsx'
import { officeMode, departmentMode } from './departments.js'

const descriptions = {
  study:'按需搜索公开资料，整理支持观点的证据、反例和待核实的问题。',
  writing:'先按所选 DNA 确定方向、结构、暂定标题和摘要，再按方案起草。收到修改意见后修订正文。',
  editing:'对照所选风格档案检查语气、节奏和结构，提出建议。遇到 Go 示例时按需检查代码。',
  advisor:'成稿后独立核对标题、摘要和正文。只给作者风险提示，不会要求写手返工。',
  publishing:'拟定标题和摘要，检查发布格式，再交给读者盲审。这里不会自动发布文章。',
}
const skills = {
  web:['search','联网检索'], research:['book','整理证据'],
  outline:['layers','写作方案'], draft:['write','撰写初稿'], revise:['edit','修改正文'], finalize:['heading','标题与摘要'],
  review:['book','通读审稿'], fact:['search','事实提示'], voice:['dna','校验风格'], code:['settings','静态审读'],
  gate:['check','格式检查'], reader:['eye','独立盲审'],
}
const labels = {live:'工作中', done:'已交稿', halt:'已中断', return:'待核对', wait:'待命'}
const positions = {
  1:[[22,25]],
  2:[[21,24],[79,76]],
  3:[[21,24],[79,24],[50,83]],
  4:[[20,24],[80,24],[20,79],[80,79]],
  5:[[20,23],[80,23],[17,73],[50,85],[83,73]],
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
    <g transform="translate(113 75) scale(1.16)">
      <g className={live?'':'gz-lead-nap'}>
        <Whale view="side" color={color} asleep={!live} typing={live}/>
      </g>
      {!live && <text x="19" y="-26" fill="#798499" fontSize="13" className="gz-snore">z Z</text>}
    </g>
    <path fill="#e3e5e9" d="M76 121L84 117L130 139V173L123 177L78 155Z"/>
    <path fill="#fdfdfd" d="M76 121L123 144V177L78 155Z"/>
  </svg>
}

export function DepartmentScene({department, steps, phase, busyRole, focus, select, color, overview, openLead}) {
  const {members,id,name} = department
  const mode = departmentMode(members,steps,phase,busyRole)
  return <div className="gz-department" role="group" aria-label={name} key={id} style={{'--lead':color}}>
    <button type="button" className="gz-island" aria-label={name+'，查看工作流程'} onClick={openLead} aria-pressed={overview}>
      <strong>{name}</strong>
      <Island color={color} live={mode==='live'}/>
    </button>
    {members.map(([key],i)=>{
      const [x,y] = positions[members.length][i]
      const state = officeMode(steps[key],phase,busyRole===key)
      return <button type="button" key={key} className="gz-satellite" data-mode={state}
        style={{left:x+'%',top:y+'%', '--tile':scarves[key]}} onClick={()=>select(key)} aria-pressed={!overview && focus===key}
        aria-label={skills[key][1]+'，'+labels[state]}>
        <strong>{skills[key][1]}</strong>
        <small>{labels[state]}</small>
        <span className="gz-tiles" aria-hidden="true">
          <i/><i/><i/><i/><i><Icon name={skills[key][0]} size={30}/></i>
        </span>
      </button>
    })}
  </div>
}

export function DepartmentProfile({department,steps,phase,busyRole,color,select}) {
  const {members,id,name} = department
  const mode = departmentMode(members,steps,phase,busyRole)
  const records = members.flatMap(([key])=>{
    const step = steps[key]
    return step ? [...(step.versions ?? []),step].map(row=>({key,row})) : []
  }).sort((a,b)=>b.row.started-a.row.started)
  return <section className="gz-dept-profile" style={{'--lead':color}}>
    <div className="gz-dept-identity">
      <svg viewBox="-42 -34 84 84" aria-hidden="true"><Whale color={color}/></svg>
      <div><strong>{name}</strong><small>{labels[mode]}</small></div>
    </div>
    <p>{members.some(([key])=>key==='review') ? '快速模式下通读稿件，检查论据、行文和材料缺口。' : descriptions[id]}</p>
    <h3>工作流程</h3>
    {members.map(([key])=>{
      const state = officeMode(steps[key],phase,busyRole===key)
      return <button type="button" key={key} onClick={()=>select(key,steps[key]?.started)}>
        <Icon name={skills[key][0]} size={16}/>{skills[key][1]}
        <small data-state={state}>{state==='wait'?'未执行':labels[state]}</small><Icon name="chevronRight" size={13}/>
      </button>
    })}
    {id==='study' && <button type="button" onClick={()=>select('web')}>手动检索资料 ↗</button>}
    <h3>本稿执行记录</h3>
    {!records.length && <small>暂无执行记录</small>}
    {records.map(({key,row})=><button type="button" key={key+row.started} onClick={()=>select(key,row.started)}>
      {skills[key][1]} · V{(row.round??0)+1}<small>{labels[officeMode(row,phase,false)]} · {new Date(row.started).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</small>
    </button>)}
    {id==='publishing' && <>
      <h3>相关工具</h3>
      <button type="button" onClick={()=>select('articles')}>稿件库 ↗</button>
      <button type="button" onClick={()=>select('dna')}>蒸馏实验室 ↗</button>
    </>}
  </section>
}
