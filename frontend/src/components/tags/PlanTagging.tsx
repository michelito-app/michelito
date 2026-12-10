import { t } from '@/i18n'
import { useTagTarget } from '@/lib/tagQueries'
import { TagPicker } from './TagPicker'

/** On an installment plan (in its edit sheet): "Add to a tag" (the whole plan; its charges come along and
 * what is left shows as still to pay). */
export function PlanTagging({ planId }: { planId: number }) {
  const target = useTagTarget()
  return (
    <div>
      <TagPicker
        label={t('tags.target.add')}
        busy={target.isPending}
        onPick={(id) => target.mutate({ id, kind: 'installments', targetId: planId, on: true })}
      />
    </div>
  )
}
