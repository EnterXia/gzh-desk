# 选题页预览图

不启动 DSH 也能看到真样子：`scripts/preview.mjs` 把 `client/ideas.jsx` 用一份 mock 的
`client/desk.js` 打包成单页，样式走真的 `client/styles.css`。

```bash
npm i --no-save react react-dom     # 只需一次
node scripts/preview.mjs ready      # idle | scanning | ready
```

然后截图。**不要加 `--disable-gpu`**：headless 下没有 GPU 合成时
`.gz-modal-shell::backdrop` 的 `backdrop-filter` 会渲染成一片白，弹窗截图全废，看起来像
背景被冲淡了。

```bash
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CHROME" --headless=new --no-sandbox --hide-scrollbars \
  --user-data-dir="$PWD/.tmp/chrome-profile" \
  --window-size=1440,1180 --virtual-time-budget=2600 \
  --screenshot="$PWD/docs/preview/topics-ready.png" "file://$PWD/.tmp/preview/index.html"
```

- `topics-ready.png` — `ready` 模式，一轮扫描完的六条候选。
- `pick-detail.png` — 点第一张卡片后展开的详情弹窗。
- `topics-banks.png` — `scanning` 模式停在 `sources` 阶段，六个榜的条数。
- `topics-hot-sources.png` — 点热源那一行的「调整」打开的弹窗。

headless Chrome 的窗口有最小宽度（约 500px），`--window-size=390,900` 实际上按 500px 排版，
想看真正的窄屏要用 CDP 的 `Emulation.setDeviceMetricsOverride`。
