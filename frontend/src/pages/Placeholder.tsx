import { PAGE_TITLE } from '@/components/ui/surfaces'

export function Placeholder({ title }: { title: string }) {
  return <h1 className={PAGE_TITLE}>{title}</h1>
}
