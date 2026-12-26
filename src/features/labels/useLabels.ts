import { useQuery } from '@tanstack/react-query'
import { getLabelCatalog, getMemberLabels } from '../../api/labels'
import { findMemberSourceGroup, isLabelsUnavailable } from './labelsModel'

// Query key (đợt rút gọn): ['labels','catalog', includeInactive] và ['labels','member', userId].
// Sau ghi danh mục ⇒ invalidate tiền tố ['labels'].

const CATALOG_STALE_MS = 5 * 60_000

export function useLabelCatalog(includeInactive: boolean, enabled = true) {
  return useQuery({
    queryKey: ['labels', 'catalog', includeInactive],
    queryFn: () => getLabelCatalog(includeInactive),
    staleTime: CATALOG_STALE_MS,
    enabled,
    retry: false,
  })
}

export function useMemberLabels(userId: number, enabled = true) {
  return useQuery({
    queryKey: ['labels', 'member', userId],
    queryFn: () => getMemberLabels(userId),
    enabled: enabled && userId > 0,
    retry: false,
  })
}

/**
 * Nhóm "Nguồn khách" cho form hội viên. `unavailable` (server chưa có bảng nhãn) hoặc không có nhóm ⇒ nơi dùng ẩn ô,
 * không chặn form hội viên.
 */
export function useMemberSourceGroup(enabled: boolean) {
  const query = useLabelCatalog(false, enabled)
  const group = findMemberSourceGroup(query.data?.groups)
  return {
    group,
    isLoading: query.isLoading,
    unavailable: query.isError && isLabelsUnavailable(query.error),
    isError: query.isError,
  }
}
