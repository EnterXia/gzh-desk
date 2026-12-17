import React from 'react'
import { publicationInfo } from '../shared/publication.js'
import { Icon } from './ui.jsx'

const pad = n=>String(n).padStart(2,'0')
function localDate(date) {
  return [date.getFullYear(),pad(date.getMonth()+1),pad(date.getDate())].join('-')
}

export function Publication({topic, hideUnknown=false}) {
  const info = publicationInfo(topic)
  if (!info) return hideUnknown ? null : <small className="gz-publication">来源未标注发布时间</small>
  const date = new Date(info.date)
  const dateOnly = info.date.length===10
  const day = dateOnly ? info.date : localDate(date)
  const clock = dateOnly ? '' : ' '+pad(date.getHours())+':'+pad(date.getMinutes())
  const today = day===localDate(new Date())
  return <small className="gz-publication" data-today={today}>
    <Icon name="clock" size={13}/>{info.label}
    <time dateTime={info.date} title={day+clock}>{today?'今天':day}{clock}</time>
  </small>
}
