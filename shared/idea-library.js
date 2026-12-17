export const stages=[['research','待研究'],['open','待写'],['writing','写作中'],['used','已完成'],['archived','已归档']]

export function stageFor(article) {
  return ['ready','published'].includes(article.status)?'used':'writing'
}

export function topicKey(value) {
  return String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
}

export function similarIdeas(a,b) {
  if (a.id===b.id || a.status==='archived' || b.status==='archived') return false
  if ((a.link && a.link===b.link) || (a.hot && topicKey(a.hot)===topicKey(b.hot))) return true
  const left=topicKey(a.title),right=topicKey(b.title)
  if(left===right) return !!left
  if(Math.min(left.length,right.length)<6) return false
  const pairs=s=>new Set(Array.from({length:s.length-1},(_,i)=>s.slice(i,i+2)))
  const set=pairs(left),other=pairs(right)
  let hits=0
  for(const word of other) if(set.has(word)) hits++
  return 2*hits/(set.size+other.size)>=.68
}

export function selectIdeas(ideas,{query='',tag='',sort='createdAt',status='all'}={}) {
  const scores=row=>sort==='score' ? row.assessment?.score??-1 : sort==='heat' ? row.heat??0 : Date.parse(row.createdAt)||0
  return ideas.filter(row=>(status==='all'||status===row.status) && (!tag||row.tags?.includes(tag)) &&
    [row.title,row.hot,row.angle,row.source,...(row.tags??[]),...(row.keywords??[])].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||scores(b)-scores(a))
}

// 只比较同一链接、热点或至少共享一对相邻字符的标题。
export function similarityIndex(ideas) {
  const matches=new Map(ideas.map(i=>[i.id,[]]))
  const buckets=new Map()
  for(const idea of ideas) {
    if(idea.status==='archived') continue
    const key=topicKey(idea.title)
    const tokens=new Set(['title:'+key])
    if(idea.link) tokens.add('link:'+idea.link)
    if(idea.hot) tokens.add('hot:'+topicKey(idea.hot))
    for(let i=1;i<key.length;i++) tokens.add('pair:'+key.slice(i-1,i+1))
    const candidates=new Set()
    for(const token of tokens) {
      const bucket=buckets.get(token)??[]
      for(const candidate of bucket) candidates.add(candidate)
      bucket.push(idea)
      buckets.set(token,bucket)
    }
    for(const candidate of candidates) if(similarIdeas(idea,candidate)) {
      matches.get(candidate.id).push(idea)
      matches.get(idea.id).push(candidate)
    }
  }
  return matches
}
