import { IntelligenceAgent } from './intelligence-agent.jsx'
import { publicationInfo } from '../shared/publication.js'
import { recommendation, writingTopic } from '../shared/writing-topic.js'
import { Workroom } from './workroom.jsx'
import React from 'react'
import { RecommendationHistory } from './features/topics/history.jsx'
import { FeedbackHistory } from './features/topics/preference.jsx'
import { mapActivity } from './features/topics/map-activity.js'
import { useSourceHealth } from './features/topics/source-map.jsx'
import { Trends } from './features/topics/trends.jsx'
import { dispatchOps, loadSettings, openArticle, radarLatest, runDiscovery, saveSettings, saveTopicFeedback, setDesk, toast, useDesk } from './desk.js'
import { Icon, Modal } from './ui.jsx'
import { Board } from './board.jsx'
import { resolveSources } from '../src/sources.js'
import { SourcePicker } from './sources.jsx'
import { directionOf } from '../src/directions.js'
import { recommendationDirections, recommendationDirection } from './recommendation-directions.js'

import { ScanStage, ReadyStage, PickDetail, IdleStage, ErrorStage } from './features/topics/discovery.jsx'
import { IdeaLibrary } from './features/topics/idea-library.jsx'
import { IdeaDialog, ConfirmDelete } from './features/topics/library.jsx'
export { Dial } from './features/topics/discovery.jsx'

const isToday = iso => {
  if (!iso) return false
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return false
  const now = new Date()
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
}

function acceptIdea(row,result) {
  const idea = row.basis ? recommendation(row,result) : writingTopic(row)
  return {type:'idea.add',idea}
}

export function IdeasPage({ pickDirection, onPickDirection, onPick, onBoard } = {}) {
  const { state, settings, pendingNewIdea: pending } = useDesk()
  const [voting,setVoting]=React.useState(false)
  const dnaId=state?.activeDnaId || state?.dnAs?.[0]?.id || ''
  const feedback={
    entries:(settings?.feedback??[]).filter(f=>f.dnaId===dnaId),
    pending:voting,
    async save(row,action) {
      if (voting) return
      setVoting(true)
      try {
        await saveTopicFeedback(row,action,dnaId)
        toast(action==='clear'?'已撤销反馈':action==='dismiss'?'已隐藏，可在「我的反馈」中撤销':'已记录，下次推荐时生效')
      } catch(error) { toast(error.message,'error') }
      finally { setVoting(false) }
    },
  }
  const [kanban,setKanban]=React.useState(false)
  const [dialog, setDialog] = React.useState(null)
  const [confirm, setConfirm] = React.useState(null)
  const [dir, setDir] = React.useState(() => recommendationDirection(pickDirection ?? settings?.discovery?.direction))
  // 关注词：填了就围绕它扩展检索（热榜排序 + planner 展开 + 联网搜索），不填就只看方向。
  const [kw, setKw] = React.useState(() => settings?.discovery?.keywords ?? '')
  const [showHistory,setShowHistory]=React.useState(false)
  const [historical,setHistorical]=React.useState(false)
  const [result, setResult] = React.useState(null)
  const [scan, setScan] = React.useState(null)
  const [taken, setTaken] = React.useState(() => new Set())
  // 点开的候选详情；busy 是正在建稿的那一条的标题
  const [detail, setDetail] = React.useState(null)
  const [busy, setBusy] = React.useState('')
  const [overview, setOverview] = React.useState([])
  const [role,setRole] = React.useState(null)
  const [hours,setHours] = React.useState('all')
  const [probing, setProbing] = React.useState(true)
  const [tab,setTab] = React.useState('hot')
  const [revision,setRevision] = React.useState(0)
  const [boardId,setBoardId] = React.useState(null)
  const [ready,setReady] = React.useState(Boolean(settings))
  const [reading,setReading] = React.useState(false)
  const [requested,recommend] = React.useState(Boolean(onPick))
  const switchTab = next=>{
    setRole(null)
    setTab(next)
    if (next==='recommend') recommend(true)
  }
  const sources = resolveSources(settings?.discovery?.sources)
  const [srcOpen, setSrcOpen] = React.useState(false)
  // 热源在弹窗里改，点「保存」才落盘：不然改个源名每敲一个字都在存设置。
  const [srcDraft, setSrcDraft] = React.useState(null)
  const [srcBusy, setSrcBusy] = React.useState(false)
  const tried = React.useRef(new Set())
  const alive = React.useRef(true)
  // 每轮扫描一个号：连点两下方向时，先起的那轮收尾不能把后起的那轮界面抹掉。
  const seq = React.useRef(0)

  const ideas = state?.ideas ?? []
  const direction = directionOf(dir)
  React.useEffect(() => () => { alive.current = false }, [])

  // 指令台（⌘K）里点了「记下一个选题」，到这里把输入框打开。
  React.useEffect(() => {
    if (!pending) return
    setTab('pool')
    setDialog({ idea: null })
    setDesk({ pendingNewIdea: false })
  }, [pending])

  // 设置可能比这个页面晚到：拿到就以它保存的方向为准。
  React.useEffect(() => {
    if (!onPick && settings?.discovery?.direction) setDir(recommendationDirection(settings.discovery.direction))
  }, [settings?.discovery?.direction])

  React.useEffect(() => {
    if (!onPick && settings) setKw(settings?.discovery?.keywords ?? '')
  }, [settings?.discovery?.keywords])

  React.useEffect(() => {
    if (settings) return
    loadSettings().catch(() => {}).finally(()=>setReady(true))
  }, [settings])

  /** 把一轮扫描期间的阶段、秒数、检索词摊开：页面靠它转圈。 */
  const watch = React.useCallback(async (target, words = '', force=false) => {
    const token = ++seq.current
    const startedAt = Date.now()
    const tick = setInterval(() => {
      if (!alive.current || token !== seq.current) return
      setScan(row => (row ? { ...row, seconds: Math.round((Date.now() - startedAt) / 1000) } : row))
    }, 500)
    setScan({ direction: target, phase: 'sources', queries: [], banks: [], seconds: 0, sourceCount: null })
    let polling = true
    void (async () => {
      while (polling && alive.current) {
        try {
          const data = await radarLatest(target,words)
          if (!polling || !alive.current || token !== seq.current) return
          setOverview(data.directions ?? [])
          if (!data.running) {
            // 首次状态查询可能早于启动请求返回。
            await new Promise(resolve => setTimeout(resolve, 450))
            continue
          }
          setScan(row => (row && row.direction === target
            ? {
              ...row,
              phase: data.phase ?? row.phase,
              activity:data.activity,
              queries: data.queries?.length ? data.queries : row.queries,
              banks: data.hotlist?.sources?.length ? data.hotlist.sources : row.banks,
              sourceCount: data.sourceCount ?? row.sourceCount,
            }
            : row))
        } catch {
          return
        }
        await new Promise(resolve => setTimeout(resolve, 900))
      }
    })()
    try {
      const done = await runDiscovery({ direction: target, keywords: words, force })
      if (!alive.current || token !== seq.current) return
      setResult(done)
      setOverview(done.directions ?? [])
      // 扫完还留着上一轮的「已在池里」状态没意义，清掉。
      setTaken(new Set())
    } catch (error) {
      if (alive.current && token === seq.current) {
        setResult({ direction: target, ok: false, error: error.message, topics: [], generatedAt: new Date().toISOString() })
      }
    } finally {
      polling = false
      clearInterval(tick)
      if (alive.current && token === seq.current) setScan(null)
    }
  }, [])

  const kwRef = React.useRef(kw)
  kwRef.current = kw
  const startScan = React.useCallback((target,force=false) => {
    setHistorical(false)
    tried.current.add(target)
    watch(target, kwRef.current.trim(),force)
  }, [watch])

  /** 关键词回车 / 点按钮：记进设置（下次进来还在），然后按它重新扩展扫一轮。 */
  const searchKeywords = () => {
    const words = kw.trim()
    if (words !== (settings?.discovery?.keywords ?? '')) {
      saveSettings({ discovery: { ...(settings?.discovery ?? {}), direction: dir, keywords: words } })
        .catch(error => toast(error.message, 'error'))
    }
    startScan(dir)
  }

  // 查看原榜和话题库时不发起模型推荐。
  React.useEffect(() => {
    if (!requested || !ready || (historical && result?.dnaId===dnaId)) return
    if(historical) setHistorical(false)
    const watching=seq.current
    let cancelled = false
    setProbing(true)
    radarLatest(dir,kwRef.current.trim()).then(data => {
      if (cancelled || !alive.current || watching!==seq.current) return
      setOverview(data.directions ?? [])
      if (data.dnaId!=null && data.dnaId!==dnaId) {
        setResult(null)
        if (!tried.current.has(dnaId+'|'+dir)) {
          tried.current.add(dnaId+'|'+dir)
          startScan(dir)
        }
        return
      }
      setResult(data)
      if (data.running) {
        watch(dir,kwRef.current.trim())
        return
      }
      if ((!data.topics?.length || !isToday(data.generatedAt)) && !tried.current.has(dir)) startScan(dir)
    }).catch(error => {if(!cancelled) toast(error.message,'error')}).finally(() => {
      if (alive.current) setProbing(false)
    })
    return () => { cancelled = true }
    // 只在进页面和切方向时跑
  }, [requested, ready, dir, dnaId, startScan, watch])

  const pickDir = id => {
    if (id===dir) {
      if(historical) startScan(id)
      return
    }
    setHistorical(false)
    setResult(null)
    setTaken(new Set())
    onPickDirection?.(id)
    setDir(id)
    // 方向是「这个号往后看什么」的设置，不是页面上的一次性状态：
    // 写回设置，离开选题页再回来还停在这个方向，下一轮扫描也按它来。
    if (!onPickDirection) {
      saveSettings({ discovery: { ...(settings?.discovery ?? {}), direction: id } }).catch(error => toast(error.message, 'error'))
    }
  }

  const take = async row => {
    try {
      await dispatchOps([acceptIdea(row,result)], { label: '收进话题库' })
      setTaken(current => new Set(current).add(row.title))
      setDetail(null)
      toast('已收进话题库')
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  /**
   * 开始创作：记下选题、建好草稿、直接跳进写作页。
   * 这是一步操作而不是两步——点完就该看到稿纸，不该先回池子里再找一遍。
   */
  const begin = async row => {
    if (busy) return
    setBusy(row.title)
    try {
      // 宿主是链接过来的目录，改了 src/ 要等 profile 重组才重新加载。那次重组没发生之前，
      // 它不认 idea.begin —— 这时候退回到「先记选题，再转文章」两条老操作，
      // 让这一次点击也能真的开始写，而不是弹一个看不懂的错。
      const receipt = await dispatchOps([{ ...acceptIdea(row,result), type: 'idea.begin' }], { label: '开始创作' })
        .then(rows => rows.find(item => item.type === 'idea.begin'))
        .catch(async error => {
          if (!/未知操作/.test(error.message ?? '')) throw error
          const [added] = await dispatchOps([acceptIdea(row,result)], { label: '开始创作' })
          if (!added?.id) throw error
          const rows = await dispatchOps([{ type: 'idea.toArticle', id: added.id }], { label: '开始创作' })
          return rows.find(item => item.type === 'idea.toArticle')
        })
      setTaken(current => new Set(current).add(row.title))
      setDetail(null)
      if (receipt?.id) openArticle(receipt.id)
      else toast('草稿已经建好了，去「写作」里找这一篇')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const takeAll = async () => {
    const rest = list.filter(row => !taken.has(row.title) && !ideas.some(i=>i.title===row.title) && !row.duplicate)
    if (!rest.length) return
    try {
      await dispatchOps(rest.map(row=>acceptIdea(row,result)), { label: `收进话题库 ${rest.length} 条` })
      setTaken(current => {
        const next = new Set(current)
        for (const row of rest) next.add(row.title)
        return next
      })
      toast(`已收进话题库 ${rest.length} 条`)
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const write = async idea => {
    try {
      const receipts = await dispatchOps([{ type: 'idea.toArticle', id: idea.id }], { label: '从选题开始写' })
      const receipt = receipts.find(row => row.type === 'idea.toArticle')
      if (receipt?.id) openArticle(receipt.id)
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const refreshOverview = React.useCallback(() => {
    radarLatest(dir).then(data => setOverview(data.directions ?? [])).catch(() => {})
  }, [dir])

  const scanning = Boolean(scan)
  const fresh = result && result.direction === dir && (historical || isToday(result.generatedAt))
  const failed = result && result.direction === dir && isToday(result.generatedAt) && result.ok === false
  const allTopics = fresh && result.topics?.length ? result.topics : []
  const dismissed=new Set(feedback.entries.filter(f=>f.action==='dismiss').map(f=>f.title))
  const list = allTopics.filter(row=>{
    if (dismissed.has(row.title)) return false
    if(hours==='all')return true
    const info=publicationInfo(recommendation(row,result))
    if(!info)return hours==='unknown'
    if(hours==='unknown')return false
    return Date.now()-Date.parse(info.date)<=Number(hours)*3600000 && Date.parse(info.date)<=Date.now()
  })

  const beginLabel = onPick ? '选用热点' : '开始创作'
  const beginRecommendation = onPick ? row=>onPick(recommendation(row,result)) : begin
  const activity = scan?.activity ?? result?.activity ?? []
  const recommendations = <>
    <div className="gz-history-bar">
      <span>{historical?'历史推荐':result?.cached?'已复用今日推荐':'智能选题'}{result?.generatedAt && fresh ? ' · '+new Date(result.generatedAt).toLocaleString('zh-CN') : ''}</span>
      <button type="button" className="gz-linkbtn" disabled={scanning} onClick={()=>setShowHistory(true)}>推荐历史</button>
    </div>
    {result?.saveWarning && <p role="alert">{result.saveWarning}</p>}
    {showHistory && <RecommendationHistory onClose={()=>setShowHistory(false)}
      onSelect={record=>{
        seq.current++
        setShowHistory(false);setHistorical(true);setResult(record);setDir(record.direction)
        setKw(record.keywords||'');setHours('all');setTaken(new Set());setDetail(null)
      }}
      onDeleted={id=>{if(id===result?.recordId){setHistorical(false);setResult(null);setDetail(null)}}}/>}
    <FeedbackHistory feedback={feedback}/>
    <div className="gz-intel-filters">
      <label>资讯发布时间 <select value={hours} onChange={e=>setHours(e.target.value)}>
        {[['all','全部'],['6','近 6 小时'],['24','近 24 小时'],['72','近 3 天'],['168','近 7 天'],['unknown','日期不明']].map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
      {result?.model && <span>本轮模型 {result.model}</span>}
    </div>
        <div className="gz-dirs-bar">
          <form className="gz-dirs-kw" onSubmit={event => { event.preventDefault(); searchKeywords() }}>
            <label>
              <Icon name="search" size={14} />
              <input
                value={kw}
                onChange={event => setKw(event.target.value)}
                placeholder="输入关键词，回车围绕它扩展搜索"
                aria-label="关键词扩展搜索"
                maxLength={120}
              />
            </label>
            <button type="submit" className="gz-btn is-small" disabled={scanning}>扩展搜索</button>
          </form>
          <nav className="gz-dirs" aria-label="热点方向">
            {recommendationDirections.map(row => {
              const cached = overview.find(item => item.direction === row.id)
              return (
                <button
                  key={row.id}
                  type="button"
                  className={dir === row.id ? 'is-on' : ''}
                  aria-pressed={dir === row.id}
                  onClick={() => pickDir(row.id)}
                >
                  {row.label}
                  {cached?.count ? <i title="今天扫过" /> : null}
                </button>
              )
            })}
          </nav>
        </div>

        <section className="gz-radar" aria-live="polite">
          {scanning ? <ScanStage scan={scan} /> : null}
          {!scanning && list.length ? (
            <ReadyStage
              result={{...result,topics:list}}
              direction={direction}
              feedback={feedback} taken={new Set([...taken,...ideas.map(i=>i.title)])}
              busy={busy}
              onOpen={row => setDetail(row)}
              beginLabel={beginLabel} onBegin={beginRecommendation}
              onScan={() => startScan(dir,true)}
              onTakeAll={onPick ? null : takeAll}
            />
          ) : null}
          {!scanning && !list.length && failed ? <ErrorStage message={result.error} onBoard={onBoard ?? (()=>switchTab('hot'))} onScan={() => startScan(dir,true)} /> : null}
          {!scanning && allTopics.length>0 && !list.length && <div className="gz-board-note">
            {allTopics.every(row=>dismissed.has(row.title))?'本轮选题已全部隐藏，可在「我的反馈」中撤销。':'这个时间范围暂无可用材料，可切换时间范围。'}
            <button className="gz-linkbtn" onClick={()=>startScan(dir,true)}>重新推荐</button>
          </div>}
          {!scanning && !allTopics.length && !failed ? (
            <IdleStage
              direction={direction}
              scanning={probing}
              tried={tried.current.has(dir)}
              onScan={() => startScan(dir,true)}
            />
          ) : null}
        </section>

      {detail ? (
        <PickDetail
          row={detail} topic={recommendation(detail,result)}
          direction={direction}
          busy={busy === detail.title}
          onClose={() => setDetail(null)}
          beginLabel={beginLabel} onBegin={beginRecommendation}
          onCollect={onPick ? null : take}
        />
      ) : null}
  </>
  const recommendationView = role ? <IntelligenceAgent role={role} activity={activity}
    generatedAt={scan ? null : result?.generatedAt} sources={result?.professional}
    onBack={()=>setRole(null)}/> : recommendations
  const [collecting,setStarted]=React.useState(null)
  const setCollecting=React.useCallback(busy=>setStarted(busy?Date.now():null),[])
  const [pulse,setPulse]=React.useState(null)
  const onMatch=React.useCallback((ids,label,error=false)=>{
    setPulse(label?{ids,label,error,token:performance.now()}:null)
  },[])
  React.useEffect(()=>{
    if(!pulse)return
    const timer=setTimeout(()=>setPulse(null),1550)
    return ()=>clearTimeout(timer)
  },[pulse])
  React.useEffect(()=>setPulse(null),[tab,boardId])
  const {health,fallback}=useSourceHealth(ready && !onPick && tab!=='recommend',JSON.stringify(settings?.discovery?.sources),reading || collecting)
  if (onPick) return recommendationView

  const active = sources.find(row=>row.id===boardId) ?? sources[0]
  const map=mapActivity({tab,sources,health,fallback,active:active?.id,reading,collecting,scan,feedback:pulse})
  const showBoard = id=>{setBoardId(id); switchTab('hot')}
  const marks = {baidu:'百',toutiao:'头',douyin:'♪',ithome:'IT',sspai:'π',douban:'豆'}
  return (
    <Workroom wide={tab==='pool' && kanban} title="热点追踪" note={tab==='pool' && kanban?'拖动选题调整阶段':tab==='recommend'?'点击角色查看处理过程':'点击站点查看榜单'}
      status={collecting ? '正在采集榜单' : scanning ? '正在搜集选题' : reading ? '读取榜单中' : sources.length+' 个热源'}
      working={map.working} mapLabel={map.label} flash={map.flash} nodes={map.nodes.map(row=>({...row,mark:marks[row.id]}))}
      active={tab==='hot' ? active?.id : role} onSelect={tab==='recommend' ? setRole : showBoard}
      onAgent={()=>switchTab('recommend')} agentLabel="查看智能推荐"
      tabs={[
        ['hot','热门榜单','按平台查看原站榜单，了解各个平台现在什么最热门。'],
        ['trends','事件趋势','把多个来源报道的同一件事放在一起，查看排名变化和 GitHub 项目的 Star 增长。'],
        ['recommend','智能推荐','AI 结合你的账号定位、关注方向和已采集的材料，推荐值得写的选题和切入角度。'],
        ['pool','话题库 · '+ideas.length],
      ]}
      tab={tab} onTab={switchTab}
      action={<button type="button" className="gz-btn is-small" onClick={() => { setSrcDraft(settings?.discovery?.sources ?? null); setSrcOpen(true) }}>
        <Icon name="settings" size={14} />管理热源
      </button>}>
      <div hidden={tab!=='hot'}>
        {ready && <Board visible={tab==='hot'} key={revision+JSON.stringify(settings?.discovery?.sources)} sources={sources} ideas={ideas} onTake={take} onBegin={begin} busy={busy}
          id={active?.id} setId={showBoard} onLoading={setReading} onMatch={onMatch}/>}
      </div>
      {tab==='trends' && <Trends key={JSON.stringify(settings?.discovery?.sources)} ideas={ideas} busy={busy}
        onTake={take} onBegin={begin} sourceHealth={health} onMatch={onMatch} onCollecting={setCollecting} onRefresh={()=>setRevision(value=>value+1)}/>}
      {tab==='recommend' && recommendationView}

      {tab==='pool' && <IdeaLibrary ideas={ideas} articles={state?.articles??[]} health={health} onCollecting={setCollecting} onMatch={onMatch} board={kanban}
        setBoard={setKanban} onEdit={idea=>setDialog({idea})} onDelete={idea=>setConfirm({idea})} onWrite={write}/>}
      {srcOpen ? (
        <Modal
          title="热源"
          subtitle="这一轮从哪几个榜取题。改完保存，下一轮扫描就按新的来。"
          onClose={() => setSrcOpen(false)}
          width={620}
          footer={(
            <>
              <button type="button" className="gz-linkbtn" onClick={() => setSrcOpen(false)}>取消</button>
              <button
                type="button"
                className="gz-btn is-primary"
                disabled={srcBusy}
                onClick={async () => {
                  setSrcBusy(true)
                  try {
                    await saveSettings({ discovery: { sources: srcDraft ?? settings?.discovery?.sources } })
                    setSrcOpen(false)
                    refreshOverview()
                  } catch (error) {
                    toast(error.message, 'error')
                  } finally {
                    setSrcBusy(false)
                  }
                }}
              >
                {srcBusy ? '保存中…' : '保存'}
              </button>
            </>
          )}
        >
          <SourcePicker
            value={srcDraft ?? settings?.discovery?.sources}
            onChange={next => setSrcDraft(next)}
          />
        </Modal>
      ) : null}
      {dialog ? <IdeaDialog articles={state?.articles??[]} idea={dialog.idea} onClose={() => { setDialog(null); refreshOverview() }} /> : null}
      {confirm ? <ConfirmDelete idea={confirm.idea} onClose={() => setConfirm(null)} /> : null}
    </Workroom>
  )
}
