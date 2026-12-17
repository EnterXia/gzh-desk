// 站点检索通过宿主联网服务执行，不把它标成原站热榜。
export const professionalSources = [
  ['openai','OpenAI','openai.com','官方发布'],
  ['anthropic','Anthropic','anthropic.com','官方发布'],
  ['googleai','Google AI','blog.google','官方发布'],
  ['deepseek','DeepSeek','api-docs.deepseek.com','模型与接口更新'],
  ['github','GitHub','github.com','开源项目与 Agent'],
  ['huggingface','Hugging Face','huggingface.co','模型与技术'],
  ['hackernews','Hacker News','news.ycombinator.com','技术讨论'],
  ['producthunt','Product Hunt','producthunt.com','新产品'],
  ['jiqizhixin','机器之心','jiqizhixin.com','AI 行业报道'],
  ['qbitai','量子位','qbitai.com','AI 行业报道'],
  ['kr36','36氪','36kr.com','产业与产品'],
  ['v2ex','V2EX','v2ex.com','开发者讨论'],
  ['weibosearch','微博','weibo.com','大众话题'],
].map(([id,name,domain,note])=>({
  id,name,domain,note:note+' · 站点检索',url:'https://'+domain,
  format:'json',path:'sources',transport:'search',category:'专业与行业',
  enabled:false,
}))
