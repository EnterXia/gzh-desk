// ID 与旧版设置兼容。只登记可以直接读取的原站公开来源。
export const professionalSources = [
  ['openai', 'OpenAI', 'openai.com', 'rss', 'https://openai.com/news/rss.xml', '官方新闻 · RSS'],
  ['anthropic', 'Anthropic', 'anthropic.com', 'html', 'https://www.anthropic.com/news', '官方新闻页'],
  ['googleai', 'Google AI', 'blog.google', 'rss', 'https://blog.google/innovation-and-ai/technology/ai/rss/', 'AI 博客 · RSS'],
  ['deepseek', 'DeepSeek', 'api-docs.deepseek.com', 'html', 'https://api-docs.deepseek.com/zh-cn/updates/', '官方 API 更新日志'],
  ['github', 'GitHub', 'github.com', 'api', 'https://api.github.com/search/repositories?q=topic%3Aai&sort=stars&order=desc&per_page=30', 'AI 项目 · 按 Star 总数排序'],
  ['huggingface', 'Hugging Face', 'huggingface.co', 'api', 'https://huggingface.co/api/models?limit=30&sort=trendingScore', '热门模型 · API'],
  ['hackernews', 'Hacker News', 'news.ycombinator.com', 'api', 'https://hacker-news.firebaseio.com/v0/topstories.json', '热门讨论 · API'],
  ['producthunt', 'Product Hunt', 'producthunt.com', 'atom', 'https://www.producthunt.com/feed', '新产品 · Atom'],
  ['qbitai', '量子位', 'qbitai.com', 'rss', 'https://www.qbitai.com/feed', 'AI 行业报道 · RSS'],
  ['kr36', '36氪', '36kr.com', 'rss', 'https://www.36kr.com/feed', '产业与产品 · RSS'],
  ['v2ex', 'V2EX', 'v2ex.com', 'api', 'https://www.v2ex.com/api/topics/hot.json', '热门讨论 · API'],
].map(([id, name, domain, transport, url, note]) => ({
  id, name, domain, transport, url, note, category: '专业与行业', enabled: false,
  format: transport === 'api' ? 'json' : 'html',
  searchable: id === 'github' || id === 'huggingface',
}))
