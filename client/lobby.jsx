// 总办公室：一间办公室，三张工位。点一位同事，进他的屋子。
// 工位旁的数字都来自真实状态，不编造进度。
import React from 'react'
import { Desk, Room, deskWidth } from './office.jsx'
import { setView, useDesk } from './desk.js'

// 与 src/dna-ai.js 的 DNA_STAGES 对齐：read → l1 → l2 → l3l5 → l6 → writing
export const DNA_STAGES = { prepare: '准备语料', starting: '准备语料', read: '读稿', l1: '语言层', l2: '结构层', l3l5: '选题与认知', l6: '视觉层', writing: '整合写作总纲', done: '收尾' }

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const ROOM_TONE = { write: '#2b58cc', ideas: '#96600c', dna: '#9c3c73' }

export function OfficeHome() {
  const { state, dnaJobs } = useDesk()
  const articles = state?.articles ?? []
  const ideas = state?.ideas ?? []
  const dnAs = state?.dnAs ?? []
  const job = dnAs.map(row => dnaJobs?.[row.id]).find(row => row?.status === 'running') ?? null
  const writing = articles.filter(row => row.status === 'drafting' || row.status === 'review').length
  const pct = job && job.total > 0 && Number.isFinite(job.index) ? Math.round(Math.min(1, job.index / job.total) * 100) : null
  const now = new Date()

  const uid = React.useId().replace(/:/g, '')
  const stage = React.useRef(null)
  const [height, setHeight] = React.useState(560)
  React.useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: { width, height: measured } }]) => {
      if (width > 0) setHeight(Math.max(560, Math.round(640 * measured / width)))
    })
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])

  const stations = [
    {
      id: 'write', seat: 'chief', name: '主编', slot: 0, x: 416, y: 26, mode: 'chief',
      note: writing ? `${writing} 篇在写` : articles.length ? `${articles.length} 篇稿件` : '待命',
      title: '主编：阿 Q 带着策划、主笔、修订、标题和审校，从提纲写到可发。',
    },
    {
      id: 'ideas', seat: 'topics', name: '选题观察室', slot: 1, x: 300, y: 330, mode: 'wait',
      note: ideas.length ? `${ideas.length} 条选题` : '还没有选题',
      title: '选题观察室：每天从热榜里挑一个值得写的角度。',
    },
    {
      id: 'dna', seat: 'dna', name: '蒸馏实验室', slot: 2, x: 532, y: 330, mode: job ? 'live' : 'wait',
      note: `${dnAs.length} 份 DNA`,
      title: job ? `${DNA_STAGES[job.stage] ?? '蒸馏中'}${pct != null ? ` ${pct}%` : ''}` : '进入蒸馏实验室，管理 DNA 和默认写作风格。',
    },
  ]

  return (
    <div className="gz-page gz-lobby">
      <header className="gz-page-head">
        <div>
          <span className="gz-eyebrow">{`${now.getMonth() + 1} 月 ${now.getDate()} 日 ${WEEK[now.getDay()]}`}</span>
          <h1>杂志社编辑部</h1>
          <p>点击主编查看写作日历，或进入观察室选题、去实验室蒸馏写作风格。</p>
        </div>
      </header>
      <div
        ref={stage} className="gz-office gz-lobby-office"
        style={{ aspectRatio: '640/560' }} role="group" aria-label="总办公室"
      >
        <Room uid={uid} height={height} />
        {stations.map(station => {
          const style = {
            left: (station.x - deskWidth / 2) / 640 * 100 + '%',
            top: station.y / height * 100 + '%',
            width: deskWidth / 640 * 100 + '%',
            aspectRatio: '160/136',
            '--room': ROOM_TONE[station.id],
            '--delay': `-${station.slot * 0.61}s`,
          }
          return (
            <button
              key={station.id}
              type="button"
              className="gz-desk gz-lobby-desk"
              data-mode={station.mode}
              style={style}
              title={station.title}
              aria-label={`进入${station.name}，${station.note}`}
              onClick={() => setView(station.id)}
            >
              <Desk uid={uid} id={station.seat} slot={station.slot} mode={station.mode} />
              <span>
                {station.name}<b>{station.note}</b><b aria-hidden="true">›</b>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
