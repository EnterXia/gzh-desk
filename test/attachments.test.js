import test from 'node:test'
import assert from 'node:assert/strict'
import { importFiles, referencePacket, writingAttachments } from '../shared/attachments.js'

const file = (path,text='') => ({webkitRelativePath:path,type:text?'text/plain':'image/png',size:10,text:async()=>text})
test('目录层级、同名配图和编码后的相对链接', async()=>{
  const {rows,errors} = await importFiles([
    file('稿件/正文/a.md','![图](../原图/a%20b.png) ![](missing.png)'),
    file('稿件/原图/a b.png'),file('稿件/高清/a b.png'),file('稿件/.hidden/z.png'),
  ],[],async f=>({src:f.webkitRelativePath.includes('原图')?'first':'second'}))
  assert.deepEqual(errors,[])
  assert.equal(rows.length,3)
  assert.equal(referencePacket(rows).参考文章[0].正文,'![图](first) （未导入配图：missing.png）')
  assert.equal(referencePacket(rows.slice(0,1)).配图.length,0)
})
test('上传失败、重复、超限时保留已导入附件',async()=>{
  const {rows,errors}=await importFiles([file('a.txt','重复'),file('b.md','文'.repeat(60000)),file('x.png'),file('ok.md','有效')],[{path:'a.txt',text:'保留'}],async()=>{throw Error('离线')})
  assert.equal(errors.length,3)
  assert.deepEqual(rows.map(r=>r.text),['保留','有效'])
})
test('附件与指令分离，盲审和搜索不传附件',()=>{
  const rows=[{path:'a.md',text:'原文'}]
  for(const task of ['reader','web','finalize','code']) assert.deepEqual(writingAttachments(task,rows),{})
  for(const task of ['chief','draft','revise','voice','outline']) assert.deepEqual(writingAttachments(task,rows),{attachments:rows})
})

test('改写要求保留原文章节、事实、数字和配图，提示词明确这一约束', async () => {
  const { REWRITE_DIRECTION } = await import('../shared/attachments.js')
  for (const word of ['章节结构', '事实', '数字', '配图']) assert.ok(REWRITE_DIRECTION.includes(word))
  const { chatTurn } = await import('../src/host.js')
  const seen = []
  const ctx = { get(name) {
    if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 't', model: 'm' }) }
    if (name !== 'llm') return undefined
    return { prepareCall: async () => ({ config: {}, stream: async function* (request) {
      seen.push(JSON.stringify(request))
      yield { type: 'text-delta', text: '改写正文' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    } }) }
  } }
  const store = { read: async () => ({ articles: [{ id: 'a', title: 't', body: '## 节\n\n原文', digest: 'd', column: '', tags: [] }], dnAs: [], activeDnaId: null }) }
  await chatTurn(ctx, store, { articleId: 'a', task: 'draft', automatic: true, direction: '按参考文章改写', attachments: [{ path: 'a.md', text: '原文' }] })
  assert.match(seen.join('\n'), /保留原文章节结构、事实、数字和来源/)
})
