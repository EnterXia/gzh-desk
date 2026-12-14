import React from 'react'

const scarves = {
  chief: '#ed473c', hunter: '#e78e30', research: '#139687', outline: '#9760e4',
  draft: '#3679ef', review: '#338b81', fact: '#009ead', voice: '#ed719c',
  code: '#597bc4', revise: '#ed8846', finalize: '#e4b030', gate: '#36ae86', reader: '#9165d4',
}
const labels = { live: '工作中', done: '已交稿', halt: '已中断', wait: '等待中', return: '待核对' }

// 一套家具共用光源，右上方的窗光在左下方留下投影。
function Room({ uid, height }) {
  const paint = key => 'url(#' + uid + key + ')'
  const tones = {
    floor: ['#e4e5e7', '#fafafa', '#f3f4f5'],
    top: ['#f9f9fa', '#fff', '#eceef0'],
    side: ['#c4c6cb', '#e4e5e8', '#fafafa'],
    fabric: ['#b5b9bf', '#e2e4e6', '#fafbfc'],
    leather: ['#35363d', '#51555e', '#737781'],
    fur: ['#0b0c11', '#191b22', '#343840'],
    metal: ['#6e7278', '#fff', '#8a9098'],
    pot: ['#b7bdc0', '#f6f6f5', '#fff'],
  }
  return <svg className="gz-room" viewBox={`0 0 480 ${height}`} aria-hidden="true">
    <defs>
      {Object.entries(tones).map(([key, colors]) => (
        <linearGradient key={key} id={uid + key} x1="0" y1="0" x2={['floor','top'].includes(key) ? 0 : 1} y2={key === 'floor' ? .52 : key === 'top' ? 1 : .18}>
          {colors.map((color, i) => <stop key={i} offset={i / 2} stopColor={color} />)}
        </linearGradient>
      ))}
      <filter id={uid+'blur'} x="-60%" y="-80%" width="220%" height="280%">
        <feGaussianBlur stdDeviation="4" />
      </filter>
      <g id={uid+'plant'}>
        <ellipse cx="-6" cy="1" rx="18" ry="5" fill="#293630" opacity=".12" filter={paint('blur')} />
        <path d="M-13-19H13L10-2Q0 4-10-2Z" fill={paint('pot')} />
        <ellipse cy="-19" rx="13" ry="5" fill="#655746" stroke="white" strokeWidth="2"/>
        {[-68,-42,-19,13,35,65,-5].map((a,i) => (
          <g key={i} transform={`translate(0 -19) rotate(${a}) scale(${i%2 ? .8 : 1})`}>
            <path d="M0 0Q-13-12 0-29Q12-13 0 0" fill={['#407860','#6a9876','#4f886c'][i%3]}/>
            <path d="M0 0V-29Q12-13 0 0" fill="#a0c294" opacity=".48"/>
          </g>
        ))}
      </g>
      <g id={uid+'cup'}>
        <ellipse cy="1" cx="-3" rx="8" ry="2.8" fill="#514438" opacity=".14"/>
        <path d="M-6-12H6L4 0Q0 2-4 0Z" fill="#c08960"/>
        <ellipse cy="-12" rx="6" ry="2.8" fill="#604639" stroke="#f7efdc" strokeWidth="1.4"/>
        <path d="M-5-7Q0-4 5-7" fill="none" stroke="#e1b58f" strokeWidth="3"/>
      </g>
      <g id={uid+'counter'}>
        <path d="M0 2H144V31L101 51H-38Z" filter={paint('blur')} fill="#202737" opacity=".12"/>
        <path d="M2 0H142V32H2Z" fill={paint('side')}/>
        <path d="M49 1V32M96 1V32" stroke="#a0a3a9" opacity=".4"/>
        <path d="M0-1L8-24H136L144-1V3H0Z" fill={paint('top')}/>
        <path d="M0 3H144" stroke="#c9cbd0" strokeWidth="3"/>
      </g>
    </defs>
    <rect width="480" height={height} fill={paint('floor')}/>
    <path d="M356 0H417L65 350H4ZM427 0H480V10L90 400H26Z" opacity=".43" fill="white"/>
    <g transform="translate(21 48) scale(.94)">
      <use href={'#'+uid+'counter'}/>
      {[0,1,2,3,4].map(i => <use key={i} href={'#'+uid+'cup'} x={20+(i%3)*16+Math.floor(i/3)*6} y={-14+Math.floor(i/3)*11}/>)}
      <path d="M85-34L90-44H126L131-34V-5H85Z" fill={paint('side')}/>
      <rect x="86" y="-35" width="44" height="30" rx="3" fill={paint('metal')}/>
      <rect x="90" y="-24" width="36" height="17" fill="#39393b"/>
      <path d="M99-25V-17M117-25V-17M89-6H128" stroke="#9da1a6" strokeWidth="3"/>
      <circle cx="108" cy="-30" r="3" fill="#333"/>
      <use href={'#'+uid+'cup'} transform="translate(99 -8) scale(.65)"/>
      <use href={'#'+uid+'cup'} transform="translate(117 -8) scale(.65)"/>
    </g>
    <g transform="translate(324 48) scale(.94)">
      <use href={'#'+uid+'counter'}/>
      <rect x="22" y="-38" width="35" height="22" fill="white" stroke="#d9dce1"/>
      <path d="M15-28H64L69-12V-4H10V-12Z" fill={paint('side')}/>
      <path d="M10-14H69V-4H10Z" fill="#b7bbc2"/>
      <path d="M20-9H58" stroke="#565860" strokeWidth="5"/>
      <path d="M24-9H54L56 0H21Z" fill="white"/>
      <use href={'#'+uid+'plant'} transform="translate(113 -8) scale(.72)"/>
      {['#8d9daf','#fff','#e7b984'].map((color,i)=><rect key={i} x={76+i*6} y={-28+i*2} width="6" height={22-i*2} fill={color}/>)}
    </g>
    <g transform="translate(240 39)">
      <circle r="22" cx="-2" cy="3" fill="#454951" opacity=".16" filter={paint('blur')}/>
      <circle r="21" stroke="#bcbec2" strokeWidth="2" fill="white"/>
      {Array.from({length:12},(_,i)=><path key={i} transform={`rotate(${30*i})`} d="M0-18v3" stroke="#6d7075" strokeWidth="1.5"/>)}
      <path d="M-9-7L0 0L11-8" stroke="#33373d" strokeWidth="2" strokeLinecap="round" fill="none"/>
      <path d="M0 0L4 13" stroke="#eb574b" strokeWidth="1.5"/>
    </g>
  </svg>
}

function Desk({ uid, id, slot, mode }) {
  const paint = key => 'url(#' + uid + key + ')'
  const live = mode === 'live'
  const chief = id === 'chief'
  const empty = mode === 'wait'
  const color = scarves[id]
  const screen = {live:'#8abaff', done:'#addecf', return:'#ffd099', halt:'#ffc7b8'}[mode]
  return <svg viewBox="0 0 160 136" aria-hidden="true">
    <g transform="translate(80 0)">
      <g fill="#2e3541" filter={paint('blur')}>
        <path d="M-53 64H58V88L21 110H-83Z" opacity=".14"/>
        <ellipse cx="-21" cy="119" rx="36" ry="9" transform="rotate(-16 -21 119)" opacity=".18"/>
      </g>
      <path d="M-54 59V90H-49V59M49 59V90H54V59" fill={paint('side')}/>
      <rect x="26" y="57" width="24" height="31" fill={paint('side')}/>
      <path d="M26 72H50" stroke="#c1c4c9"/>
      <path d="M-59 59H59V64H-59Z" fill="#ced1d6"/>
      <path d="M-59 59L-53 33H53L59 59Z" fill={paint('top')}/>
      <ellipse cy="45" rx="28" ry="4" fill="#283145" opacity=".13" filter={paint('blur')}/>
      <path d="M-4 38V44L-12 46H12L4 44V38" fill={paint('metal')}/>
      <rect x="-26" y="18" width="52" height="23" rx="1.7" fill="#888c91"/>
      <rect x="-25" y="18" width="50" height="22" rx="1" fill={screen || '#27292c'}/>
      {screen && <g>
        <rect x="-10" y="20" width="19" height="18" rx="1" fill="#fff" opacity=".95"/>
        <path d="M-22 23H-13M-22 26H-15M12 25H22M12 28H20M12 31H22" stroke="#fff" opacity=".65"/>
        <path className={live ? 'gz-keystrokes' : ''} d="M-7 23H5M-7 26H3M-7 29H6M-7 32H1" stroke="#72839d"/>
      </g>}
      <path d="M-17 49H17L19 55H-19Z" fill="#e1e3e6" stroke="#cdd0d4"/>
      <path d="M-16 51H16M-17 53H17" stroke="#fff" strokeDasharray="2 1"/>
      <ellipse cx="24" cy="52" rx="3" ry="4" fill="#dddfe1"/>
      {slot%3===0 ? <use href={'#'+uid+'plant'} transform="translate(-42 49) scale(.4)"/> :
        <g transform="translate(-43 48) rotate(-8)">
          <rect x="-8" y="-6" width="16" height="12" fill="#bbbfc7"/>
          <rect x="-7" y="-8" width="16" height="12" fill="#fff" stroke="#e3e3e3"/>
          <path d="M-5-5H6M-5-2H4" stroke="#c5c8cf"/>
        </g>}
      {slot%3===1 ? <use href={'#'+uid+'cup'} transform="translate(42 50) scale(.78)"/> :
        <path d="M36 30H48L51 36V52H36Z" fill={paint('side')} stroke="#d9dbde" strokeWidth=".7"/>}
      <g transform={empty ? 'translate(0 4)' : undefined}>
        <path d="M0 99V113M-22 116L0 111L22 116M-14 125L0 111L14 125" stroke={paint('metal')} strokeWidth="3.5" fill="none"/>
        {[-22,-14,14,22].map(x=><circle key={x} cx={x} cy={Math.abs(x)===22?117:126} r="2.2" fill="#63676e"/>)}
        <rect x="-21" y="79" width="42" height="19" rx="7" fill={chief?'#3b3c42':'#c9ccd1'}/>
        {!empty && <>
          <path d="M-9 91Q-38 100-30 77" fill="none" stroke="#18191e" strokeWidth="6" strokeLinecap="round" className="gz-cat-tail"/>
          <path d="M-15 86Q-17 46 0 46T15 86Z" fill={paint('fur')}/>
          {[-1,1].map(side=><g key={side} transform={`scale(${side} 1)`}>
            <path className={live ? (side===1?'gz-paw-left':'gz-paw-right') : ''} d="M12 72Q24 71 19 56" stroke="#1b1c20" strokeWidth="8" strokeLinecap="round" fill="none"/>
          </g>)}
          <g className={live?'gz-animal':''}>
            <path d="M-16 44L-17 30Q-17 27-14 29L-6 35Q0 33 6 35L14 29Q17 27 17 30L16 44C26 65-26 65-16 44Z" fill={paint('fur')}/>
            <path d="M-14 58Q0 61 14 58V65Q0 68-14 65Z" fill={color}/>
            <path d="M9 63L24 69L20 74L8 65" fill={color}/>
            {chief && <path d="M-7 35Q-1 35-3 28Q3 30 3 36" fill="#191b20"/>}
          </g>
        </>}
        <rect x="-18" y="71" width="36" height="35" rx="8" fill={chief?'#303138':'#c4c7cb'}/>
        <rect x="-17" y="70" width="35" height="34" rx="7" fill={paint(chief?'leather':'fabric')}/>
        <path d="M-13 76Q0 72 13 76" stroke="#fff" strokeOpacity=".32" fill="none"/>
        <path d="M-22 81v10M22 81v10" stroke={chief?'#51545a':'#b6bac1'} strokeWidth="4" strokeLinecap="round"/>
      </g>
    </g>
  </svg>
}
function Mail({ slot, back }) {
  const x = 80 + (slot % 3) * 160,
    y = 146 + Math.floor(slot / 3) * 136
  const aisle = x > 240 ? 320 : 160
  const route = [
    [240, 294],
    [aisle, 294],
    [aisle, y + 12],
    [x, y + 12],
  ]
  if (back) route.reverse()
  const path = 'M' + route.join(' L')
  return (
    <g className="gz-office-mail" data-back={back}>
      <path d={path} stroke="currentColor" strokeDasharray="4 6" strokeWidth="1.3" opacity=".48" fill="none" />
      <g
        className="gz-letter"
        style={{
          animationDuration: back ? '.94s' : '1.65s',
          offsetPath: 'path("' + path + '")',
          animationIterationCount: 1,
        }}
      >
        <circle r="16" fill="currentColor" opacity=".23" />
        <rect x="-11" y="-8" width="22" height="16" rx="3" stroke="currentColor" strokeWidth="2" fill="white" />
        <path d="M-10 -6L0 1L10 -6" fill="none" stroke="currentColor" strokeWidth="2" />
      </g>
    </g>
  )
}

export function Office({ team, steps, phase, round, focus, select }) {
  const uid = React.useId().replace(/:/g, '')
  const rows = Math.ceil((team.length + 1) / 3)
  const height = 94 + rows * 136
  const occupants = team.map(([id, name], i) => {
    const step = steps[id]
    const mode = !step
      ? 'wait'
      : step.failure
        ? 'halt'
        : step.ended
          ? step.response?.blockers?.length
            ? 'return'
            : 'done'
          : phase === 'running'
            ? 'live'
            : 'halt'
    return { id, name, mode, i, slot: i < 4 ? i : i + 1, step }
  })
  occupants.push({ id: 'chief', name: '阿 Q', mode: phase === 'running' ? 'live' : 'chief', i: null, slot: 4 })
  return (
    <div
      className="gz-office"
      style={{ aspectRatio: '480/' + height }}
      role="group"
      aria-label="编辑部办公室，点击工位查看交稿"
    >
      <Room uid={uid} height={height} />
      {occupants.map(({ id, name, mode, i, slot }) => (
        <button
          type="button"
          className="gz-desk"
          key={id}
          data-mode={mode}
          aria-pressed={i === focus}
          aria-label={i === null ? '跟随当前进度' : name + '，' + labels[mode]}
          onClick={() => select(i)}
          style={{
            left: ((slot % 3) * 100) / 3 + '%',
            top: ((88 + Math.floor(slot / 3) * 136) * 100) / height + '%',
            height: (133 * 100) / height + '%',
            '--delay': -slot * 0.61 + 's',
          }}
        >
          <Desk uid={uid} id={id} slot={slot} mode={mode} />
          <span>
            {name}
            {i === null ? <b>V{round + 1}</b> : mode !== 'wait' && <i>{{ done: '✓', halt: '!', return: '!', live: '工作中' }[mode]}</i>}
          </span>
        </button>
      ))}
      <svg className="gz-room gz-post" viewBox={'0 0 480 ' + height} aria-hidden="true">
        {occupants.map(({ id, mode, slot, step }) => {
          if (!step) return null
          const back = !!step.ended
          if (
            mode !== 'live' &&
            !(back && Date.now() - step.ended < 1100 && ['running', 'done', 'saving'].includes(phase))
          )
            return null
          return (
            <g key={id + step.started + mode} color={mode === 'return' ? '#e3711a' : back ? '#008871' : '#2269e6'}>
              <Mail slot={slot} back={back} />
            </g>
          )
        })}
        {Array.from({length: rows * 3 - occupants.length}, (_, index) => (
          <use key={index} href={'#'+uid+'plant'} transform={`translate(${400 - index * 160} ${height-32}) scale(1.65)`}/>
        ))}
      </svg>
    </div>
  )
}
