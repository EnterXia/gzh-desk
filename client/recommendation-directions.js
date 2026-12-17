import { DIRECTIONS, DEFAULT_DIRECTION } from '../src/directions.js'

// 自定义关注词仅保留在设置中，推荐页和选题弹窗共用预设方向。
export const recommendationDirections = DIRECTIONS.filter(row => row.id !== 'custom')

export function recommendationDirection(id) {
  return recommendationDirections.some(row => row.id === id) ? id : DEFAULT_DIRECTION
}
