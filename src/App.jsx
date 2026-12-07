import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/auth/ProtectedRoute';
import MainLayout from './components/layout/MainLayout';
import ErrorBoundary from './components/common/ErrorBoundary';

// ── Tải ngay (trang dùng thường xuyên) ──
import Login        from './pages/accounts/Login';
import Dashboard    from './pages/core/Dashboard';
import Maintenance  from './pages/core/Maintenance';
import DiemDanhAn   from './pages/nghiepvu/DiemDanhAn';
import DiemDanhNgu  from './pages/nghiepvu/DiemDanhNgu';
import LichTruc     from './pages/nghiepvu/LichTruc';

// ── Lazy load (trang ít dùng hơn, tải khi cần) ──
const LichTrucAdmin = lazy(() => import('./pages/nghiepvu/LichTrucAdmin'));
const LichTrucKhung = lazy(() => import('./pages/nghiepvu/LichTrucKhung'));
const DiemDanhGV    = lazy(() => import('./pages/nghiepvu/DiemDanhGV'));
const BaoCao        = lazy(() => import('./pages/nghiepvu/BaoCao'));
const BaoCaoTrucGV  = lazy(() => import('./pages/nghiepvu/BaoCaoTrucGV'));
const ThucDon       = lazy(() => import('./pages/nghiepvu/ThucDon'));
const GiaoVien      = lazy(() => import('./pages/quanli/GiaoVien'));
const HocSinh       = lazy(() => import('./pages/quanli/HocSinh'));
const InTheBanTru   = lazy(() => import('./pages/quanli/InTheBanTru'));
const Phong         = lazy(() => import('./pages/quanli/Phong'));
const VatDung       = lazy(() => import('./pages/quanli/VatDung'));
const CauHinh       = lazy(() => import('./pages/quanli/CauHinh'));
const Profile       = lazy(() => import('./pages/accounts/Profile'));
const TaiKhoan      = lazy(() => import('./pages/quanli/TaiKhoan'));
const TongHopChiTra = lazy(() => import('./pages/ketoan/TongHopChiTra'));
const KinhPhiHoatDong = lazy(() => import('./pages/ketoan/KinhPhiHoatDong'));

import { useAuth } from './hooks/useAuth';

const PageLoader = () => (
  <div style={{ textAlign: 'center', padding: '80px 20px', color: '#94a3b8' }}>
    <i className="fas fa-circle-notch fa-spin" style={{ fontSize: '2rem', color: '#009CFF' }}></i>
  </div>
);

function AppRoutes() {
  const { user, loading, systemStatus, refreshSystemStatus } = useAuth();
  const isSuperAdmin = Boolean(user && (user.is_superuser === true || user.role === 'super_admin'));
  const canAccessChiTra = Boolean(user && (isSuperAdmin || user.is_ke_toan || user.role === 'ke_toan'));

  if (loading) {
    return <PageLoader />;
  }

  // Khi hệ thống đang bật bảo trì:
  // Khóa toàn bộ các trang đối với mọi người dùng không phải Super Admin, CHỈ HIỂN THỊ MÀN HÌNH BẢO TRÌ (ảnh công trình bao-tri.jpg)!
  if (systemStatus?.bao_tri && !isSuperAdmin) {
    return <Maintenance status={systemStatus} onRetry={refreshSystemStatus} />;
  }

  return (
    <Routes>
      {/* ─── Public ─── */}
      <Route path="/login" element={<Login />} />
      <Route path="/maintenance" element={<Maintenance status={systemStatus} onRetry={refreshSystemStatus} />} />

      {/* ─── Protected ─── */}
      <Route
        element={
          <ProtectedRoute>
            <MainLayout />
          </ProtectedRoute>
        }
      >
        {/* Dashboard */}
        <Route index element={<Dashboard />} />
        <Route path="/" element={<Dashboard />} />

        {/* Nghiệp vụ */}
        <Route path="/diemdanh-an"     element={<DiemDanhAn />} />
        <Route path="/diemdanh-ngu"    element={<DiemDanhNgu />} />
        <Route path="/diemdanh-gv"     element={<DiemDanhGV />} />
        <Route path="/giam-sat-chot"   element={<Navigate to="/diemdanh-gv" replace />} />
        <Route path="/lich-truc"       element={<LichTruc />} />
        <Route path="/lich-truc-admin" element={<LichTrucAdmin />} />
        <Route path="/lich-truc-khung" element={<LichTrucKhung />} />
        <Route path="/thuc-don"        element={<ThucDon />} />
        <Route path="/bao-cao"         element={<BaoCao />} />
        <Route path="/bao-cao-truc"    element={<BaoCaoTrucGV />} />
        <Route
          path="/tong-hop-chi-tra"
          element={canAccessChiTra ? <TongHopChiTra /> : <Navigate to="/" replace />}
        />
        <Route
          path="/quan-ly-kinh-phi-hoat-dong"
          element={canAccessChiTra ? <KinhPhiHoatDong /> : <Navigate to="/" replace />}
        />

        {/* Quản lý */}
        <Route path="/giao-vien"      element={<GiaoVien />} />
        <Route path="/hoc-sinh"       element={<HocSinh />} />
        <Route path="/in-the-ban-tru" element={<InTheBanTru />} />
        <Route path="/phong"          element={<Phong />} />
        <Route path="/vat-dung"  element={<VatDung />} />
        <Route path="/cau-hinh"  element={<CauHinh />} />

        {/* Tài khoản */}
        <Route path="/profile"   element={<Profile />} />
        <Route path="/tai-khoan" element={<TaiKhoan />} />

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <AppRoutes />
          </Suspense>
        </ErrorBoundary>
      </AuthProvider>
    </BrowserRouter>
  );
}

