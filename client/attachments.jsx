import React from 'react'
import { uploadImage } from './desk.js'
import { importFiles } from '../shared/attachments.js'
import { Icon } from './ui.jsx'

export function Attachments({rows, change, busy, setBusy, disabled, onRewrite}) {
  const files = React.useRef(null)
  const folder = React.useRef(null)
  const rewrite = React.useRef(null)
  const [errors,setErrors] = React.useState([])
  const count = rows.filter(row=>row.text).length
  const read = async event => {
    const selected = Array.from(event.target.files)
    event.target.value = ''
    if (!selected.length || busy) return
    setBusy(true)
    setErrors([])
    try {
      const result = await importFiles(selected, rows, uploadImage)
      change(result.rows)
      setErrors(result.errors)
    } catch (err) { setErrors([err.message]) }
    finally { setBusy(false) }
  }
  const readRewrite = async event => {
    const selected = Array.from(event.target.files)
    event.target.value = ''
    if (!selected.length || busy) return
    setBusy(true)
    setErrors([])
    try {
      const result = await importFiles(selected, rows, uploadImage)
      change(result.rows)
      setErrors(result.errors)
      if (result.rows.some(row => row.text)) onRewrite?.(result.rows)
    } catch (err) { setErrors([err.message]) }
    finally { setBusy(false) }
  }
  return <div className="gz-attachments">
    <input hidden type="file" multiple ref={files} accept=".md,.markdown,.txt,.jpg,.jpeg,.png,.webp,.gif" onChange={read}/>
    <input hidden type="file" multiple webkitdirectory="" ref={folder} onChange={read}/>
    <input hidden type="file" multiple ref={rewrite} accept=".md,.markdown,.txt" onChange={readRewrite}/>
    <div>
      {onRewrite && <button type="button" className="gz-btn is-primary is-small" disabled={disabled} onClick={()=>rewrite.current.click()}><Icon name="write" size={14}/>按参考文章改写</button>}
      <button type="button" className="gz-btn is-small" disabled={disabled} onClick={()=>files.current.click()}><Icon name="upload" size={14}/>添加附件</button>
      <button type="button" className="gz-btn is-small" disabled={disabled} onClick={()=>folder.current.click()}>导入文件夹</button>
      {rows.length>0 && <button type="button" className="gz-linkbtn" disabled={disabled} onClick={()=>{change([]); setErrors([])}}>清空</button>}
    </div>
    <small role="status">{busy ? '正在导入附件…' : rows.length ? count+' 篇参考文章 · '+(rows.length-count)+' 张配图' : '支持 Markdown、TXT 和图片。导入包含子目录，图片将保存到工作台。'}</small>
    {rows.length>0 && <ul>{rows.map(row=><li key={row.path}>
      {row.src ? <img src={row.src} alt="" loading="lazy"/> : <span>文</span>}
      <span title={row.path}>{row.path.split("/").slice(-2).join("/")}</span>
      <button type="button" className="gz-linkbtn" aria-label={'移除 '+row.path} disabled={disabled} onClick={()=>change(rows.filter(r=>r!==row))}>移除</button>
    </li>)}</ul>}
    {rows.length>0 && <small>新一轮按当前风格改写。配图按文件名和原文位置引用，模型不读取图像内容。续写中断任务沿用原附件。</small>}
    {errors.length>0 && <details open><summary>未导入 {errors.length} 项</summary>{errors.map((e,i)=><small key={i}>{e}</small>)}</details>}
  </div>
}
