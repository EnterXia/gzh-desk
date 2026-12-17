import React from 'react'
import { dispatchOps, toast } from '../../desk.js'
import { Field, Heat, Icon, Modal, StatusPill } from '../../ui.jsx'
import { formatDate } from '../../format.js'

export function IdeaDialog({ idea, onClose }) {
  const [form, setForm] = React.useState(() => ({
    title: idea?.title ?? '',
    hot: idea?.hot ?? '',
    angle: idea?.angle ?? '',
    audience: idea?.audience ?? '',
    keywords: (idea?.keywords ?? []).join('、'),
    heat: idea?.heat ?? 3,
    source: idea?.source ?? '',
  }))
  const [busy, setBusy] = React.useState(false)
  const update = key => event => setForm(row => ({ ...row, [key]: event.target.value }))
  const submit = async event => {
    event.preventDefault()
    if (!form.title.trim()) return
    setBusy(true)
    try {
      const payload = {
        title: form.title.trim(),
        hot: form.hot.trim(),
        angle: form.angle.trim(),
        audience: form.audience.trim(),
        keywords: form.keywords.split(/[、,，\s]+/).map(word => word.trim()).filter(Boolean),
        heat: Number(form.heat) || 3,
        source: form.source.trim(),
      }
      if (idea) await dispatchOps([{ type: 'idea.update', id: idea.id, patch: payload }], { label: '修改选题' })
      else await dispatchOps([{ type: 'idea.add', idea: payload }], { label: '记下选题' })
      onClose()
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title={idea ? '编辑选题' : '记下一个选题'} subtitle="先把判断写下来，标题可以之后再改。" onClose={onClose} width={560} footer={(
      <>
        <button type="button" className="gz-btn" onClick={onClose}>取消</button>
        <button type="submit" form="idea-form" className="gz-btn is-primary" disabled={busy}>{busy ? '保存中…' : '保存选题'}</button>
      </>
    )}>
      <form id="idea-form" className="gz-form" onSubmit={submit}>
        <Field label="题目 / 一句话">
          <input autoFocus value={form.title} onChange={update('title')} placeholder="例如：为什么收藏夹越满，越不敢开始写" maxLength={120} required />
        </Field>
        <Field label="切入角度" hint="这句话在反驳什么？你打算从哪个具体场景切进去？">
          <textarea rows={3} value={form.angle} onChange={update('angle')} placeholder="不要写「聊聊 XX」，写清楚你的判断和例子。" maxLength={400} />
        </Field>
        <div className="gz-form-grid">
          <Field label="挂靠的热搜" hint="一条热搜词或榜单条目，留空也行。">
            <input value={form.hot} onChange={update('hot')} placeholder="早八人 / 供暖第一天" maxLength={24} />
          </Field>
          <Field label="写给谁">
            <input value={form.audience} onChange={update('audience')} placeholder="内容新手 / 独立开发者" maxLength={80} />
          </Field>
        </div>
        <div className="gz-form-grid">
          <Field label="来源">
            <input value={form.source} onChange={update('source')} placeholder="读者留言 / 自己的笔记" maxLength={40} />
          </Field>
          <Field label="关键词" hint="用顿号或逗号分开，最多 6 个。">
            <input value={form.keywords} onChange={update('keywords')} placeholder="收藏、行动、第一次发布" />
          </Field>
        </div>
        <Field label="热度" hint="1 = 随手记下，5 = 现在就写。">
          <Heat value={Number(form.heat)} onChange={value => setForm(row => ({ ...row, heat: value }))} />
        </Field>
      </form>
    </Modal>
  )
}

export function IdeaRow({ idea, onEdit, onDelete, onWrite }) {
  return (
    <article className="gz-idea-row">
      <div className="gz-idea-main">
        <div className="gz-idea-top">
          <span className="gz-idea-heat" title={`热度 ${idea.heat}/5`}>
            <Heat value={idea.heat} readOnly />
            <span>{idea.heat}</span>
          </span>
          <h3>{idea.title}</h3>
          {idea.hot ? <span className="gz-idea-hot">{idea.hot}</span> : null}
          <StatusPill status={idea.status} small />
        </div>
        {idea.why ? <p className="gz-idea-why"><Icon name="target" size={13} />{idea.why}</p> : null}
        <div className="gz-idea-foot">
          <div className="gz-idea-meta">
            {idea.audience ? <span><Icon name="user" size={13} />{idea.audience}</span> : null}
            {idea.keywords?.length ? <span className="gz-idea-tags">{idea.keywords.map(word => <em key={word}>{word}</em>)}</span> : null}
            <span>{idea.source || '未记来源'}</span>
            <span>{formatDate(idea.createdAt)}</span>
          </div>
          <div className="gz-idea-actions">
            {idea.status !== 'used' ? <button type="button" className="gz-btn is-small" onClick={onWrite}><Icon name="write" size={14} />开始写</button> : null}
            <button type="button" className="gz-linkbtn" onClick={onEdit}>编辑</button>
            <button type="button" className="gz-linkbtn is-danger" onClick={onDelete}>删除</button>
          </div>
        </div>
      </div>
    </article>
  )
}

export function ConfirmDelete({ idea, onClose }) {
  const [busy, setBusy] = React.useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      await dispatchOps([{ type: 'idea.delete', id: idea.id }], { label: '删除选题' })
      onClose()
    } catch (error) {
      toast(error.message, 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title="删除这条选题？" subtitle="删除后可以从撤销里找回。" onClose={onClose} width={420} footer={(
      <>
        <button type="button" className="gz-btn" onClick={onClose}>取消</button>
        <button type="button" className="gz-btn is-danger" onClick={remove} disabled={busy}>{busy ? '删除中…' : '删除'}</button>
      </>
    )}>
      <p className="gz-confirm-text">《{idea.title}》</p>
    </Modal>
  )
}
