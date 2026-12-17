import React from 'react'

// 以头部中心为原点，工位、头像和步行共用同一套身体比例。
export function Whale({ color, asleep = false, typing = false, view = 'front' }) {
  const blue = 'whale' + React.useId().replace(/:/g, '')
  const skin = `url(#${blue})`
  const sideView = view === 'side'
  const seated = view !== 'front'
  return <g>
    <defs>
      <linearGradient id={blue} x2=".3" y2="1">
        <stop stopColor="#438fff"/>
        <stop offset=".6" stopColor="#2058d5"/>
        <stop offset="1" stopColor="#143694"/>
      </linearGradient>
    </defs>
    <path className="gz-flukes" fill={skin} d="M-9 46Q-29 51-34 34Q-43 34-46 23Q-37 22-33 28Q-32 21-24 19Q-22 29-30 33Q-24 41-10 36Z"/>
    {[-1,1].map(side=><g key={side} transform={`scale(${side} 1)`}>
      <g className={side<0?'gz-leg-left':'gz-leg-right'}>
        <rect x="2" y="42" width="12" height="23" rx="5" fill="#153690"/>
        <path fill="#102967" d="M2 58H14Q21 59 20 66Q19 69 3 68Q0 67 2 58"/>
        <path stroke="#e0efff" strokeWidth="2" strokeLinecap="round" d="M3 67H19"/>
      </g>
    </g>)}
    <path fill={skin} d="M-15 24Q-13 16 0 16T15 24L17 43Q17 51 0 51T-17 43Z"/>
    {!seated && <path fill="#f0f9ff" d="M-9 44Q-10 24 0 24T9 44Q1 49-9 44"/>}
    <path fill={color} d="M-10 20Q-15 29-25 30L-21 34L-24 39Q-10 37-5 22"/>
    <g className={typing?'gz-hands-active':undefined}>
      {sideView ? <>
        <path className="gz-reach" d="M10 24Q22 31 34 28" stroke="#163a96" strokeWidth="10" strokeLinecap="round" fill="none"/>
        <path className="gz-reach" d="M1 28Q12 46 39 40" stroke="#2560d7" strokeWidth="11" strokeLinecap="round" fill="none"/>
      </> : [-1,1].map(side=><g key={side} transform={`scale(${side} 1)`}>
        <g className={side<0?'gz-arm-left':'gz-arm-right'}>
          <path d={seated?'M13 26Q27 37 25 16':'M12 26Q20 31 22 40'} fill="none" stroke="#153fa9" strokeWidth="10" strokeLinecap="round"/>
          <g transform={seated?'translate(25 16)':'translate(22 41)'}>
            <circle r="6" fill={skin}/>
            <circle cx="-4" cy="-2" r="2.8" fill="#316be2"/>
          </g>
        </g>
      </g>)}
    </g>
    <g transform={asleep?'rotate(-9 0 17)':undefined}>
      <path fill={skin} d="M-8-16Q-10-24-2-29Q-3-22 7-18C25-15 29 10 16 15Q0 22-16 15C-30 8-22-13-8-16"/>
      <path stroke="#9dd9ff" strokeWidth="2.6" strokeLinecap="round" d="M-14-8l4-3"/>
      {sideView ? <g>
        <path fill="#f4fbff" d="M8 16Q7 1 21-3Q27 12 15 16Z"/>
        {asleep ? <path d="M13 5q3 4 6 0" stroke="#102653" strokeWidth="2" fill="none" strokeLinecap="round"/> :
          <ellipse cx="17" cy="5" rx="2.3" ry="4" fill="#0c204a"/>}
      </g> : !seated && <g>
        <path fill="#f4fbff" d="M-19 6C-16 1-13-5-7-4Q2-1 10-5Q19-8 22 5C21 21-15 23-19 6"/>
        {asleep ? <path d="M-9 5q4 5 8 0M9 5q4 5 8 0" strokeWidth="2.6" strokeLinecap="round" stroke="#102653" fill="none"/> :
          [-5,13].map(x=><g key={x}>
            <ellipse cx={x} cy="5" rx="3.2" ry="4.5" fill="#0c204a"/>
            <circle cx={x+1} cy="3.4" r="1.2" fill="white"/>
          </g>)}
        <path d="M1 11q3 3 6 0" fill="none" stroke="#122960" strokeWidth="1.6" strokeLinecap="round"/>
      </g>}
    </g>
    <path fill={color} d="M-17 14Q0 19 17 14Q21 17 17 23Q0 28-17 23Q-20 19-17 14"/>
    <path d="M-15 17Q0 21 15 17" fill="none" stroke="white" strokeOpacity=".24" strokeWidth="2"/>
  </g>
}
