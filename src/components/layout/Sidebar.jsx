import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

const menuItems = [
    // ─── Tất cả roles ───
    { to: '/', icon: 'fas fa-th-large', label: 'Dashboard', roles: 'all' },

    // ─── Điểm danh ───
    { label: 'ĐIỂM DANH', type: 'label', customRoleCheck: (u) => u.can_diem_danh || u.is_quan_ly },
    { to: '/diemdanh-an', icon: 'fas fa-utensils', label: 'Điểm danh ăn', permission: 'can_diem_danh' },
    { to: '/diemdanh-ngu', icon: 'fas fa-bed', label: 'Điểm danh ngủ', permission: 'can_diem_danh' },
    { to: '/diemdanh-gv', icon: 'fas fa-user-check', label: 'Điểm danh GV', customRoleCheck: (u) => !u.is_hoc_vu && (u.is_admin || u.is_superuser || u.is_quan_ly) },
    // { to: '/giam-sat-chot',  icon: 'fas fa-tasks',      label: 'Thống kê điểm danh',      customRoleCheck: (u) => u.is_admin || u.is_superuser || u.is_quan_ly || u.is_hoc_vu },

    // ─── Lịch trực & Báo cáo ───
    { label: 'LỊCH TRỰC & BÁO CÁO', type: 'label', roles: 'authenticated' },
    { to: '/lich-truc', icon: 'fas fa-calendar-alt', label: 'Lịch trực GV', roles: 'authenticated' },
    { to: '/thuc-don', icon: 'fas fa-concierge-bell', label: 'Thực đơn bán trú', customRoleCheck: (u) => u.is_admin || u.is_superuser || u.is_quan_ly || u.is_ke_toan || u.is_hoc_vu || Boolean(u.has_phan_cong_truc) },
    { to: '/bao-cao-truc', icon: 'fab fa-google', label: 'Báo cáo Google Form', customRoleCheck: (u) => u.is_admin || u.is_superuser || u.is_quan_ly || u.is_hoc_vu || u.position?.toLowerCase().includes('giám đốc') || u.position?.toLowerCase().includes('hiệu trưởng') },
    { to: '/bao-cao', icon: 'fas fa-chart-bar', label: 'Thống kê & Báo cáo', customRoleCheck: (u) => !u.is_giao_vien && u.role !== 'giao_vien' && (u.is_admin || u.is_superuser || u.is_quan_ly || u.is_ke_toan || u.is_hoc_vu) },

    // ─── Kế toán (Chỉ Super Admin + Kế toán) ───
    { label: 'KẾ TOÁN', type: 'label', customRoleCheck: (u) => Boolean(u.is_superuser === true || u.role === 'super_admin' || u.is_ke_toan || u.role === 'ke_toan') },
    { to: '/tong-hop-chi-tra', icon: 'fas fa-file-invoice-dollar', label: 'Tổng hợp chi trả', customRoleCheck: (u) => Boolean(u.is_superuser === true || u.role === 'super_admin' || u.is_ke_toan || u.role === 'ke_toan') },
    { to: '/quan-ly-kinh-phi-hoat-dong', icon: 'fas fa-table-tennis', label: 'Table Tennis & English', customRoleCheck: (u) => Boolean(u.is_superuser === true || u.role === 'super_admin' || u.is_ke_toan || u.role === 'ke_toan') },

    // ─── Quản lý danh mục (Admin + Quản lý + Kế toán xem) ───
    { label: 'QUẢN LÝ DANH MỤC', type: 'label', customRoleCheck: (u) => u.can_quan_ly_danh_muc || u.is_ke_toan },
    { to: '/lich-truc-admin', icon: 'fas fa-calendar-check', label: 'Phân công theo Ngày', permission: 'can_quan_ly_danh_muc' },
    { to: '/lich-truc-khung', icon: 'fas fa-th', label: 'Lịch trực Cố định', permission: 'can_quan_ly_danh_muc' },
    { to: '/cau-hinh', icon: 'fas fa-sliders-h', label: 'Thiết lập', permission: 'can_quan_ly_danh_muc' },
    { to: '/vat-dung', icon: 'fas fa-boxes', label: 'Vật dụng', customRoleCheck: (u) => u.can_quan_ly_danh_muc || u.is_ke_toan },

    // ─── Quản trị (Admin only) ───
    { label: 'QUẢN TRỊ', type: 'label', permission: 'can_quan_tri' },
    { to: '/phong', icon: 'fas fa-door-open', label: 'Quản lý phòng', permission: 'can_quan_tri' },
    { to: '/hoc-sinh', icon: 'fas fa-user-graduate', label: 'Quản lý học sinh', permission: 'can_quan_tri' },
    { to: '/giao-vien', icon: 'fas fa-chalkboard-teacher', label: 'Quản lý giáo viên', permission: 'can_quan_tri' },
    { to: '/tai-khoan', icon: 'fas fa-users-cog', label: 'Quản lý tài khoản', permission: 'can_quan_tri' },

    // ─── Xem dữ liệu (Quản lý – read only) ───
    { label: 'XEM DỮ LIỆU', type: 'label', onlyQuanLy: true },
    { to: '/phong', icon: 'fas fa-door-open', label: 'Danh sách phòng', onlyQuanLy: true },
    { to: '/hoc-sinh', icon: 'fas fa-user-graduate', label: 'Danh sách học sinh', onlyQuanLy: true },
    { to: '/giao-vien', icon: 'fas fa-chalkboard-teacher', label: 'Danh sách giáo viên', onlyQuanLy: true },
];

export default function Sidebar({ collapsed, mobileOpen }) {
    const { user } = useAuth();
    const location = useLocation();

    const isActive = (to) => location.pathname === to;

    const canShow = (item) => {
        if (!user) return false;
        if (item.roles === 'all') return true;
        if (item.roles === 'authenticated') return true;
        if (item.permission && user[item.permission]) return true;
        if (item.customRoleCheck && item.customRoleCheck(user)) return true;
        if (item.onlyQuanLy && user.is_quan_ly && !user.can_quan_tri) return true;
        return false;
    };

    const avatarFallback = `https://ui-avatars.com/api/?name=${encodeURIComponent(user?.fullname || 'U')}&background=009CFF&color=fff&rounded=true`;

    const getAvatarUrl = (url) => {
        if (!url) return `${import.meta.env.BASE_URL}user.jpg`;
        if (url.startsWith('http://') || url.startsWith('https://')) return url;
        const cleanPath = url.startsWith('/') ? url.slice(1) : url;
        return `${import.meta.env.BASE_URL}${cleanPath}`;
    };

    return (
        <aside className={`sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`} id="sidebar">
            {/* Logo */}
            <Link to="/" className="sidebar-logo" style={{ textDecoration: 'none' }}>
                <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Logo THPT Lê Thị Hồng Gấm" />
                <div className="sidebar-logo-text">
                    <span className="sidebar-logo-title">QL BÁN TRÚ</span>
                    <span className="sidebar-logo-name">THPT Lê Thị Hồng Gấm</span>
                </div>
            </Link>

            {/* Menu */}
            <ul className="sidebar-menu">
                {menuItems.map((item, idx) => {
                    if (!canShow(item)) return null;

                    if (item.type === 'label') {
                        return <li key={idx} className="menu-label">{item.label}</li>;
                    }

                    return (
                        <li key={idx} className={isActive(item.to) ? 'active' : ''}>
                            <Link to={item.to}>
                                <i className={item.icon}></i>
                                <span>{item.label}</span>
                            </Link>
                        </li>
                    );
                })}
            </ul>

            {/* Sidebar User */}
            {user && (
                <div className="sidebar-user">
                    <div className="avatar-wrap">
                        <img
                            src={getAvatarUrl(user.avatar_url)}
                            alt="avatar"
                            onError={(e) => { e.target.src = avatarFallback; }}
                        />
                        <span className="online-dot status-online"></span>
                    </div>
                    <div>
                        <div className="sidebar-user-name">{user.fullname || user.username}</div>
                        <div className="sidebar-user-role">{user.role_display}</div>
                    </div>
                </div>
            )}
        </aside>
    );
}
