export const WORKROOM_PAGE_SIZE = 8

export function pageForActive(nodes, active, pageSize = WORKROOM_PAGE_SIZE) {
  const index = (Array.isArray(nodes) ? nodes : []).findIndex(node => node.id === active)
  return index < 0 ? 0 : Math.floor(index / pageSize)
}

export function pageWindow(nodes, page, pageSize = WORKROOM_PAGE_SIZE) {
  const list = Array.isArray(nodes) ? nodes : []
  const pages = Math.max(1, Math.ceil(list.length / pageSize))
  const current = Math.min(Math.max(0, Number.isFinite(Number(page)) ? Math.trunc(Number(page)) : 0), pages - 1)
  return { page: current, pages, items: list.slice(current * pageSize, (current + 1) * pageSize) }
}
