import type { Segment } from '@/lib/summaryHeadline'

/** A sentence whose amounts it leans on read in ink 700 (`<b>`, styled by `BODY`). */
export function Segments({ parts }: { parts: readonly Segment[] }) {
  return (
    <>
      {parts.map((part, index) => (part.strong ? <b key={index}>{part.text}</b> : <span key={index}>{part.text}</span>))}
    </>
  )
}
