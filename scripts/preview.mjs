// 选题页预览：不启动 DSH 也能看真样子。
// 用法：node scripts/preview.mjs [idle|scanning|ready]  然后打开 .tmp/preview/index.html
// 依赖临时装的 react：npm i --no-save react react-dom
import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'

const mode = process.argv[2] ?? 'ready'
const out = '.tmp/preview'

await mkdir(out, { recursive: true })

await writeFile(`${out}/preview-desk.js`, `
export * from './desk-mock.js'
export async function loadBoard(id) {
  const titles = ['供暖之后，北方人的衣柜变了', '早八人把睡眠算成了成本', '冬季通勤怎么穿', '办公室午休指南', '周末去哪里看雪', '年轻人开始在家做面包', '冬天的第一场夜跑', '旧书店里的城市记忆', '晚餐后散步的一百种路线', '地铁上的阅读时间']
  const items = Array.from({ length: 23 }, (_, i) => ({
    title: titles[i % titles.length] + ' · ' + (i + 1), rank: i + 1, heat: String(52000 - i * 520)
  }))
  return { items, total: items.length, fetchedAt: new Date().toISOString() }
}
`)

const entry = `${out}/entry.jsx`
await writeFile(entry, `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { IdeasPage } from '../../client/ideas.jsx'
import { Toast } from '../../client/ui.jsx'
import css from '../../client/styles.css'

const style = document.createElement('style')
style.textContent = css
document.head.append(style)

createRoot(document.getElementById('root')).render(
  React.createElement('div', { className: 'gz-root' },
    React.createElement('main', { className: 'gz-body' }, React.createElement(IdeasPage)),
    React.createElement(Toast),
  ),
)
`)

await build({
  entryPoints: [entry],
  outfile: `${out}/bundle.js`,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome120',
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  loader: { '.css': 'text' },
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'mock-desk',
    setup(build) {
      // 只替换 client/desk.js，其余照旧
      build.onResolve({ filter: /\/desk\.js$/ }, () => ({ path: new URL('../.tmp/preview/preview-desk.js', import.meta.url).pathname }))
    },
  }],
})

const shell = await readFile('.tmp/preview/shell.html', 'utf8').catch(() => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>选题页预览</title>
<style>html,body{margin:0;background:#f4f6fa}#root{height:100vh}</style>
</head><body><div id="root"></div><script src="./bundle.js"></script></body></html>`)

const previewSettings = {
  discovery: {
    direction: 'health',
    keywords: '',
    mode: 'daily',
    auto: true,
    sources: {
      enabled: { baidu: true, toutiao: true, douyin: true, ithome: true, sspai: true, douban: true, juejin: false },
      custom: [{ id: 'custom_demo', name: '电商热销榜', url: 'https://list.example/goods', format: 'json', path: 'data', enabled: true }],
      limit: 40,
    },
  },
}

await writeFile(`${out}/index.html`, shell.replace('</head>', `<script>window.__PREVIEW__={mode:${JSON.stringify(mode)},settings:${JSON.stringify(previewSettings)}};window.__PREVIEW_START__=Date.now()</script></head>`))
console.log(`${out}/index.html · mode=${mode}`)
