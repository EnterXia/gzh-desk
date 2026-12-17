// 第一次打开工作台时的示例数据。它不是运营指标，只是把「选题 → 写作 → 风格档案 → 发布」
// 这条路径铺开，让用户一进来就能看到每个位置长什么样。所有示例都可以一键清空。
import { analyzeArticle, aggregateAnalyses, buildLocalLayers, localWritingLayer, qualityOf, statsForClient } from './dna-stats.js'
import { stageFor } from '../shared/idea-library.js'
import { writingTopic } from '../shared/writing-topic.js'

export const DEMO_DNA_ID = 'dna_demo'

const ARTICLES = [
  {
    id: 'art_demo_1',
    title: '我用了三个月，才学会不把 AI 当搜索引擎',
    digest: '真正的变化不是 prompt 写得更好了，而是我终于知道自己该问什么。',
    column: '工具与方法',
    tags: ['AI', '工作流'],
    status: 'ready',
    updatedAt: '2026-12-10T09:20:00.000Z',
    body: `去年冬天，我给自己定了一个很朴素的规矩：遇到问题，先别问 AI。

不是戒断，也不是怀疑工具。我只是发现，自己越来越像一个在自动售货机前面乱按按钮的人。投币，按下最顺眼的那个键，等一罐东西掉下来。至于我原本想喝什么，已经不重要了。

## 问题不在于答案

最开始，我以为是自己 prompt 写得不好。于是我学了一堆模板：角色、背景、任务、格式。答案确实变长了，也更像那么回事。

但我很快发现，长答案并不等于好答案。

有一次我让它帮我改一段产品介绍。它给了三个版本，每个版本都通顺、礼貌、无懈可击。我盯着屏幕看了很久，突然意识到：这三个版本都没有回答「这个东西到底为谁解决什么问题」。而我问它的时候，也没有回答。

问题不在它那边。

## 我真正缺的是一句好问题

后来我把提问改成了一件很慢的事。

先不打开对话框，拿出一张纸，写三行：

- 我现在具体卡在哪一步？
- 我已经知道什么，还缺什么？
- 如果只能问一个问题，哪个答案最能改变下一步？

写完再问。很多时候，写完就不需要问了。因为卡住我的不是信息，而是我没把问题拆开。

这听起来很笨。但它比我收藏过的所有 prompt 模板都有用。

## 现在我怎么用

我把 AI 放在两个位置。

第一个位置是「陪我想」。我给它不完整的材料，让它追问，而不是急着给结论。第二个位置是「替我检查」。写完的东西，让它指出哪里在重复、哪里在含糊、哪里像别人说的话。

至于搜索，我还是用搜索。找事实、找原文、找时间线，搜索引擎比聊天框可靠。

三个月过去，我没有变得更会用 AI。我只是变得更会问问题了。而这件事，本来也不该由 AI 来教。

> 工具不会替你决定方向。它只会把你已经想清楚的那部分，放大给你看。`,
  },
  {
    id: 'art_demo_2',
    title: '真正的信息差，正在从「知道」变成「做过」',
    digest: '当所有方法都能被搜到，稀缺的就不再是信息，而是那段没人能替你走的路。',
    column: '观察',
    tags: ['信息差', '行动'],
    status: 'published',
    publishedAt: '2026-11-26T02:30:00.000Z',
    updatedAt: '2026-11-26T02:30:00.000Z',
    metrics: { reads: 12840, likes: 326, wow: 88, shares: 214, follows: 156, date: '2026-11-27' },
    body: `前阵子，一个朋友问我：现在做内容，还有信息差吗？

我想了想，说：有，但它换了一个位置。

## 知道这件事，已经不稀缺了

十年前，你知道一个工具、一个渠道、一套方法，可能就能领先半年。现在，任何一套方法在发布后的第二天，就会被拆成十条笔记、三个视频、一份免费模板。

信息本身在急速贬值。

这不是坏事。它意味着，靠「我知道而你不知道」建立的优势，越来越脆弱；也意味着，一个普通人不必再花很多钱，才能拿到入门的地图。

但地图变便宜之后，路并没有变短。

## 稀缺的是那一段路

我见过很多人，收藏了几百篇「如何做」的文章，却始终没有发出第一条内容。他们缺的不是方法，而是某个具体的下午：坐下来，写砸一版，改一版，再发出去。

这段路有几个特点。

它很慢。它没有即时反馈。它会产生大量只对你本人有用的废稿。它也无法被完整地写成教程，因为真正卡住你的地方，往往是一个很私人的细节。

比如，你发现自己一到镜头前就语速过快；比如，你写了三版开头，才发现真正想说的是第二段；比如，你终于承认，那个看起来很容易的选题，其实你根本没有资格写。

这些东西，别人告诉过你，你也点头了。但只有做过，它才会变成你的。

## 把「做过」变成可复用的东西

我现在判断一个方法值不值得学，只看一件事：它有没有留下痕迹。

痕迹可能是一份被改过五遍的稿子，可能是一段录废了的音频，也可能是一张记录着失败原因的表格。没有痕迹的方法，多半只是谈资。

所以，如果你也在焦虑「知道得不够多」，不妨反过来问：

过去一个月，我有没有完整地做过一件小事，并且留下了可以回看的东西？

如果没有，先去做那一件。信息差不会消失，但它会奖励那些愿意把一件事走完的人。`,
  },
  {
    id: 'art_demo_3',
    title: '别急着做个人品牌，先把这个问题想清楚',
    digest: '个人品牌不是头像、简介和更新频率，而是别人为什么愿意把注意力交给你。',
    column: '内容系统',
    tags: ['个人品牌', '定位'],
    status: 'drafting',
    updatedAt: '2026-12-11T13:05:00.000Z',
    body: `后台收到一条留言：老师，我做了半年个人品牌，粉丝还是不到一千，是不是定位有问题？

我没有马上回答。因为我见过太多人，把「定位」当成一个可以一次性想明白的答案。好像只要找到那个词，后面的内容就会自动长出来。

但定位不是想出来的，是被验证出来的。

## 先别写简介

大多数个人品牌的第一步都错了：先写一句漂亮的简介。

「帮助 1000 位职场人找到第二增长曲线。」「用设计让复杂的事情变简单。」这些话没有错，只是没有信息量。它们无法回答一个更具体的问题：你上一次帮谁解决了什么麻烦？

简介是对过去的总结，不是对未来的许愿。

## 一个更笨的起点

我通常建议从三个清单开始。

第一，过去一年，别人主动找你帮过什么忙。不要写「擅长沟通」这种词，写具体的事：改简历、选offer、梳理课程大纲、判断一个项目值不值得做。

第二，做这些事的时候，你比对方多知道什么。可能是一个行业里的隐性规则，可能是一种审美判断，也可能只是你踩过坑之后的谨慎。

第三，你愿意反复讲什么。个人品牌最终会变成一件重复的事。如果你讲三次就烦了，它很难成为品牌。

这三个清单的交集，才是定位的原材料。

## 品牌是别人替你总结的

我们总以为个人品牌是自己设计出来的。其实更多时候，它是别人在某个具体时刻，用一个词把你记住。

那个词可能不高级，甚至不准确。但只要它足够具体，就会带来下一次转介绍。

所以，与其问「我的定位是什么」，不如问：

最近有谁，在什么场景下，因为什么原因，向别人提到了我？

这个问题很残忍。它会让你发现，自己以为的标签，和别人实际记住的东西，可能完全不是一回事。

但只有先看见这个差距，定位才真正开始。`,
  },
  {
    id: 'art_demo_4',
    title: '一个普通人的内容系统：从有灵感到发出去',
    digest: '不靠灵感，不靠自律，靠一条足够短的路径。',
    column: '内容系统',
    tags: ['写作', '系统'],
    status: 'review',
    updatedAt: '2026-12-08T06:40:00.000Z',
    body: `我以前很迷信灵感。

洗澡的时候想到一句话，赶紧擦手记下来；地铁上看到一个场景，掏出手机打两行字。素材越攒越多，真正发出去的东西却没有增加。

后来我意识到，问题不在于灵感太少，而在于从灵感到发布之间，路太长了。

## 把路缩短

我的内容系统现在只有四个格子：收进来、想清楚、写出来、发出去。

收进来，用一个入口。所有灵感、链接、截图、半句话，都丢进同一个收件箱。不分类，不整理，不要求完整。

想清楚，只问三个问题：这句话在反驳什么？我有什么自己的例子？读者看完能带走什么？

写出来，先写最丑的版本。不查资料，不调结构，不回头改。写完再打开第二遍。

发出去，设一个固定的时间。到了就发，不等到「再好一点」。

## 每个格子只做一件事

系统最容易失败的地方，是格子之间互相污染。

收集的时候想着「这个能不能写成文章」，就会开始自我审查；写作的时候想着「发出去会不会被笑话」，就会反复删改；发布之后盯着数据，就会怀疑选题。

我花了很久才学会：在哪个格子里，就只做那个格子的事。

收集时只负责记录，判断留给周末。写作时只负责写完，修改留给第二天。发布后只负责记录反馈，不复盘情绪。

## 系统不是为了更高效

最后说一句可能不太讨喜的话。

我建立这套系统，不是为了写更多。恰恰相反，是为了在不想写的时候，也能知道下一步该做什么；在很想写的时候，不被琐碎的流程消耗。

它像一条铺好的窄路。你不需要每天都充满热情，只需要走上去。

灵感仍然会来。但它不再是起点，只是路上偶尔遇到的一棵树。`,
  },
]

const IDEAS = [
  { id: 'idea_1', title: '为什么我的收藏夹越满，越不敢开始写', angle: '从「收集成瘾」写到行动瘫痪，落在具体的第一次发布。', audience: '内容新手', keywords: ['收藏', '行动'], heat: 4, status: 'open', source: '读者留言', createdAt: '2026-12-11T08:00:00.000Z' },
  { id: 'idea_2', title: '公众号排版不是审美问题，是阅读节奏问题', angle: '用三篇不同排版的文章做对比，讲清楚留白、字号和段落的关系。', audience: '公众号作者', keywords: ['排版', '阅读体验'], heat: 3, status: 'open', source: '编辑手记', createdAt: '2026-12-10T11:30:00.000Z' },
  { id: 'idea_3', title: '一人公司到底需不需要日更', angle: '反对「日更万能」，区分内容库存、选题密度和业务阶段。', audience: '独立创作者', keywords: ['日更', '一人公司'], heat: 5, status: 'writing', source: '社群讨论', createdAt: '2026-12-09T03:20:00.000Z' },
  { id: 'idea_4', title: '把 AI 当实习生，而不是老师', angle: '从「它什么都会」到「它需要被交代清楚」，讲协作方式的变化。', audience: '知识工作者', keywords: ['AI', '协作'], heat: 4, status: 'open', source: '自己的笔记', createdAt: '2026-12-07T14:10:00.000Z' },
  { id: 'idea_5', title: '写作卡住时，先去改标题', angle: '标题是文章的承诺；承诺不清，正文就会一直绕路。', audience: '写作者', tags: [], keywords: ['标题', '写作障碍'], heat: 2, status: 'used', source: '编辑手记', createdAt: '2026-12-05T01:50:00.000Z' },
]

const now = () => new Date().toISOString()

export function buildSeed(nowDate = new Date()) {
  const createdAt = nowDate.toISOString()
  const articles = ARTICLES.map(row => ({
    id: row.id,
    title: row.title,
    digest: row.digest ?? '',
    body: row.body,
    status: row.status,
    column: row.column,
    tags: row.tags ?? [],
    dnaId: DEMO_DNA_ID,
    author: '山窗',
    cover: null,
    images: [],
    metrics: row.metrics ?? null,
    publishedAt: row.publishedAt ?? null,
    createdAt: row.updatedAt ?? createdAt,
    updatedAt: row.updatedAt ?? createdAt,
  }))

  const sources = ARTICLES.slice(0, 4).map((row, index) => ({
    id: `src_demo_${index + 1}`,
    name: `${row.title}.md`,
    title: row.title,
    date: (row.publishedAt ?? row.updatedAt ?? createdAt).slice(0, 10),
    type: '',
    words: 0,
    images: 0,
    chars: 0,
    text: row.body,
    demo: true,
  }))

  const analyses = ARTICLES.slice(0, 4).map((row, index) => analyzeArticle({
    title: row.title,
    text: row.body,
    date: (row.publishedAt ?? row.updatedAt ?? createdAt).slice(0, 10),
  }))
  const agg = aggregateAnalyses(analyses)
  const layers = buildLocalLayers(sources, analyses, agg)
  sources.forEach((source, index) => {
    source.type = analyses[index].type
    source.words = analyses[index].words
    source.images = analyses[index].images
    source.chars = analyses[index].chars
  })
  const writing = localWritingLayer(layers, agg)
  const quality = qualityOf({ sources, analyses, agg, layers: { ...layers, writing }, writing })

  const dna = {
    id: DEMO_DNA_ID,
    name: '山窗札记',
    account: '山窗札记',
    niche: 'AI、内容系统与个体成长',
    audience: '内容创作者、独立开发者、知识工作者',
    language: 'zh',
    status: 'ready',
    demo: true,
    engine: 'local',
    sources,
    stats: statsForClient(agg),
    layers: {
      l1: { markdown: layers.l1, engine: 'local', updatedAt: createdAt },
      l2: { markdown: layers.l2, engine: 'local', updatedAt: createdAt },
      l3: { markdown: layers.l3, engine: 'local', updatedAt: createdAt },
      l4: { markdown: layers.l4, engine: 'local', updatedAt: createdAt },
      l5: { markdown: layers.l5, engine: 'local', updatedAt: createdAt },
      l6: { markdown: layers.l6, engine: 'local', updatedAt: createdAt },
      writing: { markdown: writing, engine: 'local', updatedAt: createdAt, chars: quality.writingChars },
    },
    quality,
    progress: null,
    error: null,
    createdAt,
    updatedAt: createdAt,
  }

  return {
    version: 1,
    demo: true,
    profile: {
      name: '山窗札记',
      handle: 'shanchuan_note',
      intro: '写 AI、内容系统，以及一个普通人的长期主义。',
      audience: '对 AI 与个体生产力感兴趣的内容创作者、独立开发者',
      vertical: 'AI · 内容 · 个体成长',
    },
    activeDnaId: DEMO_DNA_ID,
    articles,
    ideas: IDEAS,
    dnAs: [dna],
    assets: [],
    chat: [],
    createdAt,
    updatedAt: createdAt,
  }
}

export function migrateState(state) {
  if (!state || typeof state !== 'object') return buildSeed()
  const next = { ...state }
  next.version = 1
  next.profile = { name: '未命名公众号', handle: '', intro: '', audience: '', vertical: '', ...(next.profile ?? {}) }
  next.articles = Array.isArray(next.articles) ? next.articles : []
  next.ideas = Array.isArray(next.ideas) ? next.ideas : []
  next.dnAs = Array.isArray(next.dnAs) ? next.dnAs : []
  next.assets = Array.isArray(next.assets) ? next.assets : []
  next.chat = Array.isArray(next.chat) ? next.chat : []
  for (const article of next.articles) {
    article.tags = Array.isArray(article.tags) ? article.tags : []
    article.images = Array.isArray(article.images) ? article.images : []
    article.author = article.author ?? next.profile.name
    // 排期功能已移除：旧数据里的「已排期」退回为待发布。
    if (article.status === 'scheduled') article.status = 'ready'
    delete article.scheduledAt
    if (!article.topic && !article.topicDetached) {
      // 旧版宿主不认 idea.begin 时会退回“加选题→建稿”，topic 在那次写入里丢失。
      // 同一选题与稿件在很短时间内同标题创建，可以安全地把这段热点资料补回来。
      const created = Date.parse(article.createdAt || '')
      const idea = next.ideas.find(row => row.title === article.title &&
        Math.abs(Date.parse(row.createdAt || '') - created) <= 10 * 60 * 1000)
      if (idea) {
        const topic = writingTopic(idea)
        if (topic) article.topic = topic
      }
    }
  }
  // 仅迁移唯一且时间相符的旧稿。显式解除关联后 articleId 为 null，不再次回填。
  for (const idea of next.ideas) {
    if (idea.articleId!==undefined || idea.status!=='used') continue
    const matches=next.articles.filter(a=>!a.topicDetached && a.topic?.title===idea.title &&
      (a.createdAt===idea.updatedAt || a.createdAt===idea.createdAt) && !!a.createdAt)
    if (matches.length===1 && next.ideas.filter(i=>i.title===idea.title).length===1) {
      idea.articleId=matches[0].id
      idea.status=stageFor(matches[0])
    }
  }
  for (const dna of next.dnAs) {
    dna.sources = Array.isArray(dna.sources) ? dna.sources : []
    dna.layers = dna.layers ?? {}
    dna.progress = dna.progress ?? null
  }
  return next
}
