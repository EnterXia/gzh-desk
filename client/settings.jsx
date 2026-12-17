// 设置页：账号、按用途分工的模型、热点发现、导出目录和数据边界。所有选择都只留在本机。
import React from 'react'
import { clearDemo, dispatchOps, loadModels, loadSettings, revealPath, saveSettings, toast, topicsStatus, useDesk } from './desk.js'
import { DIRECTIONS, normalizeDirection } from '../src/directions.js'
import { Confirm, Field, Icon } from './ui.jsx'
import { SourcePicker } from './sources.jsx'
import { formatNumber, toDateInput } from './format.js'

const SECTIONS = [
  { id: 'profile', no: '01', label: '账号资料' },
  { id: 'model', no: '02', label: '模型分工' },
  { id: 'radar', no: '03', label: '热点发现' },
  { id: 'export', no: '04', label: '导出与备份' },
  { id: 'data', no: '05', label: '示例与数据' },
  { id: 'about', no: '06', label: '关于工作台' },
]

const ROLE_ROWS = [
  { id: 'writing', label: '写作与改写', hint: '正文、续写、润色、标题、摘要。长文建议挑上下文更长、中文更稳的模型。' },
  { id: 'dna', label: '蒸馏实验室', hint: '读语料、提炼六层写作风格。要能一次吞下整段长文，别用参数量最小的那个。' },
  { id: 'topics', label: '热点与选题', hint: '看检索材料、判断什么值得写。越懂你所在行业的模型，选题越不像套话。' },
  { id: 'images', label: '配图识别', hint: '判断语料截图在文章里的功能。必须是能读图的模型，文字模型会把图读成空白。' },
]

const EMPTY_MODEL = { provider: '', model: '' }

function roleModelsOf(settings) {
  const source = settings?.models ?? {}
  return Object.fromEntries(ROLE_ROWS.map(role => [role.id, { ...EMPTY_MODEL, ...(source[role.id] ?? {}) }]))
}

function Section({ id, no, title, note, children, actions }) {
  return (
    <section className="gz-settings-section" id={`gz-set-${id}`}>
      <header>
        <div>
          <span className="gz-eyebrow">{no}</span>
          <h2>{title}</h2>
          {note ? <p>{note}</p> : null}
        </div>
        {actions ? <div className="gz-settings-actions">{actions}</div> : null}
      </header>
      <div className="gz-settings-body">{children}</div>
    </section>
  )
}

export function SettingsPage() {
  const { state, settings, models, model } = useDesk()
  const [profile, setProfile] = React.useState(() => ({ ...(state?.profile ?? {}) }))
  const [roleModels, setRoleModels] = React.useState(() => roleModelsOf(settings))
  const [discovery, setDiscovery] = React.useState(() => ({ ...(settings?.discovery ?? {}) }))
  const [radar, setRadar] = React.useState(null)
  const [exportDir, setExportDir] = React.useState(settings?.exportDir ?? '')
  const [busy, setBusy] = React.useState('')
  const [modelsBusy, setModelsBusy] = React.useState(false)
  const [confirmClear, setConfirmClear] = React.useState(false)

  React.useEffect(() => {
    loadModels().catch(error => toast(error.message, 'error'))
    // 设置页必须自己拉一次：只靠 store 里的快照，直接刷新进来会看到空的模型分工。
    loadSettings()
      .then(data => {
        setRoleModels(roleModelsOf(data))
        setDiscovery({ ...(data.discovery ?? {}) })
        setExportDir(data.exportDir ?? '')
      })
      .catch(error => toast(error.message, 'error'))
    topicsStatus().then(setRadar).catch(error => setRadar({ ready: false, error: error.message }))
  }, [])

  React.useEffect(() => {
    if (!settings) return
    setRoleModels(roleModelsOf(settings))
    setDiscovery({ ...(settings.discovery ?? {}) })
    setExportDir(settings.exportDir ?? '')
  }, [settings?.updatedAt])

  const providers = models?.providers ?? []
  const defaultModel = models?.default ? `${models.default.provider} / ${models.default.model}` : 'DSH 当前默认模型'
  const pickedCount = ROLE_ROWS.filter(role => roleModels[role.id]?.provider).length

  const saveProfile = async event => {
    event.preventDefault()
    if (!profile.name?.trim()) return toast('公众号名称不能为空', 'error')
    setBusy('profile')
    try {
      await dispatchOps([{ type: 'profile.update', patch: profile }], { label: '更新公众号资料' })
      toast('公众号资料已保存')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const saveModel = async () => {
    const broken = ROLE_ROWS.find(role => {
      const row = roleModels[role.id]
      return (row.provider && !row.model) || (!row.provider && row.model)
    })
    if (broken) return toast(`「${broken.label}」的模型选择不完整`, 'error')
    // 只提交改过的用途：没动的不要用页面上的空值覆盖掉已保存的选择。
    const patch = {}
    for (const role of ROLE_ROWS) {
      const before = settings?.models?.[role.id] ?? {}
      const next = roleModels[role.id] ?? {}
      if ((before.provider ?? '') !== (next.provider ?? '') || (before.model ?? '') !== (next.model ?? '')) {
        patch[role.id] = { provider: next.provider ?? '', model: next.model ?? '' }
      }
    }
    if (!Object.keys(patch).length) return toast('模型分工没有改动')
    setBusy('model')
    try {
      const saved = await saveSettings({ models: patch })
      setRoleModels(roleModelsOf(saved))
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const saveDiscovery = async () => {
    setBusy('radar-save')
    try {
      await saveSettings({
        discovery: {
          ...discovery,
          hours: Number(discovery.hours) || 6,
          count: Number(discovery.count) || 6,
          direction: normalizeDirection(discovery.direction),
        },
      })
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const checkRadar = async () => {
    setBusy('radar')
    try {
      setRadar(await topicsStatus())
    } catch (error) {
      setRadar({ ready: false, error: error.message })
    } finally {
      setBusy('')
    }
  }

  const refreshModels = async () => {
    setModelsBusy(true)
    try {
      await loadModels(true)
      toast('模型列表已刷新')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setModelsBusy(false)
    }
  }

  const saveExport = async () => {
    setBusy('export')
    try {
      await saveSettings({ exportDir: exportDir.trim() })
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const openFolder = async () => {
    if (!settings?.exportDirResolved) return toast('还没有可用导出目录', 'error')
    try {
      await revealPath(settings.exportDirResolved)
    } catch (error) {
      toast(error.message, 'error')
    }
  }

  const clearSample = async () => {
    setBusy('clear')
    try {
      const result = await clearDemo()
      setConfirmClear(false)
      toast(`已清除示例内容：${result.removed.articles} 篇文章、${result.removed.ideas} 个选题、${result.removed.dnas} 份风格档案`)
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const downloadBackup = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), state }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `公众号工作台数据-${toDateInput(new Date())}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const scrollTo = id => document.getElementById(`gz-set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    <div className="gz-page gz-settings-page">
      <header className="gz-page-head">
        <div><span className="gz-eyebrow">设置</span><h1>把工作台调成你的样子</h1><p>账号资料、模型、导出位置。没有云端账号，也没有需要同步的团队权限。</p></div>
        <span className="gz-settings-version">v0.1.0</span>
      </header>

      <div className="gz-settings-layout">
        <nav className="gz-settings-nav" aria-label="设置分类">
          {SECTIONS.map(row => <button key={row.id} type="button" onClick={() => scrollTo(row.id)}><em>{row.no}</em>{row.label}</button>)}
          <div className="gz-settings-nav-note">
            <Icon name="info" size={14} />
            <p>设置与业务数据分开存放。清空示例内容不会影响这里的模型和导出选择。</p>
          </div>
        </nav>

        <div className="gz-settings-content">
          <Section id="profile" no="01" title="账号资料" note="这些信息会出现在导出的文章和页脚里。">
            <form className="gz-form" onSubmit={saveProfile}>
              <div className="gz-form-grid">
                <Field label="公众号名称">
                  <input value={profile.name ?? ''} onChange={event => setProfile(row => ({ ...row, name: event.target.value }))} placeholder="例如：山窗札记" maxLength={40} />
                </Field>
                <Field label="微信号" hint="导出文章时作为作者信息。">
                  <input value={profile.handle ?? ''} onChange={event => setProfile(row => ({ ...row, handle: event.target.value }))} placeholder="shanchuan_note" maxLength={40} />
                </Field>
              </div>
              <Field label="一句话介绍" hint="不是口号，而是读者为什么值得关注你。">
                <input value={profile.intro ?? ''} onChange={event => setProfile(row => ({ ...row, intro: event.target.value }))} placeholder="写 AI、内容系统，以及一个普通人的长期主义。" maxLength={200} />
              </Field>
              <div className="gz-form-grid">
                <Field label="读者">
                  <input value={profile.audience ?? ''} onChange={event => setProfile(row => ({ ...row, audience: event.target.value }))} placeholder="内容创作者、独立开发者" maxLength={200} />
                </Field>
                <Field label="领域">
                  <input value={profile.vertical ?? ''} onChange={event => setProfile(row => ({ ...row, vertical: event.target.value }))} placeholder="AI · 内容 · 个体成长" maxLength={80} />
                </Field>
              </div>
              <div className="gz-settings-foot">
                <span className="gz-hint">当前文章 {formatNumber(state.articles.length)} 篇 · 选题 {formatNumber(state.ideas.length)} 个</span>
                <button type="submit" className="gz-btn is-primary" disabled={busy === 'profile'}>{busy === 'profile' ? '保存中…' : '保存资料'}</button>
              </div>
            </form>
          </Section>

          <Section
            id="model"
            no="02"
            title="模型分工"
            note="写作、风格蒸馏、选题、配图各自挑模型。留空就跟随 DSH 当前的默认模型；这里不保存任何 API Key。"
            actions={<button type="button" className="gz-btn is-small" onClick={refreshModels} disabled={modelsBusy}><Icon name="refresh" size={14} />{modelsBusy ? '刷新中…' : '刷新列表'}</button>}
          >
            <div className="gz-model-current">
              <div><span>DSH 默认</span><b>{defaultModel}</b></div>
              <div><span>单独指定</span><b>{pickedCount ? `${pickedCount} 个用途` : '全部跟随默认'}</b></div>
            </div>
            <div className="gz-role-list">
              {ROLE_ROWS.map(role => (
                <div className="gz-role-row" key={role.id}>
                  <div className="gz-role-meta">
                    <b>{role.label}</b>
                    <p>{role.hint}</p>
                    <span className="gz-role-effective">
                      {roleModels[role.id].provider
                        ? `已指定 ${roleModels[role.id].provider} / ${roleModels[role.id].model || '未选模型'}`
                        : `跟随默认 ${defaultModel}`}
                    </span>
                  </div>
                  <div className="gz-role-controls">
                    <label>
                      <span>服务商</span>
                      <select
                        value={roleModels[role.id].provider}
                        onChange={event => {
                          const provider = event.target.value
                          const first = providers.find(row => row.provider === provider)?.models?.[0]?.id ?? ''
                          setRoleModels(rows => ({ ...rows, [role.id]: { provider, model: first } }))
                        }}
                      >
                        <option value="">跟随 DSH 默认{models?.default ? `（${models.default.model}）` : ''}</option>
                        {providers.map(row => <option key={row.provider} value={row.provider}>{row.name || row.provider}</option>)}
                        {roleModels[role.id].provider && !providers.some(row => row.provider === roleModels[role.id].provider)
                          ? <option value={roleModels[role.id].provider}>{roleModels[role.id].provider}（当前不可用）</option>
                          : null}
                      </select>
                    </label>
                    <label>
                      <span>模型</span>
                      <select
                        value={roleModels[role.id].model}
                        disabled={!roleModels[role.id].provider}
                        onChange={event => setRoleModels(rows => ({ ...rows, [role.id]: { ...rows[role.id], model: event.target.value } }))}
                      >
                        <option value="">{roleModels[role.id].provider ? '选择模型' : '跟随 DSH 默认'}</option>
                        {(providers.find(row => row.provider === roleModels[role.id].provider)?.models ?? []).map(row => (
                          <option key={row.id} value={row.id}>{row.name}</option>
                        ))}
                        {roleModels[role.id].model && !(providers.find(row => row.provider === roleModels[role.id].provider)?.models ?? []).some(row => row.id === roleModels[role.id].model)
                          ? <option value={roleModels[role.id].model}>{roleModels[role.id].model}（当前不可用）</option>
                          : null}
                      </select>
                    </label>
                  </div>
                </div>
              ))}
            </div>
            <div className="gz-settings-foot">
              <span className="gz-hint">{providers.length ? `发现 ${providers.length} 个服务商。切换后从下一次调用开始生效。` : '尚未读取到可用模型，请检查 DSH 的模型配置。'}</span>
              <button type="button" className="gz-btn is-primary" onClick={saveModel} disabled={busy === 'model'}>{busy === 'model' ? '保存中…' : '保存模型分工'}</button>
            </div>
            <div className="gz-note-block">
              <Icon name="robot" size={16} />
              <div><b>关于失败回退</b><p>模型失败时，大纲、标题和摘要会退回本地规则；正文生成和 风格蒸馏不会假装成功，会直接告诉你哪一步断了。</p></div>
            </div>
          </Section>

          <Section
            id="radar"
            no="03"
            title="热点发现"
            note="选题页默认从热搜取题：先看一圈热榜，再让「热点与选题」的模型判断哪些值得写。结果是候选，不会自动进选题池。"
            actions={<button type="button" className="gz-btn is-small" onClick={checkRadar} disabled={busy === 'radar'}><Icon name="refresh" size={14} />{busy === 'radar' ? '检查中…' : '检查能力'}</button>}
          >
            <Field label="热点方向" hint="选题页顶部那排方向默认停在哪儿。换方向就换一组检索词，各方向的候选分开存。">
              <div className="gz-dir-picks">
                {DIRECTIONS.map(row => (
                  <button
                    key={row.id}
                    type="button"
                    className={(discovery.direction ?? 'general') === row.id ? 'is-on' : ''}
                    onClick={() => setDiscovery(current => ({ ...current, direction: row.id }))}
                  >
                    <b>{row.label}</b>
                    <small>{row.hint}</small>
                  </button>
                ))}
              </div>
            </Field>
            <Field label="关注词（可选）" hint="用逗号或顿号隔开，最多 6 个。填了就围绕这些词扩展检索（选题页也能填）；自定义方向全靠它，不填退回综合热榜。">
              <input value={discovery.keywords ?? ''} onChange={event => setDiscovery(row => ({ ...row, keywords: event.target.value }))} placeholder="咖啡、露营、宠物" maxLength={400} />
            </Field>
            <Field label="热源" hint="多源聚合：每个榜各取前几名，轮着排，同一条在几个榜上都挂着的只留一次。">
              <SourcePicker
                value={discovery.sources}
                onChange={next => setDiscovery(row => ({ ...row, sources: next }))}
              />
            </Field>
            <div className="gz-form-grid">
              <Field label="自动节奏" hint="每天一轮：跨天就重扫一次。按间隔：到点才追加一轮。">
                <select value={discovery.mode ?? 'daily'} onChange={event => setDiscovery(row => ({ ...row, mode: event.target.value }))}>
                  <option value="daily">每天一轮</option>
                  <option value="interval">按间隔</option>
                </select>
              </Field>
              {(discovery.mode ?? 'daily') === 'interval' ? (
                <Field label="抓取间隔" hint="两轮之间至少隔多久。">
                  <select value={discovery.hours ?? 6} onChange={event => setDiscovery(row => ({ ...row, hours: Number(event.target.value) }))}>
                    {[1, 3, 6, 12, 24, 72].map(hours => <option key={hours} value={hours}>{hours < 24 ? `${hours} 小时` : `${hours / 24} 天`}</option>)}
                  </select>
                </Field>
              ) : null}
              <Field label="每轮候选数" hint="模型一次给出几条候选。多了会稀释判断，建议 4-8 条。">
                <select value={discovery.count ?? 6} onChange={event => setDiscovery(row => ({ ...row, count: Number(event.target.value) }))}>
                  {[3, 4, 5, 6, 8, 10].map(count => <option key={count} value={count}>{count} 条</option>)}
                </select>
              </Field>
            </div>
            <div className="gz-toggle-list">
              <label className="gz-toggle">
                <input type="checkbox" checked={Boolean(discovery.useWeb)} onChange={event => setDiscovery(row => ({ ...row, useWeb: event.target.checked }))} />
                <span><b>允许宿主联网检索</b><small>供写作和手动搜索使用，可能需要单独授权。榜单与事件趋势始终直连原站。</small></span>
              </label>
              <label className="gz-toggle">
                <input type="checkbox" disabled={!discovery.useWeb} checked={!!(discovery.useWeb && discovery.supplementWeb)} onChange={event => setDiscovery(row => ({ ...row, supplementWeb: event.target.checked }))} />
                <span><b>智能推荐补充联网检索</b><small>默认只用已启用的直连源。打开后，推荐时也会调用宿主搜索。</small></span>
              </label>
              <label className="gz-toggle">
                <input type="checkbox" checked={!!discovery.sampleHourly} onChange={event => setDiscovery(row => ({ ...row, sampleHourly: event.target.checked }))} />
                <span><b>每小时采集榜单</b><small>宿主运行时记录已启用来源的趋势，无需调用模型。关闭后仍可手动刷新。</small></span>
              </label>
              <label className="gz-toggle">
                <input type="checkbox" checked={Boolean(discovery.auto)} onChange={event => setDiscovery(row => ({ ...row, auto: event.target.checked }))} />
                <span><b>后台自动扫</b><small>工作台开着的时候按上面的节奏跑一轮，结果只作为候选。关掉也不影响打开选题页时扫一轮。</small></span>
              </label>
            </div>
            <div className="gz-path-box">
              <Icon name="target" size={15} />
              <span>{radar?.ready ? `联网可用 · ${radar.model || '未选择模型'}` : (radar?.error || '还没有检查联网能力')}</span>
              <button type="button" className="gz-linkbtn" onClick={checkRadar} disabled={busy === 'radar'}>重新检查</button>
            </div>
            <div className="gz-settings-foot">
              <span className="gz-hint">自动发现只写入「最近候选」，要不要进选题池由你点。不自动建文章。</span>
              <button type="button" className="gz-btn is-primary" onClick={saveDiscovery} disabled={busy === 'radar-save'}>{busy === 'radar-save' ? '保存中…' : '保存热点设置'}</button>
            </div>
          </Section>

          <Section id="export" no="04" title="导出与备份" note="导出的是可以带走的 Markdown、HTML 和图片文件夹，不是锁在工作台里的草稿。">
            <Field label="导出目录" hint={`留空使用默认目录：${settings?.defaultExportDir || '~/.dsh/gzh-desk/exports'}`}>
              <input value={exportDir} onChange={event => setExportDir(event.target.value)} placeholder={settings?.defaultExportDir || '~/Documents/公众号导出'} />
            </Field>
            <div className="gz-path-box">
              <Icon name="folder" size={15} />
              <span>{settings?.exportDirResolved || '尚未解析导出目录'}</span>
              <button type="button" className="gz-linkbtn" onClick={openFolder}>打开</button>
            </div>
            <div className="gz-settings-foot">
              <span className="gz-hint">每次导出会创建「文章名-时间」文件夹，含 article.md、preview.html 和图片。</span>
              <div className="gz-head-actions">
                <button type="button" className="gz-btn is-small" onClick={downloadBackup}><Icon name="download" size={14} />备份数据</button>
                <button type="button" className="gz-btn is-primary" onClick={saveExport} disabled={busy === 'export'}>{busy === 'export' ? '保存中…' : '保存目录'}</button>
              </div>
            </div>
            <p className="gz-hint">数据备份是 JSON，不包含语料原文（原文在风格档案语料目录里）。需要完整迁移时，连同 <code>~/.dsh/gzh-desk/</code> 一起拷贝。</p>
          </Section>

          <Section id="data" no="05" title="示例与数据" note="第一次打开时铺了一套示例，帮你看清每个位置。开始写自己的内容后，可以把它清掉。">
            <div className="gz-data-stats">
              <div><span>文章</span><b>{formatNumber(state.articles.length)}</b></div>
              <div><span>选题</span><b>{formatNumber(state.ideas.length)}</b></div>
              <div><span>风格档案</span><b>{formatNumber(state.dnAs.length)}</b></div>
              <div><span>素材</span><b>{formatNumber(state.assets.length)}</b></div>
            </div>
            {state.demo && (
              state.articles.some(row => row.demo || row.id.startsWith('art_demo_')) ||
              state.ideas.some(row => row.demo || /^idea_[1-5]$/.test(row.id)) ||
              state.dnAs.some(row => row.demo) ||
              state.profile?.name === '山窗札记'
            ) && (
              <div className="gz-demo-box">
                <div><b>当前包含示例内容</b><p>清除后只删除示例文章、示例选题和示例风格档案。你自己的内容不受影响；这次操作也可以撤销。</p></div>
                <button type="button" className="gz-btn is-danger" onClick={() => setConfirmClear(true)} disabled={busy === 'clear'}>清除示例内容</button>
              </div>
            )}
            <div className="gz-note-block">
              <Icon name="layers" size={16} />
              <div><b>本地数据位置</b><p><code>~/.dsh/gzh-desk/state.json</code> 保存选题、文章和风格档案；<code>corpus/</code> 保存语料副本；<code>exports/</code> 保存导出结果。没有云端同步。</p></div>
            </div>
          </Section>

          <Section id="about" no="06" title="关于工作台" note="一个给单作者用的公众号工作台，不是增长黑客面板。">
            <div className="gz-about-grid">
              <div><span>版本</span><b>0.1.0</b></div>
              <div><span>宿主</span><b>DeepSeek Harness</b></div>
              <div><span>数据</span><b>仅本机</b></div>
              <div><span>界面语言</span><b>简体中文</b></div>
              <div><span>构建</span><b>{typeof __GZH_BUILD__ === 'undefined' ? 'dev' : __GZH_BUILD__}</b></div>
            </div>
            <div className="gz-about-copy">
              <h3>蒸馏实验室</h3>
              <p>支持从历史文章中蒸馏语言风格、文章结构、选题逻辑、素材策略、认知框架和视觉风格。</p>
              <h3>这个工作台不做什么</h3>
              <ul className="gz-dont-list">
                <li>不自动发布到公众号，也不绕过微信的登录和审核。</li>
                <li>不伪造阅读、打开率、完读率或粉丝增长。</li>
                <li>不把「风格档案」做成一个黑箱风格标签；每一层都可以打开修改。</li>
                <li>不替作者决定写什么。它只把判断过程摆出来。</li>
              </ul>
              <h3>快捷键</h3>
              <div className="gz-shortcuts">
                <span><kbd>⌘ Z</kbd>撤销</span>
                <span><kbd>⇧ ⌘ Z</kbd>重做</span>
                <span><kbd>⌘ K</kbd>打开写作台</span>
                <span><kbd>Esc</kbd>关闭弹窗</span>
              </div>
            </div>
          </Section>
        </div>
      </div>

      {confirmClear ? (
        <Confirm
          title="清除示例内容？"
          text="会删除示例文章、示例选题和示例风格档案。你自己的内容不受影响；操作完成后仍可用 ⌘Z 撤销。"
          confirmLabel="清除示例"
          onConfirm={clearSample}
          onClose={() => setConfirmClear(false)}
        />
      ) : null}
    </div>
  )
}
