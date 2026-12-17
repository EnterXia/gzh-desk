// 坐标用百分比，节点的点击区域按实际像素测算，避免拖窄面板后互相遮挡。
function ring(count,rx,ry,offset) {
  return Array.from({length:count},(_,i)=>{
    const angle=2*Math.PI*(i+offset)/count
    return [50+rx*Math.sin(angle),50-ry*Math.cos(angle)]
  })
}

function fits(positions,width,height,w,h,center) {
  return positions.every(([x,y],i)=>{
    const dx=Math.abs(x-50)*width/100,dy=Math.abs(y-50)*height/100
    if(dx+(w+6)/2>width/2 || dy+(h+8)/2>height/2) return false
    if(dx<(w+Math.max(108,center))/2+3 && dy<(h+center*.8+30)/2+3) return false
    return positions.slice(0,i).every(([a,b])=>
      Math.abs(x-a)*width/100>=w+3 || Math.abs(y-b)*height/100>=h+5)
  })
}

export function sourceLayout(count,width,height) {
  width=Math.max(width,1)
  height=Math.max(height,1)
  const dense=count>12
  const inner=dense?Math.round(count*.36):0
  const outer=count-inner
  const size=Math.min(width,height)
  const center=Math.min(size*(dense ? .235 : .34),220)
  const maxIcon=Math.min(dense?46:62,Math.round(size*(dense ? .072 : .098)))
  // 优先在单环或交错双环中保留图标、来源名称、状态和条数。
  for(let icon=maxIcon;icon>=26;icon-=2) {
    const font=Math.max(10,Math.min(15,Math.round(icon*.14+6.5)))
    const w=font*6.9,h=icon+font*2.6+10
    const rx=50-(w/2+7)*100/width,ry=50-(h/2+10)*100/height
    const positions=ring(outer,rx,ry,outer%2 ? 0 : .5)
    if(inner) positions.push(...ring(inner,rx*.58,ry*.58,outer%2 || inner%2===0 ? .5 : 0))
    if(fits(positions,width,height,w,h,center)) return {positions,w,icon,font,center,mode:dense?'double':'ring'}
  }
  // 狭小空间改用上下两组紧凑节点，给中央观察员留出独立的区域。
  const capacity=Math.max(2,Math.floor(width/78))
  const half=Math.ceil(count/2)
  const rows=Math.ceil(half/capacity) || 1
  const cols=Math.ceil(half/rows) || 1
  const middle=Math.min(height*.29,center*.8+36)
  const band=(height-middle)/2
  const rowHeight=band/rows
  const positions=Array.from({length:count},(_,i)=>{
    const top=i<half, index=top?i:i-half
    const total=top?half:count-half
    const row=Math.floor(index*rows/total)
    const first=Math.ceil(row*total/rows)
    const columns=Math.ceil((row+1)*total/rows)-first
    const x=50+(index-first-(columns-1)/2)*100/cols
    const y=(row+.5)*rowHeight+(top?0:height-band)
    return [x,y*100/height]
  })
  const icon=Math.max(0,Math.min(38,Math.floor(rowHeight-45)))
  return {positions,w:width/cols-6,center:Math.max(0,Math.min(center,(middle-26)/.8)),
    font:rowHeight>=42?12:10,icon:icon>=24?icon:0,mode:rowHeight>=40?'grid':'compact'}
}
