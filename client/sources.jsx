// 热源：内置榜 + 自己加的榜。这里是唯一的编辑入口，设置页和选题页共用同一块。
// 规则只有一条——每个源都得能当场试抓出东西来，否则就是给页面加了一个点了没反应的开关。
import React from 'react'
import { loadTopicSources, probeTopicSource, toast } from './desk.js'
import { Field, Icon } from './ui.jsx'

const FORMATS = [
  { id: 'json', label: 'JSON 接口' },
  { id: 'html', label: 'HTML 页面' },
  { id: 'text', label: '纯文本行' },
]

const EMPTY_DRAFT = { name: '', url: '', format: 'json', path: '', title: '', heat: '', pattern: '' }

const hostOf = url => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** 内置源的开关。关掉的源这一轮就不抓——不喜欢的榜不该占你一秒钟的等待。 */
function PresetGrid({ presets, onToggle, busy }) {
  return (
    <div className="gz-src-presets">
      {presets.map(row => (
        <button
          key={row.id}
          type="button"
          className={`gz-src-chip${row.enabled ? ' is-on' : ''}`}
          aria-pressed={row.enabled}
          onClick={() => onToggle(row.id, !row.enabled)}
          disabled={busy}
        >
          <b>{row.name}</b>
          <small>{row.note || '内置榜'}</small>
          <i className="gz-src-dot" />
        </button>
      ))}
    </div>
  )
}

/** 试抓结果：先看到真东西再决定要不要留。 */
function ProbeResult({ probe }) {
  if (!probe) return null
  if (!probe.ok) {
    return (
      <p className="gz-src-probe is-bad">
        <Icon name="alert" size={13} />
        {probe.error || '没读出条目'}
      </p>
    )
  }
  return (
    <div className="gz-src-probe">
      <b>抓到 {probe.count} 条{probe.ms ? ` · ${(probe.ms / 1000).toFixed(1)}s` : ''}</b>
      <ul>
        {(probe.samples ?? []).map(row => (
          <li key={row.title}>
            {row.title}
            {row.heat ? <em>{row.heat}</em> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 加一个源 / 改一个源的表单。地址是必填，别的都能空着让程序自己猜。 */
function SourceForm({ draft, setDraft, onCancel, onSubmit, busy, editing }) {
  const update = key => event => setDraft(row => ({ ...row, [key]: event.target.value }))
  const ready = /^https?:\/\/\S+$/i.test(draft.url.trim())
  return (
    <form
      className="gz-src-form"
      onSubmit={event => {
        event.preventDefault()
        if (ready) onSubmit()
      }}
    >
      <Field label="榜单地址" hint="热榜接口或列表页，必须是 http(s)。抓取不带你的登录状态。">
        <input autoFocus={!editing} value={draft.url} onChange={update('url')} placeholder="https://example.com/api/hot" maxLength={500} required />
      </Field>
      <div className="gz-form-grid">
        <Field label="名字" hint="留空就用域名。">
          <input value={draft.name} onChange={update('name')} placeholder={hostOf(draft.url) || '我的榜'} maxLength={24} />
        </Field>
        <Field label="格式">
          <select value={draft.format} onChange={update('format')}>
            {FORMATS.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
          </select>
        </Field>
      </div>
      {draft.format === 'json' ? (
        <div className="gz-form-grid">
          <Field label="条目所在路径" hint="用点号走进字段，例如 data.cards.0.content。留空会自动找一层里的数组。">
            <input value={draft.path} onChange={update('path')} placeholder="data.realtime" maxLength={120} />
          </Field>
          <Field label="标题字段" hint="留空就依次试 title / word / name / query。">
            <input value={draft.title} onChange={update('title')} placeholder="word" maxLength={40} />
          </Field>
        </div>
      ) : null}
      {draft.format === 'html' ? (
        <Field label="匹配规则" hint="一条正则，用命名分组 (?<title>…) 取标题，可选 (?<link>…) 和 (?<heat>…)。">
          <input value={draft.pattern} onChange={update('pattern')} placeholder='<a href="(?<link>[^"]+)"[^>]*>(?<title>[^<]+)</a>' maxLength={400} />
        </Field>
      ) : null}
      <div className="gz-src-form-foot">
        <button type="button" className="gz-linkbtn" onClick={onCancel}>取消</button>
        <button type="submit" className="gz-btn is-primary is-small" disabled={!ready || busy}>{busy ? '试抓中…' : editing ? '保存这个源' : '先试抓一下'}</button>
      </div>
    </form>
  )
}

/**
 * 热源编辑面板。受控：改完通过 onChange 交回去，由外面决定什么时候存。
 * 试抓是独立的——草稿不用先保存也能试。
 */
export function SourcePicker({ value, onChange, busy = false }) {
  const sources = value ?? { enabled: {}, custom: [], limit: 40 }
  const [catalog, setCatalog] = React.useState(null)
  const [draft, setDraft] = React.useState(null)
  const [probe, setProbe] = React.useState({}) // 源 id（或 'draft'）-> 试抓结果
  const [probing, setProbing] = React.useState('')

  React.useEffect(() => {
    let alive = true
    loadTopicSources().then(data => { if (alive) setCatalog(data) }).catch(() => {})
    return () => { alive = false }
    // 只在挂载时取一次：之后的开关状态以受控的 value 为准
  }, [])

  const presets = (catalog?.presets ?? []).map(row => ({
    ...row,
    enabled: sources.enabled?.[row.id] ?? row.enabled,
  }))
  const custom = sources.custom ?? []

  const toggle = (id, on) => onChange({ ...sources, enabled: { ...sources.enabled, [id]: on } })

  const runProbe = async (key, payload) => {
    setProbing(key)
    try {
      const result = await probeTopicSource(payload)
      setProbe(row => ({ ...row, [key]: result }))
    } catch (error) {
      setProbe(row => ({ ...row, [key]: { ok: false, error: error.message } }))
    } finally {
      setProbing('')
    }
  }

  const saveDraft = async () => {
    const next = {
      ...sources,
      custom: [...custom, { ...draft, url: draft.url.trim(), name: draft.name.trim() || hostOf(draft.url) }],
    }
    await onChange(next)
    setDraft(null)
  }

  const removeCustom = id => {
    onChange({ ...sources, custom: custom.filter(row => row.id !== id) })
  }

  return (
    <div className="gz-src">
      <div className="gz-src-head">
        <div>
          <b>内置榜</b>
          <small>点一下开关。关掉的这一轮就不抓，不会拖慢扫描。</small>
        </div>
        <span className="gz-src-count">{presets.filter(row => row.enabled).length} / {presets.length}</span>
      </div>
      <PresetGrid presets={presets} onToggle={toggle} busy={busy} />
      <div className="gz-src-row">
        {presets.filter(row => row.enabled).map(row => (
          <div key={row.id} className="gz-src-line">
            <span>{row.name}</span>
            <ProbeResult probe={probe[row.id]} />
            <button type="button" className="gz-linkbtn" disabled={probing === row.id} onClick={() => runProbe(row.id, { id: row.id })}>
              {probing === row.id ? '抓取中…' : '试抓'}
            </button>
          </div>
        ))}
      </div>

      <div className="gz-src-head is-second">
        <div>
          <b>自己加的源</b>
          <small>最多 8 个。有榜单地址就能加，index 页、榜单接口都行。</small>
        </div>
        {draft ? null : (
          <button type="button" className="gz-btn is-small" onClick={() => { setDraft({ ...EMPTY_DRAFT }); setProbe(row => ({ ...row, draft: null })) }}>
            <Icon name="plus" size={14} />加一个源
          </button>
        )}
      </div>

      {custom.length ? (
        <ul className="gz-src-custom">
          {custom.map(row => (
            <li key={row.id}>
              <div className="gz-src-custom-main">
                <input
                  aria-label="源名称"
                  value={row.name}
                  onChange={event => onChange({ ...sources, custom: custom.map(item => (item.id === row.id ? { ...item, name: event.target.value } : item)) })}
                  maxLength={24}
                />
                <small title={row.url}>{hostOf(row.url)} · {FORMATS.find(f => f.id === row.format)?.label ?? row.format}</small>
              </div>
              <ProbeResult probe={probe[row.id]} />
              <div className="gz-src-custom-acts">
                <button type="button" className="gz-linkbtn" disabled={probing === row.id} onClick={() => runProbe(row.id, { id: row.id })}>
                  {probing === row.id ? '抓取中…' : '试抓'}
                </button>
                <button type="button" className="gz-linkbtn" onClick={() => { setDraft({ ...row }); setProbe(current => ({ ...current, draft: null })) }}>
                  编辑
                </button>
                <button type="button" className="gz-linkbtn is-danger" onClick={() => removeCustom(row.id)}>删除</button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="gz-src-empty">还没有自定义源。内置榜不合胃口就自己加一个——比如你所在行业的垂直榜单。</p>
      )}

      {draft ? (
        <SourceForm
          draft={draft}
          setDraft={setDraft}
          editing={Boolean(draft.id)}
          busy={probing === 'draft'}
          onCancel={() => { setDraft(null); setProbe(row => ({ ...row, draft: null })) }}
          onSubmit={async () => {
            // 先试抓：抓不出东西就别存，省得以后在扫描里怀疑是哪一步坏了。
            setProbing('draft')
            let result
            try {
              result = await probeTopicSource({ source: draft })
            } catch (error) {
              result = { ok: false, error: error.message }
            } finally {
              setProbing('')
            }
            setProbe(row => ({ ...row, draft: result }))
            if (result.ok) {
              if (draft.id) {
                await onChange({ ...sources, custom: custom.map(item => (item.id === draft.id ? { ...item, ...draft } : item)) })
                setDraft(null)
              } else {
                await saveDraft()
              }
            } else {
              toast(result.error || '这个地址没读出条目', 'error')
            }
          }}
        />
      ) : null}
      {probe.draft && !draft ? <ProbeResult probe={probe.draft} /> : null}

      <Field label="一轮最多交给模型的条数" hint="多源聚合后截断到这里。条数越多，模型越容易挑花眼。">
        <select value={sources.limit ?? 40} onChange={event => onChange({ ...sources, limit: Number(event.target.value) })}>
          {[20, 30, 40, 60, 80].map(count => <option key={count} value={count}>{count} 条</option>)}
        </select>
      </Field>
    </div>
  )
}

/** 选题页上那一行：现在在抓哪几个榜，用的是它们的真名。点「调整」才展开面板。 */
export function SourceLine({ sources, onOpen }) {
  const custom = sources?.custom ?? []
  const [catalog, setCatalog] = React.useState(null)

  React.useEffect(() => {
    let alive = true
    loadTopicSources().then(data => { if (alive) setCatalog(data) }).catch(() => {})
    return () => { alive = false }
    // 名字只在挂载时取一次；开关状态跟着 sources 走
  }, [])

  const presetNames = (catalog?.presets ?? [])
    .filter(row => sources?.enabled?.[row.id] ?? row.enabled)
    .map(row => row.name)
  const names = [...presetNames, ...custom.map(row => row.name).filter(Boolean)]

  return (
    <div className="gz-src-line-quiet">
      <Icon name="layers" size={13} />
      <span className="gz-src-line-names" title={names.join('、')}>
        {names.length ? names.join(' · ') : '还没开任何热源'}
      </span>
      <span className="gz-src-line-total">{names.length} 源</span>
      <button type="button" className="gz-linkbtn" onClick={onOpen}>调整</button>
    </div>
  )
}
