import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { staffRightsApi } from '../api/staffRights';
import { staffRolesApi, type RightsFunction } from '../api/staffRoles';
import { getUsers } from '../api/users';
import { Button, InlineAlert, ListPagination, PageHeader } from '../design-system/components';
import { RightsTree } from '../features/staff-roles/RightsTree';
import { grantedCodes } from '../features/staff-roles/rightsTreeModel';
import { isRoleBound, roleBoundNotice, usableStaffRoleRows } from '../features/staff-roles/staffRolesModel';
import { pushToast as showToast } from '../store/toast';

const STAFF_PAGE_SIZE = 50

export function StaffRightsPage() {
  const queryClient = useQueryClient();
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(null);

  const [localCheckedCodes, setLocalCheckedCodes] = useState<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState('');
  const [staffPage, setStaffPage] = useState(0);

  // Lấy danh sách staff
  const { data: staffResponse, isLoading: isStaffLoading } = useQuery({
    queryKey: ['users', 'staff', staffPage, searchTerm],
    queryFn: () => getUsers('staff', STAFF_PAGE_SIZE, staffPage * STAFF_PAGE_SIZE, searchTerm.trim() || undefined),
  });
  const staffData = staffResponse?.items ?? [];

  // Lấy quyền của staff đã chọn
  const { data: rightsData, isLoading: isRightsLoading } = useQuery({
    queryKey: ['staffRights', selectedStaffId],
    queryFn: async () => {
      if (!selectedStaffId) return null;
      const response = await staffRightsApi.getRights(selectedStaffId);
      const functions: RightsFunction[] = response.functions || [];
      return { allFunctions: functions };
    },
    enabled: !!selectedStaffId,
  });

  // Vai trò nhân viên (task staff-roles): chỉ để biết nhân viên đang chọn có thuộc vai trò không. Mọi lỗi — kể cả
  // ROLES_DISABLED (tính năng tắt) hay máy chủ cũ chưa có route — ⇒ không có dữ liệu ⇒ coi như "Tuỳ chỉnh", KHÔNG báo lỗi.
  // React Query GIỮ data của lần thành công trước khi refetch lỗi: sau khi tắt tính năng cache cũ vẫn còn ⇒ chỉ dùng dữ liệu
  // khi query KHÔNG lỗi (usableStaffRoleRows), nếu không nút Lưu bị khoá nhầm dù tính năng đã tắt.
  const staffRoleQuery = useQuery({
    queryKey: ['staffRoles'],
    queryFn: () => staffRolesApi.listStaff(),
    retry: false,
    staleTime: 15_000,
  });
  const staffRoleRows = usableStaffRoleRows(staffRoleQuery);
  const selectedRole = staffRoleRows?.find((r) => r.staffId === selectedStaffId);
  const roleBound = isRoleBound(selectedRole?.state);

  // Mốc "đã lưu" để tô nền thay đổi chưa lưu trên cây quyền (xanh = mới tick, đỏ = bỏ tick); đổi sau khi lưu + refetch.
  const savedCodes = useMemo(() => grantedCodes(rightsData?.allFunctions ?? []), [rightsData]);

  // Khởi tạo state (checked) khi load xong quyền của một nhân viên
  useEffect(() => {
    if (rightsData?.allFunctions && rightsData.allFunctions.length > 0) {
      setLocalCheckedCodes(grantedCodes(rightsData.allFunctions));
    } else {
      setLocalCheckedCodes(new Set());
    }
  }, [rightsData, selectedStaffId]);

  const updateMutation = useMutation({
    mutationFn: ({ staffId, codes }: { staffId: number, codes: string[] }) => staffRightsApi.updateRights(staffId, codes),
    onSuccess: () => {
      showToast('Cập nhật phân quyền thành công', 'success');
      queryClient.invalidateQueries({ queryKey: ['staffRights', selectedStaffId] });
    },
    onError: (err: any) => {
      showToast(`Lỗi: ${err.message}`, 'error');
    }
  });

  const handleSave = () => {
    if (!selectedStaffId || roleBound) return;
    updateMutation.mutate({
      staffId: selectedStaffId,
      codes: Array.from(localCheckedCodes)
    });
  };

  return (
    <div className="page-fill">
      <PageHeader
        eyebrow="Quản trị"
        title="Phân quyền nhân viên"
        actions={
          <Button
            type="button"
            variant="primary"
            onClick={handleSave}
            loading={updateMutation.isPending}
            disabled={!selectedStaffId || roleBound}
            title={roleBound ? 'Nhân viên thuộc vai trò — sửa quyền ở trang Vai trò nhân viên' : undefined}
          >
            {updateMutation.isPending ? 'Đang lưu...' : 'Lưu phân quyền'}
          </Button>
        }
      />
      <section className="page-card">
        <div style={{ display: 'flex', flex: 1, minHeight: 0, gap: '2rem' }}>

          {/* Cột 1: Danh sách nhân viên */}
          <div style={{ display: 'flex', flexDirection: 'column', width: '300px' }}>
            <label className="field compact-field" style={{ marginBottom: '1rem' }}>
              <span>Tìm kiếm tài khoản / tên</span>
              <input
                type="text"
                placeholder="Nhập tên đăng nhập..."
                value={searchTerm}
                onChange={e => {
                  setSearchTerm(e.target.value);
                  setStaffPage(0);
                  setSelectedStaffId(null);
                }}
              />
            </label>
            <ListPagination
              page={staffPage}
              canNext={staffData.length >= STAFF_PAGE_SIZE}
              onPrevious={() => {
                setStaffPage((page) => Math.max(0, page - 1));
                setSelectedStaffId(null);
              }}
              onNext={() => {
                setStaffPage((page) => page + 1);
                setSelectedStaffId(null);
              }}
            />
            <div className="table-card" style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
              <table className="data-table">
              <thead>
                <tr>
                  <th>Chọn Nhân Viên</th>
                </tr>
              </thead>
              <tbody>
                {isStaffLoading ? (
                  <tr><td style={{ padding: '1rem', textAlign: 'center' }}>Đang tải...</td></tr>
                ) : staffData.length > 0 ? (
                  staffData.map((staff: any) => {
                    // Dòng phụ chỉ hiện tên vai trò khi nhân viên được gán vai trò; không có thì để trống.
                    const staffRole = staffRoleRows?.find((r) => r.staffId === staff.userId)
                    const roleLabel = staffRole && isRoleBound(staffRole.state) ? staffRole.roleName?.trim() : ''
                    return (
                    <tr
                      key={staff.userId}
                      style={{
                        cursor: 'pointer',
                        backgroundColor: selectedStaffId === staff.userId ? 'var(--bg-active)' : 'transparent',
                        borderLeft: selectedStaffId === staff.userId ? '3px solid var(--primary)' : '3px solid transparent'
                      }}
                      onClick={() => setSelectedStaffId(staff.userId)}
                    >
                      <td>
                        <div style={{ fontWeight: 500, color: selectedStaffId === staff.userId ? 'var(--primary)' : 'inherit' }}>
                          {staff.userName}
                        </div>
                        {roleLabel ? (
                          <div style={{ fontSize: '0.85em', color: 'var(--text-muted)' }}>
                            Vai trò: {roleLabel}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                    )
                  })
                ) : (
                  <tr><td style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)' }}>Không có nhân viên</td></tr>
                )}
              </tbody>
            </table>
            </div>
          </div>

          {/* Cột 2: Bảng phân quyền */}
          <div className="table-card" style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
            {!selectedStaffId ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                Vui lòng chọn một nhân viên ở danh sách bên trái
              </div>
            ) : isRightsLoading ? (
              <div style={{ padding: '3rem', textAlign: 'center' }}>Đang tải quyền hạn...</div>
            ) : rightsData ? (
              <div>
                <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontWeight: 600 }}>Cấp quyền cho: <span style={{ color: 'var(--primary)' }}>{staffData.find((s:any) => s.userId === selectedStaffId)?.userName}</span></div>
                </div>
                {roleBound ? (
                  <div style={{ padding: '0.75rem 1rem' }}>
                    <InlineAlert tone={selectedRole?.state === 'drift' ? 'warning' : 'info'}>
                      {roleBoundNotice(selectedRole?.state, selectedRole?.roleName)}{' '}
                      <Link to="/staff-roles?tab=staff">Mở trang Vai trò nhân viên</Link>
                    </InlineAlert>
                  </div>
                ) : null}
                <RightsTree
                  functions={rightsData.allFunctions}
                  checked={localCheckedCodes}
                  onChange={setLocalCheckedCodes}
                  readOnly={roleBound}
                  baseline={savedCodes}
                />
              </div>
            ) : (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-error)' }}>Lỗi khi tải dữ liệu</div>
            )}
          </div>

        </div>
      </section>
    </div>
  );
}
