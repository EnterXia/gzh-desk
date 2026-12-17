import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceLayout} from '../client/features/topics/source-layout.js'
import {SOURCE_PRESETS,MAX_CUSTOM} from '../src/sources.js'

test('十个来源同环、全部预设双环，热源无需翻页',()=>{
  assert.equal(sourceLayout(10,630,789).mode,'ring')
  assert.equal(sourceLayout(SOURCE_PRESETS.length,630,789).mode,'double')
  assert.equal(sourceLayout(26,346,320).mode,'compact')
})

test('拖窄面板或启用所有自定义源，仍为每个来源保留独立可见的位置',()=>{
  for(const [width,height] of [[260,380],[346,320],[430,789],[610,350],[630,789],[940,550]]) {
    for(let n=0;n<=SOURCE_PRESETS.length+MAX_CUSTOM;n++) {
      const {positions,w,icon,font,mode}=sourceLayout(n,width,height)
      assert.equal(positions.length,n)
      const h=mode==='compact'?19:icon ? icon*.92+font*2.6+9 : font*2.6+6
      for(const [i,[x,y]] of positions.entries()) {
        assert.ok(Math.min(x,100-x)*width/100>=w/2)
        assert.ok(Math.min(y,100-y)*height/100>=h/2)
        for(const [a,b] of positions.slice(0,i)) {
          assert.ok(Math.abs(x-a)*width/100>=w || Math.abs(y-b)*height/100>=h,
            [width,height,n,mode,i].join('/'))
        }
      }
    }
  }
})
