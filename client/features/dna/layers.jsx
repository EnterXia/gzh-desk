import { guideSections } from '../../guide.js'
import { renderHtmlBlocks } from '../../../shared/markdown.js'
import { styleText } from '../../../shared/style-text.js'
import React from 'react'
import { dispatchOps, toast } from '../../desk.js'
import { Icon, Modal, Prose } from '../../ui.jsx'

export function LayerGuide({ markdown, tab }) {
  const sections = React.useMemo(()=>guideSections(markdown,tab),[markdown,tab])
  const [open,setOpen] = React.useState([])
  const id = React.useId()
  const all = open.length === sections.length
  return <div className="gz-guide">
    <div className="gz-guide-tools">
      <span>目录 · {sections.length} 节</span>
      <button type="button" onClick={()=>setOpen(all ? [] : sections.map((_,i)=>i))}>
        {all ? '全部收起' : '全部展开'}
      </button>
    </div>
    {sections.map(({title,blocks},i)=>{
      const expanded = open.includes(i)
      const target = id+'-'+i
      return <section key={target}>
        <h3><button type="button" aria-expanded={expanded} aria-controls={target}
          onClick={()=>setOpen(prev=>prev.includes(i) ? prev.filter(n=>n!==i) : [...prev,i])}>
          <small>{String(i+1).padStart(2,'0')}</small>{title}
          <Icon name="chevronDown" size={15}/>
        </button></h3>
        <div id={target} hidden={!expanded} className="gz-prose gz-dna-prose"
          dangerouslySetInnerHTML={{__html:renderHtmlBlocks(blocks)}} />
      </section>
    })}
  </div>
}

export function LayerEditor({ id, current, layer, onClose }) {
  const initial = styleText(layer.markdown)
  const [draft,setDraft] = React.useState(initial)
  const [mode,setMode] = React.useState('edit')
  const [saving,setSaving] = React.useState(false)
  const [error,setError] = React.useState('')
  const [confirm,setConfirm] = React.useState('')
  const dirty = draft !== initial
  const restore = mode === 'generated'
  const text = restore ? styleText(layer.generated.markdown) : draft
  const chars = Array.from(text.replace(/\s/g,'')).length
  const close = () => {
    if (saving) return
    if (dirty) setConfirm('discard')
    else onClose()
  }
  const save = async () => {
    if (saving || !text.trim() || (!restore && !dirty)) return
    if (restore && confirm!=='restore') return setConfirm('restore')
    setSaving(true)
    setError('')
    try {
      await dispatchOps([{
        type:'style.edit', id, key:current.key, expectedUpdatedAt:layer.updatedAt,
        original:layer.markdown, markdown:draft, restore,
      }], {label:(restore ? '采用生成版 · ' : '编辑 · ')+current.name})
      toast(current.name+'已更新')
      onClose()
    } catch (err) {
      setError(err.message)
      setConfirm('')
      setSaving(false)
    }
  }
  return <Modal title={'编辑'+current.name} className="gz-layer-editor" width={740} onClose={close}
    subtitle="保存后用于写作和审稿。重新蒸馏时保留手动版，可在这里查看并采用生成版。"
    footer={confirm ? <>
      <span className="gz-modal-foot-note">{confirm==='discard' ? '放弃尚未保存的修改？' : '采用生成版会替换本层的手动修改。'}</span>
      <button type="button" className="gz-btn" disabled={saving} onClick={()=>setConfirm('')}>返回</button>
      <button type="button" className="gz-btn is-danger" disabled={saving} onClick={confirm==='discard' ? onClose : save}>{confirm==='discard'?'放弃修改':'确认采用'}</button>
    </> : <>
      <span className="gz-modal-foot-note">{chars} 字{current.key==='writing' && chars>4000 ? ' · 建议精简至 4000 字以内' : ''}</span>
      <button type="button" className="gz-btn" onClick={close} disabled={saving}>取消</button>
      <button type="button" className="gz-btn is-primary" onClick={save} disabled={saving || !text.trim() || (!restore && !dirty)}>
        {saving ? '保存中…' : restore ? '采用生成版' : '保存修改'}
      </button>
    </>}>
    <div className="gz-tabs">
      {[['edit','编辑'],['preview','预览'],['generated','生成版']].map(([key,label])=>
        (key!=='generated' || layer.generated) && <button key={key} type="button" className={mode===key?'is-on':''}
          aria-pressed={mode===key} disabled={saving} onClick={()=>{setConfirm('');setMode(key)}}>{label}</button>)}
    </div>
    <div hidden={mode!=='edit'}>
      <p className="gz-hint">用「## 小标题」划分可折叠章节，标题下方直接写内容。</p>
      <textarea aria-label={current.name+'内容'} value={draft} onChange={e=>{setConfirm('');setDraft(e.target.value)}}
        disabled={saving} onKeyDown={e=>{
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='s') { e.preventDefault(); save() }
        }}/>
    </div>
    {mode!=='edit' && <Prose className="gz-layer-preview" markdown={text}/>}
    {error && <p role="alert">{error}</p>}
  </Modal>
}
