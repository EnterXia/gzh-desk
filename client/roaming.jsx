import React from 'react'

// 路线与办公室共用 640 × 560 坐标，终点是两人面对面的位置。
const visits = [
  [[2,[356,336],[382,350]], [3,[480,336],[450,350]]],
  [[4,[210,503],[207,334],[200,197]], [2,[225,320],[222,246],[268,197]]],
  [[3,[416,327],[416,194],[381,168]], [1,[474,151],[451,168]]],
  [[4,[348,503],[380,507]], [2,[414,326],[416,405],[450,507]]],
]

export function useRoaming(occupants) {
  const [trip, setTrip] = React.useState(null)
  const stage = React.useRef(null)
  const [height,setHeight] = React.useState(560)
  React.useLayoutEffect(()=>{
    const observer = new ResizeObserver(([{contentRect:{width,height}}])=>{
      if (width > 0) setHeight(Math.max(560,Math.round(640*height/width)))
    })
    observer.observe(stage.current)
    return ()=>observer.disconnect()
  },[])
  const available = occupants.map(({mode})=>mode==='wait'||mode==='done'?'1':'0').join('')
  const free = React.useRef(available)
  const motion = React.useRef(null)
  React.useLayoutEffect(()=>{
    free.current = available
    if (trip?.pair.some(([slot])=>available[slot]!=='1')) motion.current?.recall?.()
  },[available,trip])

  React.useEffect(()=>{
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let timer, next = 0
    const invite = () => {
      if (reduced.matches) return
      if (stage.current?.getClientRects().length && !document.hidden) {
        for (let i=0; i<visits.length; i++) {
          const pair = visits[next++ % visits.length]
          if (pair.every(([slot])=>free.current[slot]==='1' &&
              !stage.current.querySelectorAll('.gz-desk')[slot].matches(':hover,:focus-visible'))) {
            setTrip({pair})
            return
          }
        }
      }
      timer = setTimeout(invite,2500)
    }
    const reset = () => {
      clearTimeout(timer)
      setTrip(null)
      if (!reduced.matches) timer = setTimeout(invite,1100)
    }
    motion.current = {schedule:()=>{timer=setTimeout(invite,2600)}}
    reduced.addEventListener('change',reset)
    reset()
    return ()=>{
      clearTimeout(timer)
      reduced.removeEventListener('change',reset)
      motion.current = null
    }
  },[height])

  React.useLayoutEffect(()=>{
    if (!trip || !motion.current) return
    const root = stage.current
    const group = motion.current
    const actors = [...root.querySelectorAll('.gz-roamer')]
    const walks = actors.map((actor,i)=>{
      const [slot,...points] = trip.pair[i]
      const {x,y} = positionFor(slot)
      const path = [[x,y+120],...points]
      const frames = path.map(([px,py])=>({
        transform:'translate('+((px-38)/76*100)+'%,'+((floorY(py,height)-99)/104*100)+'%)',
      }))
      actor.style.setProperty('--facing',points[0][0]>x?1:-1)
      return actor.animate(frames,{duration:Math.max(1050,points.length*690),fill:'both',easing:'ease-in-out'})
    })
    let timer, returning = false, disposed = false, urgentReturn = false
    const seated = () => {
      if (disposed) return
      disposed = true
      clearTimeout(timer)
      setTrip(null)
      group.schedule()
    }
    const home = urgent => {
      if (returning && !urgent) return
      clearTimeout(timer)
      returning = true
      urgentReturn = urgent
      actors.forEach((actor,i)=>{
        actor.dataset.action = 'return'
        const walk = walks[i]
        walk.playbackRate = urgent ? -4 : -1
        if (walk.currentTime > 0) walk.play()
        else walk.pause()
      })
      // 即使后台页面停止绘制，也不让任务工位长期显示空座。
      if (urgent) timer = setTimeout(seated,560)
    }
    group.recall = ()=>home(true)
    walks.forEach((walk,i)=>{
      walk.onfinish = ()=>{
        if (disposed) return
        if (returning) {
          if (walks.every(w=>w.currentTime<=0)) seated()
          return
        }
        actors[i].dataset.action = 'wait'
        if (actors.every(a=>a.dataset.action==='wait')) {
          actors.forEach(a=>{a.dataset.action='talk'})
          timer=setTimeout(()=>{
            if (!actors.some(a=>a.matches(':hover'))) home(false)
            else timer=null
          },3400)
        }
      }
    })
    const hover = e=>{
      if (urgentReturn || !e.target.closest('.gz-roamer')) return
      if (e.type==='pointerout' && timer===null && actors[0].dataset.action==='talk') {
        home(false)
        return
      }
      walks.forEach(w=>{if (w.playState!=='finished') e.type==='pointerover'?w.pause():w.play()})
    }
    root.addEventListener('pointerover',hover)
    root.addEventListener('pointerout',hover)
    return ()=>{
      disposed=true
      clearTimeout(timer)
      root.removeEventListener('pointerover',hover)
      root.removeEventListener('pointerout',hover)
      walks.forEach(w=>w.cancel())
      group.recall=null
    }
  },[trip])
  return {stage,height,pair:trip?.pair ?? []}
}

// 按三排座位分配余高，走动路径以座椅下方的落脚点为基准。
function floorY(y,height) {
  const row = Math.max(0,Math.min(2,(y-140)/179))
  return y+(row+0.5)*(height-560)/3
}

export function positionFor(slot,height=560) {
  return { x:309+(slot%2)*213, y:floorY(140+Math.floor(slot/2)*179,height)-120 }
}

export function Roamer({desk,index,color,select}) {
  return <button type="button" className="gz-roamer" tabIndex={-1} data-side={index}
    style={{'--face':index?-1:1,'--reply':index?'-1.6s':'0s'}}
    onClick={()=>select(desk.id)} aria-label={'进入'+desk.name}>
    <span>{desk.name}</span>
    <svg viewBox="0 0 76 104" aria-hidden="true">
      <ellipse cx="35" cy="98" rx="24" ry="5" fill="#263043" opacity=".12"/>
      <g className="gz-stride">
        <path d="M26 78Q5 81 10 61" stroke="#1a1c23" strokeWidth="6" fill="none" strokeLinecap="round"/>
        {[-1,1].map(side=><g key={side} className="gz-shoe" style={{animationDelay:side<0?'-.22s':'0s'}}>
          <path d={'M'+(38+side*7)+' 75v19h4'} fill="none" stroke="#15171e" strokeWidth="10" strokeLinecap="round"/>
        </g>)}
        <g className="gz-bounce">
          <path d="M22 81Q19 41 37 42Q56 41 54 81Z" fill="#1b1d24"/>
          <path d="M27 58L19 73M49 58L60 69" stroke="#171922" strokeWidth="8" fill="none" strokeLinecap="round"/>
          <path d="M17 33L16 18Q16 16 19 18L28 24Q36 21 46 24L56 17Q59 16 59 19L58 34C66 60 10 60 17 33" fill="#16181e"/>
          {[34,50].map(x=><g key={x}><ellipse cx={x} cy="37" rx="4.7" ry="6" fill="white"/><circle cx={x+1.7} cy="37" r="2.8"/></g>)}
          <path d="M19 48Q38 54 56 48V56Q39 62 19 56ZM24 55L17 69L25 72L31 56" fill={color}/>
        </g>
      </g>
    </svg>
    <i aria-hidden="true">•••</i>
  </button>
}
