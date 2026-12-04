import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { Chart, ArcElement, BarElement, LineElement, CategoryScale, LinearScale, PointElement, Tooltip, Legend, Filler } from 'chart.js';
import * as XLSX from 'xlsx';
import api from '../../services/api';
import { formatLopList, getSortNames, sortStudentsForRoom, splitStudentsByTeachers } from '../../utils/stringUtils';
import { resolveSchoolInfo } from '../../utils/schoolInfo';
import { computeGsBanTruFromDates, DEFAULT_DON_GIA_GS_BAN_TRU } from '../../utils/gsBanTru';
import '../../styles/admin.css';
import './BaoCao.css';
import BaoCaoTongHopBanTruModal from '../../components/BaoCaoTongHopBanTruModal';
import ThongKeSiSoThangPanel from '../../components/ThongKeSiSoThangPanel';

Chart.register(ArcElement, BarElement, LineElement, CategoryScale, LinearScale, PointElement, Tooltip, Legend, Filler);

// ── Helpers ──────────────────────────────────────────────────────
const p2 = n => String(n).padStart(2, '0');
const DOWS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const DOW_NAMES_VN = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

const formatDateDMY = (dateStr) => {
    if (!dateStr) return '';
    const clean = String(dateStr).split('T')[0];
    const parts = clean.split('-');
    if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dateStr;
};

const addDaysFrontend = (dateStr, days) => {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const getDefaultSuatAnRange = (month, year) => {
    const pM = String(month).padStart(2, '0');
    const lastDayNum = new Date(year, month, 0).getDate();
    const startStr = `${year}-${pM}-01`;
    const endStr = `${year}-${pM}-${String(lastDayNum).padStart(2, '0')}`;
    return { startStr, endStr };
};

// ── Cấu hình mặc định các Đợt thanh toán bán trú (Fallback nếu CSDL chưa cấu hình) ──
const DEFAULT_DOT_THANH_TOAN_CONFIG = [
    { dot: 1, label: 'Đợt 1 (Tuần 1 - 4): 07/09/2026 → 02/10/2026', start: '2026-09-07', end: '2026-10-02', weeks: 'Tuần 1 - 4' },
    { dot: 2, label: 'Đợt 2 (Tuần 5 - 8): 05/10/2026 → 30/10/2026', start: '2026-10-05', end: '2026-10-30', weeks: 'Tuần 5 - 8' },
    { dot: 3, label: 'Đợt 3 (Tuần 9 - 12): 02/11/2026 → 27/11/2026', start: '2026-11-02', end: '2026-11-27', weeks: 'Tuần 9 - 12' },
    { dot: 4, label: 'Đợt 4 (Tuần 13 - 16): 30/11/2026 → 25/12/2026', start: '2026-11-30', end: '2026-12-25', weeks: 'Tuần 13 - 16' },
    { dot: 5, label: 'Đợt 5 (Tuần 17 - 20): 28/12/2026 → 22/01/2027', start: '2026-12-28', end: '2027-01-22', weeks: 'Tuần 17 - 20' },
    { dot: 6, label: 'Đợt 6 (Tuần 21 - 24): 25/01/2027 → 19/02/2027', start: '2027-01-25', end: '2027-02-19', weeks: 'Tuần 21 - 24' },
    { dot: 7, label: 'Đợt 7 (Tuần 25 - 28): 22/02/2027 → 19/03/2027', start: '2027-02-22', end: '2027-03-19', weeks: 'Tuần 25 - 28' },
    { dot: 8, label: 'Đợt 8 (Tuần 29 - 32): 22/03/2027 → 16/04/2027', start: '2027-03-22', end: '2027-04-16', weeks: 'Tuần 29 - 32' },
    { dot: 9, label: 'Đợt 9 (Tuần 33 - 36): 19/04/2027 → 14/05/2027', start: '2027-04-19', end: '2027-05-14', weeks: 'Tuần 33 - 36' },
    { dot: 10, label: 'Đợt 10 (Tuần 37 - 40): 17/05/2027 → 11/06/2027', start: '2027-05-17', end: '2027-06-11', weeks: 'Tuần 37 - 40' },
    { dot: 11, label: 'Đợt 11 (Tuần 41 - 43): 14/06/2027 → 30/06/2027', start: '2027-06-14', end: '2027-06-30', weeks: 'Tuần 41 - 43' },
];

export default function BaoCao() {
    const { user, systemStatus } = useAuth();
    const isSuperAdmin = Boolean(user && (user.is_superuser === true || user.role === 'super_admin'));
    const canExportHS = user?.is_admin || user?.is_superuser || user?.is_ke_toan || user?.is_hoc_vu;
    const canExportGV = Boolean(isSuperAdmin || user?.is_ke_toan || user?.role === 'ke_toan');
    const canAccessTaiChinh = Boolean(user?.is_admin || user?.is_superuser || user?.is_ke_toan);
    const [activeTab, setActiveTab] = useState('panel-hs');
    const [dotThanhToanConfig, setDotThanhToanConfig] = useState(DEFAULT_DOT_THANH_TOAN_CONFIG);

    // Tab Tài chính / Sổ thu tiền bán trú
    const [tcDotSelected, setTcDotSelected] = useState(1);
    const [tcLopSelected, setTcLopSelected] = useState('');
    const [tcData, setTcData] = useState([]);
    const [tcSummary, setTcSummary] = useState(null);
    const [tcIsKhoa, setTcIsKhoa] = useState(false);
    const [tcChuaChotError, setTcChuaChotError] = useState(null);
    const [tcLoading, setTcLoading] = useState(false);
    const [tcSearch, setTcSearch] = useState('');
    const [showThuTienModal, setShowThuTienModal] = useState(false);
    const [showMienGiamModal, setShowMienGiamModal] = useState(false);
    const [selectedHsForTc, setSelectedHsForTc] = useState(null);
    const [tcAmountInput, setTcAmountInput] = useState('');
    const [tcMethodInput, setTcMethodInput] = useState('tien_mat');
    const [tcNoteInput, setTcNoteInput] = useState('');
    const [tcMienGiamInput, setTcMienGiamInput] = useState('');
    const [tcLyDoMienGiamInput, setTcLyDoMienGiamInput] = useState('');

    const today = (() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();

    // Tab Học Sinh
    const [monthHS, setMonthHS] = useState(today.slice(0, 7));
    const [tuNgayHS, setTuNgayHS] = useState(`${today.slice(0, 7)}-01`);
    const [denNgayHS, setDenNgayHS] = useState(today);
    const [lopFilter, setLopFilter] = useState('');
    const [hsData, setHsData] = useState([]);
    const [hsChuaChotError, setHsChuaChotError] = useState(null);
    const [loadingHS, setLoadingHS] = useState(true);
    const [hsPage, setHsPage] = useState(0);
    const HS_PER_PAGE = 50;

    // Tab Giáo viên (Kỳ trực & Thanh toán & Thống kê theo khoảng ngày)
    const [subTabGV, setSubTabGV] = useState('ky_truc'); // 'ky_truc' | 'thong_ke'
    const [kyList, setKyList] = useState([]);
    const [selectedKyId, setSelectedKyId] = useState('');
    const [selectedKy, setSelectedKy] = useState(null);
    const [loadingKyList, setLoadingKyList] = useState(false);

    const initialDot = DEFAULT_DOT_THANH_TOAN_CONFIG.find(d => today >= d.start && today <= d.end) || DEFAULT_DOT_THANH_TOAN_CONFIG[0];
    const [tuNgayGV, setTuNgayGV] = useState(initialDot.start);
    const [denNgayGV, setDenNgayGV] = useState(today < initialDot.end ? today : initialDot.end);
    const [gvData, setGvData] = useState([]);
    const [giaAn, setGiaAn] = useState(0);
    const [giaNgu, setGiaNgu] = useState(0);
    const [quanLyName, setQuanLyName] = useState('');
    const [keToanName, setKeToanName] = useState('');
    const [loadingGV, setLoadingGV] = useState(true);

    // Modal Chốt kỳ
    const [showChotKyModal, setShowChotKyModal] = useState(false);
    const [chotTuNgay, setChotTuNgay] = useState('');
    const [chotDenNgay, setChotDenNgay] = useState(today);
    const [chotGhiChu, setChotGhiChu] = useState('');
    const [confirmChotKyText, setConfirmChotKyText] = useState('');
    const [previewChotData, setPreviewChotData] = useState(null);
    const [loadingPreviewChot, setLoadingPreviewChot] = useState(false);
    const [submittingChotKy, setSubmittingChotKy] = useState(false);

    // Sub-tab Thống kê tùy chọn
    const [tkTuNgay, setTkTuNgay] = useState('2026-09-07');
    const [tkDenNgay, setTkDenNgay] = useState('2026-09-30');
    const [thongKeData, setThongKeData] = useState(null);
    const [loadingThongKe, setLoadingThongKe] = useState(false);
    const [exportingTkPdf, setExportingTkPdf] = useState(false);
    const [showTongHopModal, setShowTongHopModal] = useState(false);

    // Thống kê Trực Giám sát Bán trú (Vũ Quốc Phong: Thứ 2, 3 | Huỳnh Đức Vịnh: Thứ 4, 5 × 250.000đ)
    const donGiaGsBanTru = parseInt(systemStatus?.phu_cap_gs_ban_tru, 10) || DEFAULT_DON_GIA_GS_BAN_TRU;
    const gsBanTruKySummary = useMemo(() => {
        const dates = new Set();
        (gvData || []).forEach(g => (g.ngay_an || []).forEach(d => dates.add(d)));
        if (dates.size === 0) {
            (gvData || []).forEach(g => (g.ngay_ngu || []).forEach(d => dates.add(d)));
        }
        return computeGsBanTruFromDates(Array.from(dates), donGiaGsBanTru);
    }, [gvData, donGiaGsBanTru]);

    const gsBanTruThongKeSummary = useMemo(() => {
        const list = thongKeData?.data || [];
        const dates = new Set();
        list.forEach(g => (g.ngay_an || []).forEach(d => dates.add(d)));
        if (dates.size === 0) {
            list.forEach(g => (g.ngay_ngu || []).forEach(d => dates.add(d)));
        }
        return computeGsBanTruFromDates(Array.from(dates), donGiaGsBanTru);
    }, [thongKeData, donGiaGsBanTru]);

    // Xuất báo cáo điểm danh ăn chính thức
    const [showExportAnModal, setShowExportAnModal] = useState(false);
    const [exportAnMonth, setExportAnMonth] = useState(new Date().getMonth() + 1);
    const [exportAnYear, setExportAnYear] = useState(new Date().getFullYear());
    const [exportAnRooms, setExportAnRooms] = useState([]);
    const [exportAnPhongList, setExportAnPhongList] = useState([]);
    const [exportingAn, setExportingAn] = useState(false);
    const [exportAnWeeksActive, setExportAnWeeksActive] = useState([]); // chỉ số tuần được chọn

    // Xuất báo cáo điểm danh ngủ chính thức
    const [showExportNguModal, setShowExportNguModal] = useState(false);
    const [exportNguMonth, setExportNguMonth] = useState(new Date().getMonth() + 1);
    const [exportNguYear, setExportNguYear] = useState(new Date().getFullYear());
    const [exportNguRooms, setExportNguRooms] = useState([]);
    const [exportNguPhongList, setExportNguPhongList] = useState([]);
    const [exportingNgu, setExportingNgu] = useState(false);
    const [exportNguWeeksActive, setExportNguWeeksActive] = useState([]); // chỉ số tuần được chọn

    // Xuất báo cáo ngày đặc biệt
    const [showSpecialModal, setShowSpecialModal] = useState(false);
    const [specialLoai, setSpecialLoai] = useState('an'); // 'an' | 'ngu'
    const [specialDate, setSpecialDate] = useState(today);
    const [exportingSpecial, setExportingSpecial] = useState(false);

    // Xuất / In danh sách HS vắng, phép theo ngày
    const [showHsVangModal, setShowHsVangModal] = useState(false);
    const [hsVangDate, setHsVangDate] = useState(today);
    const [hsVangLoai, setHsVangLoai] = useState('all'); // 'all' | 'an' | 'ngu'
    const [hsVangLop, setHsVangLop] = useState('');
    const [hsVangPhong, setHsVangPhong] = useState('');
    const [hsVangStatus, setHsVangStatus] = useState('all'); // 'all' | 'vang' | 'phep'
    const [hsVangData, setHsVangData] = useState(null);
    const [loadingHsVang, setLoadingHsVang] = useState(false);

    // Báo cáo tổng hợp theo lớp
    const [showTongHopLopModal, setShowTongHopLopModal] = useState(false);
    const [thLopCheDo, setThLopCheDo] = useState('dot'); // 'dot' (Chu kỳ 4 tuần) | 'thang' (Theo tháng)
    const [thLopDotSelected, setThLopDotSelected] = useState('1'); // Mặc định Đợt 1
    const [thLopMonth, setThLopMonth] = useState(today.slice(0, 7));
    const [thLopTuNgay, setThLopTuNgay] = useState('2026-09-07');
    const [thLopDenNgay, setThLopDenNgay] = useState('2026-10-02');
    const [thLopData, setThLopData] = useState(null);
    const [loadingThLop, setLoadingThLop] = useState(false);
    const [thLopSelected, setThLopSelected] = useState('');
    const [thLopDonGiaAn, setThLopDonGiaAn] = useState(38000);

    // Báo cáo Suất ăn hàng tháng cho bên cung cấp
    const [showSuatAnModal, setShowSuatAnModal] = useState(false);
    const [suatAnMonth, setSuatAnMonth] = useState(new Date().getMonth() + 1);
    const [suatAnYear, setSuatAnYear] = useState(new Date().getFullYear());
    const [suatAnTuNgay, setSuatAnTuNgay] = useState('');
    const [suatAnDenNgay, setSuatAnDenNgay] = useState('');
    const [suatAnLoading, setSuatAnLoading] = useState(false);
    const [suatAnData, setSuatAnData] = useState(null);
    const [suatAnRows, setSuatAnRows] = useState([]);
    const [suatAnNguoiLap, setSuatAnNguoiLap] = useState('Mai Quỳnh Châu');
    const [suatAnDaiDienCT, setSuatAnDaiDienCT] = useState('Lê Thị Ngọc Bích');
    const [suatAnGiamDoc, setSuatAnGiamDoc] = useState(() => resolveSchoolInfo(systemStatus).nguoiKy);
    const [suatAnChucVuKy, setSuatAnChucVuKy] = useState(() => resolveSchoolInfo(systemStatus).chucVuKyUpper);
    const [suatAnDiaDanh, setSuatAnDiaDanh] = useState('Thành phố Hồ Chí Minh');
    const [suatAnNgayKy, setSuatAnNgayKy] = useState('');
    const [suatAnSoGD, setSuatAnSoGD] = useState('SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH');
    const [suatAnTenTruong, setSuatAnTenTruong] = useState(() => resolveSchoolInfo(systemStatus).tenTruongUpper);
    const [suatAnBoPhan, setSuatAnBoPhan] = useState('BỘ PHẬN BÁN TRÚ');

    // Lấy tiền ăn từ Thiết lập hệ thống để đồng bộ tự động
    useEffect(() => {
        api.get('/api/cauhinh/')
            .then(res => {
                if (res.data?.he_thong?.tien_an) {
                    setThLopDonGiaAn(Number(res.data.he_thong.tien_an));
                }
            })
            .catch(() => {});
    }, []);

    // Lấy cấu hình các Đợt thanh toán từ CSDL
    useEffect(() => {
        let isMounted = true;
        api.get('/api/cauhinh/dot-thanh-toan/')
            .then(res => {
                if (res.data?.ok && Array.isArray(res.data.dots) && res.data.dots.length > 0 && isMounted) {
                    const mapped = res.data.dots.map(d => ({
                        dot: d.dot,
                        label: d.label,
                        start: d.tu_ngay,
                        end: d.den_ngay,
                        weeks: d.ghi_chu || `Đợt ${d.dot}`,
                        is_khoa: Boolean(d.is_khoa),
                        id: d.id
                    }));
                    setDotThanhToanConfig(mapped);
                }
            })
            .catch(() => {});
        return () => { isMounted = false; };
    }, []);

    // ── Xử lý Sổ Thu Tiền & Khóa Kỳ Kế Toán ──
    const fetchTaiChinh = async (dotVal, lopVal) => {
        setTcLoading(true);
        try {
            const dot = dotVal !== undefined ? dotVal : tcDotSelected;
            const lop = lopVal !== undefined ? lopVal : tcLopSelected;
            let url = `/api/taichinh/so-thu-tien/?dot=${dot}`;
            if (lop) url += `&lop=${encodeURIComponent(lop)}`;
            const res = await api.get(url);
            if (res.data?.ok) {
                setTcData(res.data.data || []);
                setTcSummary(res.data.summary || null);
                setTcIsKhoa(Boolean(res.data.is_khoa));
                setTcChuaChotError(res.data.chua_chot_error || null);
            }
        } catch (err) {
            console.error('Lỗi tải sổ thu tiền:', err);
        } finally {
            setTcLoading(false);
        }
    };

    const handleTcDotChange = (dotVal) => {
        setTcDotSelected(dotVal);
        fetchTaiChinh(dotVal, tcLopSelected);
    };

    const handleTcLopChange = (lopVal) => {
        setTcLopSelected(lopVal);
        fetchTaiChinh(tcDotSelected, lopVal);
    };

    const toggleKhoaDot = async () => {
        const activeDot = dotThanhToanConfig.find(d => String(d.dot) === String(tcDotSelected));
        if (!activeDot?.id) return;
        const willLock = !activeDot.is_khoa;
        const confirmMsg = willLock
            ? `Thầy/Cô có chắc chắn muốn KHÓA SỔ ${activeDot.label}?\nSau khi khóa, toàn bộ điểm danh và biên lai trong đợt này sẽ bị cố định.`
            : `Thầy/Cô có chắc chắn muốn MỞ KHÓA SỔ ${activeDot.label}?\nSau khi mở khóa, người dùng được phân quyền có thể tiếp tục chỉnh sửa.`;
        if (!window.confirm(confirmMsg)) return;

        try {
            const res = await api.post(`/api/cauhinh/dot-thanh-toan/${activeDot.id}/khoa`, { is_khoa: willLock });
            if (res.data?.ok) {
                setDotThanhToanConfig(prev => prev.map(d => d.id === activeDot.id ? { ...d, is_khoa: willLock } : d));
                setTcIsKhoa(willLock);
                alert(res.data.message);
            }
        } catch (err) {
            alert(err.response?.data?.error || 'Lỗi cập nhật trạng thái khóa sổ');
        }
    };

    const syncPhaiThu = async () => {
        if (tcIsKhoa) {
            alert('Đợt này đã bị khóa sổ kế toán, không thể đồng bộ lại.');
            return;
        }
        if (!window.confirm(`Đồng bộ lại số tiền phải thu từ dữ liệu điểm danh thực tế cho Đợt ${tcDotSelected}?`)) return;
        setTcLoading(true);
        try {
            const res = await api.post('/api/taichinh/dong-bo-phai-thu/', { dot: tcDotSelected });
            if (res.data?.ok) {
                alert(res.data.message);
                fetchTaiChinh(tcDotSelected, tcLopSelected);
            }
        } catch (err) {
            alert(err.response?.data?.error || 'Lỗi đồng bộ tiền phải thu');
        } finally {
            setTcLoading(false);
        }
    };

    const openThuTienModal = (hs) => {
        setSelectedHsForTc(hs);
        setTcAmountInput(hs.con_lai > 0 ? hs.con_lai : hs.so_tien_phai_thu);
        setTcMethodInput(hs.hinh_thuc_thu || 'tien_mat');
        setTcNoteInput(hs.ghi_chu || '');
        setShowThuTienModal(true);
    };

    const submitThuTien = async () => {
        if (!selectedHsForTc) return;
        try {
            const res = await api.post('/api/taichinh/thu-tien/', {
                ma_hs_id: selectedHsForTc.ma_hs_id,
                dot: tcDotSelected,
                so_tien_da_thu: tcAmountInput,
                hinh_thuc_thu: tcMethodInput,
                ghi_chu: tcNoteInput,
                so_tien_phai_thu: selectedHsForTc.so_tien_phai_thu
            });
            if (res.data?.ok) {
                setShowThuTienModal(false);
                fetchTaiChinh(tcDotSelected, tcLopSelected);
            }
        } catch (err) {
            alert(err.response?.data?.error || 'Lỗi lưu thu tiền');
        }
    };

    const openMienGiamModal = (hs) => {
        setSelectedHsForTc(hs);
        setTcMienGiamInput(hs.so_tien_mien_giam || 0);
        setTcLyDoMienGiamInput(hs.ly_do_mien_giam || '');
        setShowMienGiamModal(true);
    };

    const submitMienGiam = async () => {
        if (!selectedHsForTc) return;
        try {
            const res = await api.post('/api/taichinh/mien-giam/', {
                ma_hs_id: selectedHsForTc.ma_hs_id,
                dot: tcDotSelected,
                so_tien_mien_giam: tcMienGiamInput,
                ly_do_mien_giam: tcLyDoMienGiamInput,
                so_tien_phai_thu: selectedHsForTc.so_tien_phai_thu
            });
            if (res.data?.ok) {
                setShowMienGiamModal(false);
                fetchTaiChinh(tcDotSelected, tcLopSelected);
            }
        } catch (err) {
            alert(err.response?.data?.error || 'Lỗi cập nhật miễn giảm');
        }
    };

    // Lấy dữ liệu Báo cáo HS theo khoảng ngày linh hoạt
    useEffect(() => {
        if (!tuNgayHS || !denNgayHS) return;
        if (tuNgayHS > denNgayHS) return;
        setLoadingHS(true);
        const ctrl = new AbortController();
        api.get(`/api/baocao/diemdanh/?tu_ngay=${tuNgayHS}&den_ngay=${denNgayHS}&lop=${lopFilter}`, { signal: ctrl.signal })
            .then(res => {
                if (res.data?.ok) {
                    setHsData(res.data.data || []);
                    setHsChuaChotError(res.data.chua_chot_error || null);
                    setHsPage(0);
                }
            })
            .catch(err => { if (err?.name !== 'CanceledError') console.error(err); })
            .finally(() => setLoadingHS(false));
        return () => ctrl.abort();
    }, [tuNgayHS, denNgayHS, lopFilter]);

    const handleQuickSetHS = (type) => {
        const cur = new Date();
        const toYMD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (type === 'hom_nay') {
            setTuNgayHS(today);
            setDenNgayHS(today);
        } else if (type === 'tuan_nay') {
            const day = cur.getDay();
            const diffToMon = cur.getDate() - (day === 0 ? 6 : day - 1);
            const mon = new Date(new Date().setDate(diffToMon));
            const fri = new Date(mon);
            fri.setDate(mon.getDate() + 4);
            setTuNgayHS(toYMD(mon));
            setDenNgayHS(toYMD(fri));
        } else if (type === 'thang_nay') {
            const [y, m] = today.slice(0, 7).split('-');
            const lastDay = new Date(parseInt(y), parseInt(m), 0).getDate();
            setTuNgayHS(`${today.slice(0, 7)}-01`);
            setDenNgayHS(`${today.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`);
            setMonthHS(today.slice(0, 7));
        } else if (type === 'khai_giang_den_nay') {
            setTuNgayHS('2026-09-07');
            setDenNgayHS(today);
        }
    };

    const handleMonthHSChange = (monthStr) => {
        setMonthHS(monthStr);
        if (monthStr) {
            const [y, m] = monthStr.split('-');
            const lastDay = new Date(parseInt(y), parseInt(m), 0).getDate();
            setTuNgayHS(`${monthStr}-01`);
            setDenNgayHS(`${monthStr}-${String(lastDay).padStart(2, '0')}`);
        }
    };

    const getTimeRangeLabel = (start, end, isFromKyTruc = true) => {
        if (!start || !end) return '';
        if (isFromKyTruc && selectedKy && selectedKy.ten_ky) {
            return selectedKy.ten_ky;
        }
        const matchedKy = (kyList || []).find(k => k.tu_ngay === start && k.den_ngay === end);
        if (matchedKy && matchedKy.ten_ky) return matchedKy.ten_ky;

        const matchedDot = dotThanhToanConfig.find(d => d.start === start && d.end === end);
        if (matchedDot) return `Đợt ${matchedDot.dot} (${matchedDot.weeks || ''})`;

        if (start === '2026-09-07' && (end === '2027-01-22' || end === '2026-12-25')) return 'Học kỳ 1 (4 tháng)';
        if (start === '2027-01-25' && end === '2027-06-30') return 'Học kỳ 2';
        if (start === '2026-09-07' && end === '2027-06-30') return 'Cả năm học';

        const [y1, m1] = start.split('-');
        const [y2, m2] = end.split('-');
        if (y1 === y2 && m1 === m2) {
            return `Tháng ${parseInt(m1, 10)}/${y1}`;
        }
        return '';
    };

    // ── Lấy danh sách kỳ trực GV ──
    const fetchKyList = async (preferredKyId = null) => {
        setLoadingKyList(true);
        try {
            const res = await api.get('/api/baocao/ky-truc/');
            if (res.data?.ok) {
                const list = res.data.data || [];
                setKyList(list);
                if (list.length > 0) {
                    let targetId = preferredKyId;
                    if (!targetId || !list.some(k => String(k.id) === String(targetId))) {
                        const activeKy = list.find(k => k.trang_thai === 'dang_dien_ra');
                        targetId = activeKy ? activeKy.id : list[0].id;
                    }
                    setSelectedKyId(targetId);
                }
            }
        } catch (err) {
            console.error('Lỗi khi tải danh sách kỳ trực:', err);
        } finally {
            setLoadingKyList(false);
        }
    };

    // ── Lấy chi tiết kỳ trực được chọn ──
    const fetchKyDetail = async (kyId) => {
        if (!kyId) return;
        setLoadingGV(true);
        try {
            const res = await api.get(`/api/baocao/ky-truc/${kyId}/chi-tiet`);
            if (res.data?.ok) {
                const ky = res.data.ky;
                setSelectedKy(ky);
                setTuNgayGV(ky.tu_ngay);
                setDenNgayGV(ky.den_ngay || res.data.effectiveEnd || today);
                const sortedGv = (res.data.gv_list || res.data.data || []).sort((a, b) => {
                    const nameA = getSortNames(a.ho_ten);
                    const nameB = getSortNames(b.ho_ten);
                    let cmp = nameA.first.localeCompare(nameB.first, 'vi');
                    if (cmp !== 0) return cmp;
                    cmp = nameA.last.localeCompare(nameB.last, 'vi');
                    if (cmp !== 0) return cmp;
                    return nameA.middle.localeCompare(nameB.middle, 'vi');
                });
                setGvData(sortedGv);
                setGiaAn(res.data.don_gia_an || 0);
                setGiaNgu(res.data.don_gia_ngu || 0);
                setQuanLyName(res.data.quan_ly_name || '');
                setKeToanName(res.data.ke_toan_name || '');
            }
        } catch (err) {
            console.error('Lỗi khi tải chi tiết kỳ trực:', err);
        } finally {
            setLoadingGV(false);
        }
    };

    // Effect tự động tải danh sách và chi tiết kỳ khi mở tab Giáo viên
    useEffect(() => {
        if (canExportGV && activeTab === 'panel-gv' && subTabGV === 'ky_truc') {
            if (kyList.length === 0) {
                fetchKyList();
            } else if (selectedKyId) {
                fetchKyDetail(selectedKyId);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeTab, canExportGV, selectedKyId, subTabGV, kyList.length]);

    // ── Xem trước chốt kỳ trực ──
    const fetchPreviewChot = async (denNgay, tuNgay) => {
        if (!selectedKyId || !denNgay) return;
        setLoadingPreviewChot(true);
        try {
            const qTu = tuNgay ? `&tu_ngay=${tuNgay}` : '';
            const res = await api.get(`/api/baocao/ky-truc/${selectedKyId}/preview-chot?den_ngay=${denNgay}${qTu}`);
            if (res.data?.ok) {
                setPreviewChotData(res.data.preview);
            } else {
                setPreviewChotData(null);
            }
        } catch (err) {
            console.error('Lỗi xem trước chốt kỳ:', err);
            setPreviewChotData(null);
        } finally {
            setLoadingPreviewChot(false);
        }
    };

    // ── Thực hiện chốt kỳ trực ──
    const submitChotKy = async () => {
        if (!selectedKyId || !chotDenNgay) return;
        if (chotTuNgay && chotDenNgay && chotTuNgay > chotDenNgay) {
            alert('Từ ngày không được lớn hơn Đến ngày.');
            return;
        }
        if (confirmChotKyText.trim().toLowerCase() !== 'tôi chốt') {
            alert('Vui lòng nhập chính xác "Tôi chốt" để xác nhận.');
            return;
        }
        setSubmittingChotKy(true);
        try {
            const res = await api.post(`/api/baocao/ky-truc/${selectedKyId}/chot`, {
                tu_ngay: chotTuNgay || selectedKy?.tu_ngay,
                den_ngay: chotDenNgay,
                ghi_chu: chotGhiChu
            });
            if (res.data?.ok) {
                alert(res.data.message || 'Đã chốt kỳ thành công!');
                setShowChotKyModal(false);
                setChotGhiChu('');
                setConfirmChotKyText('');
                await fetchKyList(res.data.closed_ky?.id || res.data.new_ky?.id);
            }
        } catch (err) {
            console.error('Lỗi chốt kỳ:', err);
            alert(err.response?.data?.error || 'Có lỗi xảy ra khi chốt kỳ');
        } finally {
            setSubmittingChotKy(false);
        }
    };

    // ── Thống kê tiền trực theo khoảng ngày tùy chọn ──
    const [exportingTkCongPdf, setExportingTkCongPdf] = useState(false);
    const fetchThongKe = async (tu = tkTuNgay, den = tkDenNgay) => {
        if (!tu || !den || tu > den) {
            alert('Vui lòng chọn khoảng ngày hợp lệ (Từ ngày ≤ Đến ngày)!');
            return null;
        }
        setLoadingThongKe(true);
        try {
            const res = await api.get(`/api/baocao/thong-ke-luong-gv/?tu_ngay=${tu}&den_ngay=${den}`);
            if (res.data?.ok) {
                const sortedGv = (res.data.data || []).sort((a, b) => {
                    const nameA = getSortNames(a.ho_ten);
                    const nameB = getSortNames(b.ho_ten);
                    let cmp = nameA.first.localeCompare(nameB.first, 'vi');
                    if (cmp !== 0) return cmp;
                    cmp = nameA.last.localeCompare(nameB.last, 'vi');
                    if (cmp !== 0) return cmp;
                    return nameA.middle.localeCompare(nameB.middle, 'vi');
                });
                if (res.data.quan_ly_name && !quanLyName) setQuanLyName(res.data.quan_ly_name);
                if (res.data.ke_toan_name && !keToanName) setKeToanName(res.data.ke_toan_name);
                const fullResult = {
                    ...res.data,
                    tu_ngay: tu,
                    den_ngay: den,
                    data: sortedGv
                };
                setThongKeData(fullResult);
                return fullResult;
            }
            return null;
        } catch (err) {
            console.error('Lỗi khi tải thống kê:', err);
            alert(err.response?.data?.error || 'Có lỗi xảy ra khi tải thống kê');
            return null;
        } finally {
            setLoadingThongKe(false);
        }
    };

    // Xuất Excel Bảng Công (Khung nằm ngang) cho Thống kê theo khoảng ngày
    const exportThongKeCongExcel = async () => {
        let currentData = thongKeData;
        if (!currentData || currentData.tu_ngay !== tkTuNgay || currentData.den_ngay !== tkDenNgay) {
            currentData = await fetchThongKe(tkTuNgay, tkDenNgay);
        }
        const listGv = currentData?.data || [];
        if (listGv.length === 0) {
            return alert('Không có dữ liệu công trực trong khoảng ngày này để xuất!');
        }
        const startStr = currentData.tu_ngay || tkTuNgay;
        const endStr = currentData.den_ngay || tkDenNgay;
        const tuNgayDMY = formatDateDMY(startStr);
        const denNgayDMY = formatDateDMY(endStr);
        const timeLabel = getTimeRangeLabel(startStr, endStr, false);
        const [yStart, mStart] = startStr.split('-');
        const year = parseInt(yStart, 10);
        const month = parseInt(mStart, 10);

        const activeDates = new Set();
        listGv.forEach(g => {
            (g.ngay_an || []).forEach(d => activeDates.add(d));
            (g.ngay_ngu || []).forEach(d => activeDates.add(d));
        });
        const workDays = Array.from(activeDates).sort().map(dateStr => {
            const d = new Date(dateStr);
            const dow = d.getDay();
            return {
                dateStr,
                dayNum: d.getDate(),
                dowStr: (dow === 1) ? '2' : (dow === 2) ? '3' : (dow === 3) ? '4' : (dow === 4) ? '5' : (dow === 5) ? '6' : (dow === 6) ? '7' : 'CN'
            };
        });

        const listAn = listGv.filter(g => (g.so_ca_an || 0) > 0);
        const listNgu = listGv.filter(g => (g.so_ca_ngu || 0) > 0);

        const daysAn = workDays.filter(wd => listGv.some(g => (g.ngay_an || []).includes(wd.dateStr)));
        const activeDaysAn = daysAn.length > 0 ? daysAn : workDays;

        const daysNgu = workDays.filter(wd => listGv.some(g => (g.ngay_ngu || []).includes(wd.dateStr)));
        const activeDaysNgu = daysNgu.length > 0 ? daysNgu : workDays;

        const sumCaAn = currentData.summary?.totCaAn ?? listGv.reduce((s, g) => s + (g.so_ca_an || 0), 0);
        const sumCaNgu = currentData.summary?.totCaNgu ?? listGv.reduce((s, g) => s + (g.so_ca_ngu || 0), 0);

        const headerRowAn = ['STT', 'Giáo viên', ...activeDaysAn.map(d => {
            const parts = d.dateStr.split('-');
            return `T${d.dowStr} (${parts[2]}/${parts[1]})`;
        }), 'Tổng', 'Ký tên'];
        const renderAn = listAn.length > 0 ? listAn : listGv;
        const dataRowsAn = renderAn.map((g, i) => {
            const row = [i + 1, g.ho_ten + (g.is_ngoai ? ' (Ngoài DS)' : '')];
            activeDaysAn.forEach(wd => {
                row.push((g.ngay_an || []).includes(wd.dateStr) ? 1 : '');
            });
            row.push(g.so_ca_an || 0);
            row.push('');
            return row;
        });
        const totalRowAn = ['', 'TỔNG CỘNG', ...activeDaysAn.map(wd => renderAn.filter(g => (g.ngay_an || []).includes(wd.dateStr)).length || ''), sumCaAn, ''];
        dataRowsAn.push(totalRowAn);

        const headerRowNgu = ['STT', 'Giáo viên', ...activeDaysNgu.map(d => {
            const parts = d.dateStr.split('-');
            return `T${d.dowStr} (${parts[2]}/${parts[1]})`;
        }), 'Tổng', 'Ký tên'];
        const renderNgu = listNgu.length > 0 ? listNgu : listGv;
        const dataRowsNgu = renderNgu.map((g, i) => {
            const row = [i + 1, g.ho_ten + (g.is_ngoai ? ' (Ngoài DS)' : '')];
            activeDaysNgu.forEach(wd => {
                row.push((g.ngay_ngu || []).includes(wd.dateStr) ? 1 : '');
            });
            row.push(g.so_ca_ngu || 0);
            row.push('');
            return row;
        });
        const totalRowNgu = ['', 'TỔNG CỘNG', ...activeDaysNgu.map(wd => renderNgu.filter(g => (g.ngay_ngu || []).includes(wd.dateStr)).length || ''), sumCaNgu, ''];
        dataRowsNgu.push(totalRowNgu);

        const wb = XLSX.utils.book_new();
        const namHoc = month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
        const wsAn = XLSX.utils.aoa_to_sheet([
            [`BẢNG TÍNH CÔNG BÁN TRÚ ĂN${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''} - NĂM HỌC ${namHoc}`],
            [`(Từ ngày ${tuNgayDMY} đến ${denNgayDMY})`],
            [],
            headerRowAn,
            ...dataRowsAn
        ]);
        wsAn['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headerRowAn.length - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: headerRowAn.length - 1 } }];
        XLSX.utils.book_append_sheet(wb, wsAn, 'Công Ăn');

        const wsNgu = XLSX.utils.aoa_to_sheet([
            [`BẢNG TÍNH CÔNG BÁN TRÚ NGỦ${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''} - NĂM HỌC ${namHoc}`],
            [`(Từ ngày ${tuNgayDMY} đến ${denNgayDMY})`],
            [],
            headerRowNgu,
            ...dataRowsNgu
        ]);
        wsNgu['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headerRowNgu.length - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: headerRowNgu.length - 1 } }];
        XLSX.utils.book_append_sheet(wb, wsNgu, 'Công Ngủ');

        const gsSummaryTkEx = computeGsBanTruFromDates(activeDaysAn.map(d => d.dateStr), donGiaGsBanTru);
        const headerRowGs = ['STT', 'Họ và tên', 'Lịch trực', ...activeDaysAn.map(d => {
            const parts = d.dateStr.split('-');
            return `T${d.dowStr} (${parts[2]}/${parts[1]})`;
        }), 'Số ngày', 'Đơn giá', 'Thành tiền', 'Ký tên'];
        const dataRowsGs = gsSummaryTkEx.rows.map((g, i) => [
            i + 1,
            g.ho_ten,
            g.lich_truc,
            ...activeDaysAn.map(wd => (g.ngay_gs || []).includes(wd.dateStr) ? 1 : ''),
            g.so_ca,
            gsSummaryTkEx.donGia,
            g.thanh_tien,
            ''
        ]);
        dataRowsGs.push([
            '',
            'TỔNG CỘNG',
            '',
            ...activeDaysAn.map(wd => gsSummaryTkEx.rows.filter(g => (g.ngay_gs || []).includes(wd.dateStr)).length || ''),
            gsSummaryTkEx.totalDays,
            '',
            gsSummaryTkEx.totalMoney,
            ''
        ]);
        const wsGs = XLSX.utils.aoa_to_sheet([
            [`BẢNG TÍNH CÔNG TRỰC GIÁM SÁT BÁN TRÚ${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''} - NĂM HỌC ${namHoc}`],
            [`(Từ ngày ${tuNgayDMY} đến ${denNgayDMY} — ĐG: ${gsSummaryTkEx.donGia.toLocaleString('vi-VN')}đ/ngày)`],
            [],
            headerRowGs,
            ...dataRowsGs
        ]);
        wsGs['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headerRowGs.length - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: headerRowGs.length - 1 } }];
        XLSX.utils.book_append_sheet(wb, wsGs, 'Công GS Bán Trú');

        XLSX.writeFile(wb, `bang-cong-gv_${startStr}_den_${endStr}.xlsx`);
    };

    // Xuất PDF Bảng Công (Khung nằm ngang A4 Landscape - giống Kỳ chốt tiền trực, tự động co giãn vừa trang)
    const exportThongKeCongPDF = async () => {
        let currentData = thongKeData;
        if (!currentData || currentData.tu_ngay !== tkTuNgay || currentData.den_ngay !== tkDenNgay) {
            currentData = await fetchThongKe(tkTuNgay, tkDenNgay);
        }
        const listGv = currentData?.data || [];
        if (listGv.length === 0) {
            return alert('Không có dữ liệu công trực trong khoảng ngày này để xuất!');
        }
        setExportingTkCongPdf(true);
        try {
            const startStr = currentData.tu_ngay || tkTuNgay;
            const endStr = currentData.den_ngay || tkDenNgay;
            const tuNgayDMY = formatDateDMY(startStr);
            const denNgayDMY = formatDateDMY(endStr);
            const timeLabel = getTimeRangeLabel(startStr, endStr, false);
            const [yStart, mStart] = startStr.split('-');
            const year = parseInt(yStart, 10);
            const month = parseInt(mStart, 10);

            const activeDates = new Set();
            listGv.forEach(g => {
                (g.ngay_an || []).forEach(d => activeDates.add(d));
                (g.ngay_ngu || []).forEach(d => activeDates.add(d));
            });
            const workDays = Array.from(activeDates).sort().map(dateStr => {
                const d = new Date(dateStr);
                const dow = d.getDay();
                return {
                    dateStr,
                    dayNum: d.getDate(),
                    dowStr: (dow === 1) ? '2' : (dow === 2) ? '3' : (dow === 3) ? '4' : (dow === 4) ? '5' : (dow === 5) ? '6' : (dow === 6) ? '7' : 'CN'
                };
            });

            const listAn = listGv.filter(g => (g.so_ca_an || 0) > 0);
            const daysAn = workDays.filter(wd => listGv.some(g => (g.ngay_an || []).includes(wd.dateStr)));
            const activeDaysAn = daysAn.length > 0 ? daysAn : workDays;

            const listNgu = listGv.filter(g => (g.so_ca_ngu || 0) > 0);
            const daysNgu = workDays.filter(wd => listGv.some(g => (g.ngay_ngu || []).includes(wd.dateStr)));
            const activeDaysNgu = daysNgu.length > 0 ? daysNgu : workDays;

            const sumCaAn = currentData.summary?.totCaAn ?? listGv.reduce((s, g) => s + (g.so_ca_an || 0), 0);
            const sumCaNgu = currentData.summary?.totCaNgu ?? listGv.reduce((s, g) => s + (g.so_ca_ngu || 0), 0);

            const maxDays = Math.max(activeDaysAn.length, activeDaysNgu.length);
            const isVeryWide = maxDays > 26;
            const isWide = maxDays > 20 && maxDays <= 26;

            const pageMargin = isVeryWide ? '6mm 6mm' : (isWide ? '7mm 8mm' : '8mm 10mm');
            const tableFontSize = isVeryWide ? '8pt' : (isWide ? '8.8pt' : '9.5pt');
            const cellPad = isVeryWide ? '3px 1px' : (isWide ? '3px 2px' : '4px 3px');
            const dayMinWidth = isVeryWide ? '18px' : (isWide ? '23px' : '30px');
            const daySubFont = isVeryWide ? '6.5pt' : (isWide ? '7pt' : '7.5pt');
            const sttWidth = isVeryWide ? '26px' : (isWide ? '30px' : '36px');
            const tongWidth = isVeryWide ? '38px' : (isWide ? '45px' : '55px');
            const kyTenWidth = isVeryWide ? '56px' : (isWide ? '70px' : '85px');
            const namePad = isVeryWide ? '4px' : '8px';

            const namHoc = month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
            const subtitle = `${timeLabel ? timeLabel + ' - ' : ''}Năm học ${namHoc} (Từ ngày ${tuNgayDMY} đến ${denNgayDMY})`;

            const css = `*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Times New Roman',Times,serif;font-size:10.5pt;color:#000;padding:15px;}
.page{page-break-after:always; break-after:page;}
.page:last-child{page-break-after:auto; break-after:auto;}
h1{font-size:15pt;font-weight:bold;text-align:center;text-transform:uppercase;margin-bottom:4px;color:#000;}
.sub{font-size:10.5pt;text-align:center;font-style:italic;margin-bottom:12px;color:#333;}
.dt{width:100%;border-collapse:collapse;margin-bottom:15px;border:1px solid #000;font-size:${tableFontSize};}
.dt th,.dt td{border:1px solid #000;padding:${cellPad};text-align:center;vertical-align:middle;color:#000;}
.dt th{font-weight:bold;background:#ececec;}
.dt .name{text-align:left;padding-left:${namePad};padding-right:4px;white-space:nowrap;}
.dt th.name-hdr{text-align:left;padding-left:${namePad};}
.c{text-align:center}
.hdr-inner-an { margin-bottom: 12px; }
.ft-wrap-an { width:100%; margin-top:15px; font-size:10.5pt; display:flex; justify-content:space-between; page-break-inside:avoid; break-inside:avoid; }
.ft-left-an { flex:1; text-align:center; } .ft-right-an { flex:1; text-align:center; } .sig-space-an { height:55px; }
@page{size:A4 landscape;margin:${pageMargin};}
@media print{body{padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}*{color:#000!important}.dt th{background:#ececec!important}}`;

            let thAn = `<tr><th class="c" style="width:${sttWidth};">STT</th><th class="name-hdr">Giáo viên</th>`;
            activeDaysAn.forEach(wd => {
                const parts = wd.dateStr.split('-');
                thAn += `<th class="c" style="min-width:${dayMinWidth}; padding:3px 1px; line-height:1.15;">
                    <div>T${wd.dowStr}</div>
                    <div style="font-size:${daySubFont}; font-weight:normal; margin-top:2px;">${parts[2]}/${parts[1]}</div>
                </th>`;
            });
            thAn += `<th class="c" style="width:${tongWidth}; font-weight:bold; color:#059669;">Tổng</th><th class="c" style="width:${kyTenWidth}; font-weight:bold;">Ký tên</th></tr>`;

            let tbodyAn = '';
            const renderListAn = listAn.length > 0 ? listAn : listGv;
            renderListAn.forEach((g, idx) => {
                let tr = `<tr><td class="c">${idx + 1}</td><td class="name">${g.ho_ten}${g.is_ngoai ? ' <span style="font-size:8pt;font-style:italic;color:#92400e;">(Ngoài DS)</span>' : ''}</td>`;
                activeDaysAn.forEach(wd => {
                    const hasAn = (g.ngay_an || []).includes(wd.dateStr);
                    tr += `<td class="c">${hasAn ? '✓' : ''}</td>`;
                });
                tr += `<td class="c" style="font-weight:bold; color:#059669;">${g.so_ca_an || 0}</td><td class="c" style="height:26px;"></td></tr>`;
                tbodyAn += tr;
            });
            if (renderListAn.length === 0) {
                tbodyAn = `<tr><td colspan="${activeDaysAn.length + 4}" class="c" style="padding:14px; font-style:italic; color:#64748b;">Không có dữ liệu công trực ăn</td></tr>`;
            } else {
                tbodyAn += `<tr style="font-weight:bold; background:#f9fafb;">
                    <td class="c" colspan="2">TỔNG CỘNG</td>
                    ${activeDaysAn.map(wd => {
                        const cnt = renderListAn.filter(g => (g.ngay_an || []).includes(wd.dateStr)).length;
                        return `<td class="c">${cnt || ''}</td>`;
                    }).join('')}
                    <td class="c" style="font-weight:bold; color:#059669; font-size:10.5pt;">${sumCaAn}</td>
                    <td class="c"></td>
                </tr>`;
            }

            let thNgu = `<tr><th class="c" style="width:${sttWidth};">STT</th><th class="name-hdr">Giáo viên</th>`;
            activeDaysNgu.forEach(wd => {
                const parts = wd.dateStr.split('-');
                thNgu += `<th class="c" style="min-width:${dayMinWidth}; padding:3px 1px; line-height:1.15;">
                    <div>T${wd.dowStr}</div>
                    <div style="font-size:${daySubFont}; font-weight:normal; margin-top:2px;">${parts[2]}/${parts[1]}</div>
                </th>`;
            });
            thNgu += `<th class="c" style="width:${tongWidth}; font-weight:bold; color:#4f46e5;">Tổng</th><th class="c" style="width:${kyTenWidth}; font-weight:bold;">Ký tên</th></tr>`;

            let tbodyNgu = '';
            const renderListNgu = listNgu.length > 0 ? listNgu : listGv;
            renderListNgu.forEach((g, idx) => {
                let tr = `<tr><td class="c">${idx + 1}</td><td class="name">${g.ho_ten}${g.is_ngoai ? ' <span style="font-size:8pt;font-style:italic;color:#92400e;">(Ngoài DS)</span>' : ''}</td>`;
                activeDaysNgu.forEach(wd => {
                    const hasNgu = (g.ngay_ngu || []).includes(wd.dateStr);
                    tr += `<td class="c">${hasNgu ? '✓' : ''}</td>`;
                });
                tr += `<td class="c" style="font-weight:bold; color:#4f46e5;">${g.so_ca_ngu || 0}</td><td class="c" style="height:26px;"></td></tr>`;
                tbodyNgu += tr;
            });
            if (renderListNgu.length === 0) {
                tbodyNgu = `<tr><td colspan="${activeDaysNgu.length + 4}" class="c" style="padding:14px; font-style:italic; color:#64748b;">Không có dữ liệu công trực ngủ</td></tr>`;
            } else {
                tbodyNgu += `<tr style="font-weight:bold; background:#f9fafb;">
                    <td class="c" colspan="2">TỔNG CỘNG</td>
                    ${activeDaysNgu.map(wd => {
                        const cnt = renderListNgu.filter(g => (g.ngay_ngu || []).includes(wd.dateStr)).length;
                        return `<td class="c">${cnt || ''}</td>`;
                    }).join('')}
                    <td class="c" style="font-weight:bold; color:#4f46e5; font-size:10.5pt;">${sumCaNgu}</td>
                    <td class="c"></td>
                </tr>`;
            }

            const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;
            const siTkCong = resolveSchoolInfo(systemStatus, { tu_ngay: startStr, den_ngay: endStr });
            const managerName = siTkCong.isNewPeriod
                ? siTkCong.nguoiKy
                : (currentData.quan_ly_name || quanLyName || siTkCong.nguoiKy);

            const renderPage = (title, theadHtml, tbodyHtml) => `
            <div class="page">
                <div class="hdr-inner-an">
                    <table style="width:100%; border:none;">
                    <tr>
                        <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
                        <div style="font-size:10pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO<br>THÀNH PHỐ HỒ CHÍ MINH</div>
                        ${siTkCong.tenTruongHeaderBlockHtml}
                        </td>
                        <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
                        <div style="font-size:10pt; font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                        <div style="font-size:10pt; font-weight:bold; text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
                        </td>
                    </tr>
                    </table>
                </div>
                <h1>${title}</h1>
                <div class="sub">${subtitle}</div>
                <table class="dt">
                    <thead>
                        ${theadHtml}
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
                <div class="ft-wrap-an">
                    <div class="ft-left-an">
                        <div style="height: 20px;"></div>
                        <div style="font-weight:bold; margin-top:2px;">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
                        <div style="font-style:italic; font-size:10pt;">(Ký, ghi rõ họ tên)</div>
                        <div class="sig-space-an" style="height: 55px;"></div>
                        <div style="font-weight:bold; font-style:italic; font-size:11pt;">${user?.fullname?.trim() || user?.username || ''}</div>
                    </div>
                    <div class="ft-right-an">
                        <div style="font-style:italic; height: 20px; line-height: 20px;">${todayStr}</div>
                        <div style="font-weight:bold; margin-top:2px;">${siTkCong.chucVuKyUpper}</div>
                        <div style="font-style:italic; font-size:10pt;">(Ký, ghi rõ họ tên)</div>
                        <div class="sig-space-an" style="height: 55px;"></div>
                        <div style="font-weight:bold; font-style:italic; font-size:11pt;">${managerName}</div>
                    </div>
                </div>
            </div>`;

            const gsSummaryTkPdf = computeGsBanTruFromDates(activeDaysAn.map(d => d.dateStr), donGiaGsBanTru);
            let thGs = `<tr><th class="c" style="width:${sttWidth};">STT</th><th class="name-hdr">Họ và tên (Lịch trực)</th>`;
            activeDaysAn.forEach(wd => {
                const parts = wd.dateStr.split('-');
                thGs += `<th class="c" style="min-width:${dayMinWidth}; padding:3px 1px; line-height:1.15;">
                    <div>T${wd.dowStr}</div>
                    <div style="font-size:${daySubFont}; font-weight:normal; margin-top:2px;">${parts[2]}/${parts[1]}</div>
                </th>`;
            });
            thGs += `<th class="c" style="width:${tongWidth}; font-weight:bold; color:#b45309;">Số ngày</th><th class="c" style="width:92px; font-weight:bold;">Thành tiền<br><span style="font-size:7pt;font-weight:normal;">(${gsSummaryTkPdf.donGia.toLocaleString('vi-VN')}đ/ngày)</span></th><th class="c" style="width:${kyTenWidth}; font-weight:bold;">Ký tên</th></tr>`;

            let tbodyGs = '';
            gsSummaryTkPdf.rows.forEach((g, idx) => {
                let tr = `<tr><td class="c">${idx + 1}</td><td class="name"><strong>${g.ho_ten}</strong> <span style="font-size:8pt;color:#475569;">(${g.lich_truc})</span></td>`;
                activeDaysAn.forEach(wd => {
                    const hasGs = (g.ngay_gs || []).includes(wd.dateStr);
                    tr += `<td class="c">${hasGs ? '✓' : ''}</td>`;
                });
                tr += `<td class="c" style="font-weight:bold; color:#b45309;">${g.so_ca}</td><td style="text-align:right;padding-right:5px;font-weight:bold;">${g.thanh_tien.toLocaleString('vi-VN')} đ</td><td class="c" style="height:28px;"></td></tr>`;
                tbodyGs += tr;
            });
            tbodyGs += `<tr style="font-weight:bold; background:#f9fafb;">
                <td class="c" colspan="2">TỔNG CỘNG</td>
                ${activeDaysAn.map(wd => {
                    const cnt = gsSummaryTkPdf.rows.filter(g => (g.ngay_gs || []).includes(wd.dateStr)).length;
                    return `<td class="c">${cnt || ''}</td>`;
                }).join('')}
                <td class="c" style="font-weight:bold; color:#b45309; font-size:10.5pt;">${gsSummaryTkPdf.totalDays}</td>
                <td style="text-align:right;padding-right:5px;font-weight:bold;color:#b91c1c;">${gsSummaryTkPdf.totalMoney.toLocaleString('vi-VN')} đ</td>
                <td class="c"></td>
            </tr>`;

            const pageAn = renderPage(`BẢNG TÍNH CÔNG BÁN TRÚ ĂN${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}`, thAn, tbodyAn);
            const pageNgu = renderPage(`BẢNG TÍNH CÔNG BÁN TRÚ NGỦ${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}`, thNgu, tbodyNgu);
            const pageGs = renderPage(`BẢNG TÍNH CÔNG TRỰC GIÁM SÁT BÁN TRÚ${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}`, thGs, tbodyGs);
            const htmlPages = `${pageAn}\n${pageNgu}\n${pageGs}`;

            const w = window.open('', '_blank');
            if (!w) return alert('Trình duyệt chặn popup!');
            w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Bảng tính công bán trú (${tuNgayDMY} đến ${denNgayDMY})</title><style>${css}</style></head><body>${htmlPages}<script>window.onload=function(){setTimeout(window.print,400);}</script></body></html>`);
            w.document.close();
        } catch (err) {
            alert('Lỗi: ' + err.message);
        } finally {
            setExportingTkCongPdf(false);
        }
    };

    // Xuất Excel Bảng Tiền trực GV theo khoảng ngày (đồng bộ chuẩn với Kỳ chốt tiền trực)
    const exportThongKeExcel = async () => {
        let currentData = thongKeData;
        if (!currentData || currentData.tu_ngay !== tkTuNgay || currentData.den_ngay !== tkDenNgay) {
            currentData = await fetchThongKe(tkTuNgay, tkDenNgay);
        }
        if (!currentData || !currentData.data || currentData.data.length === 0) {
            alert('Không có dữ liệu thống kê để xuất!');
            return;
        }
        const startStr = currentData.tu_ngay || tkTuNgay;
        const endStr = currentData.den_ngay || tkDenNgay;
        const tuDMY = formatDateDMY(startStr);
        const denDMY = formatDateDMY(endStr);
        const timeLabel = getTimeRangeLabel(startStr, endStr, false);
        const dgAn = currentData.don_gia_an || giaAn || 100000;
        const dgNgu = currentData.don_gia_ngu || giaNgu || 180000;
        const sumCaAn = currentData.summary?.totCaAn || 0;
        const sumCaNgu = currentData.summary?.totCaNgu || 0;
        const sumTien = currentData.summary?.totTienPhatSinh || 0;

        const rows = [
            [`BẢNG TỔNG HỢP TIỀN TRỰC BÁN TRÚ GIÁO VIÊN${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}`],
            [`Thời gian: Từ ngày ${tuDMY} đến ngày ${denDMY}  |  Đơn giá ăn: ${dgAn.toLocaleString('vi-VN')}đ  |  Ngủ: ${dgNgu.toLocaleString('vi-VN')}đ`], [],
            ['STT', 'Họ tên GV / Nhân sự trực', 'Số ca ăn', 'Đơn giá ăn', 'Số ca ngủ', 'Đơn giá ngủ', 'Tổng số ca', 'Trong đó trực thay', 'Tổng thành tiền (VNĐ)', 'Ký nhận', 'Ghi chú'],
            ...currentData.data.map((g, i) => {
                let ghiChu = '';
                if (g.is_ngoai) ghiChu += 'Nhân sự ngoài DS. ';
                if (g.so_ca_truc_thay > 0) ghiChu += `Gồm ${g.so_ca_truc_thay} ca trực thay. `;
                if (g.so_ca_bi_thay > 0) ghiChu += `Có ${g.so_ca_bi_thay} ca người khác trực thay. `;
                return [
                    i + 1,
                    g.ho_ten + (g.is_ngoai ? ' (Ngoài DS)' : ''),
                    g.so_ca_an || 0,
                    dgAn,
                    g.so_ca_ngu || 0,
                    dgNgu,
                    (g.so_ca_an || 0) + (g.so_ca_ngu || 0),
                    g.so_ca_truc_thay || 0,
                    g.tong_tien || 0,
                    '',
                    ghiChu.trim()
                ];
            }),
            [],
            ['', 'TỔNG CỘNG', sumCaAn, '', sumCaNgu, '', sumCaAn + sumCaNgu, '', sumTien, '', '']
        ];

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'BangTienGV');
        XLSX.writeFile(wb, `bang-luong-gv_${startStr}_den_${endStr}.xlsx`);
    };

    // Xuất PDF Bảng Tiền trực GV theo khoảng ngày (đồng bộ chuẩn với Kỳ chốt tiền trực)
    const exportThongKePDF = async () => {
        let currentData = thongKeData;
        if (!currentData || currentData.tu_ngay !== tkTuNgay || currentData.den_ngay !== tkDenNgay) {
            currentData = await fetchThongKe(tkTuNgay, tkDenNgay);
        }
        if (!currentData || !currentData.data || currentData.data.length === 0) {
            alert('Không có dữ liệu thống kê để xuất!');
            return;
        }
        setExportingTkPdf(true);
        try {
            const startStr = currentData.tu_ngay || tkTuNgay;
            const endStr = currentData.den_ngay || tkDenNgay;
            const tuNgayDMY = formatDateDMY(startStr);
            const denNgayDMY = formatDateDMY(endStr);
            const timeLabel = getTimeRangeLabel(startStr, endStr, false);
            const dateStr = `Từ ngày ${tuNgayDMY} đến ngày ${denNgayDMY}`;
            const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;
            const dgAn = currentData.don_gia_an || giaAn || 100000;
            const dgNgu = currentData.don_gia_ngu || giaNgu || 180000;
            const sumCaAn = currentData.summary?.totCaAn || 0;
            const sumCaNgu = currentData.summary?.totCaNgu || 0;
            const sumTien = currentData.summary?.totTienPhatSinh || 0;

            let tbody = '';
            currentData.data.forEach((g, i) => {
                let note = '';
                if (g.is_ngoai) note += ' (Ngoài DS)';
                tbody += `<tr>
          <td class="tc">${i + 1}</td>
          <td class="tl">${g.ho_ten}${note ? ` <span style="font-size:8pt;font-style:italic;">${note}</span>` : ''}</td>
          <td class="tc">${g.so_ca_an || 0}</td>
          <td class="tr">${dgAn.toLocaleString('vi-VN')}</td>
          <td class="tc">${g.so_ca_ngu || 0}</td>
          <td class="tr">${dgNgu.toLocaleString('vi-VN')}</td>
          <td class="tr" style="font-weight:bold;">${(g.tong_tien || 0).toLocaleString('vi-VN')} đ</td>
          <td class="tc"></td>
        </tr>`;
            });
            tbody += `<tr style="background:#ececec; font-weight:bold;">
        <td colspan="2" class="tc">TỔNG CỘNG</td>
        <td class="tc">${sumCaAn || ''}</td>
        <td class="tc"></td>
        <td class="tc">${sumCaNgu || ''}</td>
        <td class="tc"></td>
        <td class="tr" style="font-size:10pt; font-weight:bold;">${sumTien.toLocaleString('vi-VN')} đ</td>
        <td class="tc"></td>
      </tr>`;

            const siTkPdf = resolveSchoolInfo(systemStatus, { tu_ngay: startStr, den_ngay: endStr });
            const htmlPage = `
      <div class="hdr-inner-an">
        <table style="width:100%; border:none;">
          <tr>
            <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
              <div style="font-size:9.5pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO<br>THÀNH PHỐ HỒ CHÍ MINH</div>
              ${siTkPdf.tenTruongHeaderBlockHtml}
            </td>
            <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
              <div style="font-size:9.5pt; font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
              <div style="font-size:9.5pt; font-weight:bold; text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
            </td>
          </tr>
        </table>
      </div>
      <div style="text-align:center; margin: 10px 0 12px;">
        <h1 style="font-size:15pt; font-weight:bold;">BẢNG TÍNH TIỀN TRỰC BÁN TRÚ GIÁO VIÊN</h1>
        ${timeLabel ? `<div style="font-size:11pt; font-weight:bold; color:#1e293b; margin-top:2px;">${timeLabel.toUpperCase()}</div>` : ''}
        <div style="font-size:10pt; margin-top:3px; font-style:italic;">(${dateStr})</div>
      </div>

      <table class="dt-an">
        <thead>
          <tr>
            <th rowspan="2" style="width:36px;">STT</th>
            <th rowspan="2" style="text-align:left; padding-left:8px;">Họ và tên Giáo viên</th>
            <th colspan="2">Trực ca ăn</th>
            <th colspan="2">Trực ca ngủ</th>
            <th rowspan="2" style="width:125px;">Thành tiền (VNĐ)</th>
            <th rowspan="2" style="width:85px;">Ký nhận</th>
          </tr>
          <tr>
            <th style="width:48px;">Số ca</th>
            <th style="width:78px;">Đơn giá</th>
            <th style="width:48px;">Số ca</th>
            <th style="width:78px;">Đơn giá</th>
          </tr>
        </thead>
        <tbody>${tbody}</tbody>
      </table>
      <div class="ft-wrap-an">
        <div class="ft-left-an">
          <div style="height: 18px;"></div>
          <div style="font-weight:bold; margin-top:2px; font-size:10.5pt; text-transform:uppercase;">KẾ TOÁN</div>
          <div style="font-style:italic; font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
          <div class="sig-space-an" style="height: 48px;"></div>
          <div style="font-weight:bold; font-style:italic; font-size:11pt;">${currentData.ke_toan_name || keToanName || user?.fullname?.trim() || user?.username || ''}</div>
        </div>
        <div class="ft-right-an">
          <div style="font-style:italic; height: 18px; line-height: 18px; font-size:10pt;">${todayStr}</div>
          <div style="font-weight:bold; margin-top:2px; font-size:10.5pt; text-transform:uppercase;">${siTkPdf.chucVuKyUpper}</div>
          <div style="font-style:italic; font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
          <div class="sig-space-an" style="height: 48px;"></div>
          <div style="font-weight:bold; font-style:italic; font-size:11pt;">${siTkPdf.isNewPeriod ? siTkPdf.nguoiKy : (currentData.quan_ly_name || quanLyName || siTkPdf.nguoiKy)}</div>
        </div>
      </div>`;

            const css = `* { margin:0; padding:0; box-sizing:border-box; }
      body { font-family:'Times New Roman',Times,serif; font-size:10pt; color:#000; background:#fff; padding: 10px 15px; }
      .tc { text-align:center; } .tr { text-align:right; } .tl { text-align:left; padding-left:8px; }
      .dt-an { width:100%; border-collapse:collapse; margin-bottom: 8px; border: 1px solid #000; }
      .dt-an th, .dt-an td { border:1px solid #000; padding: 4px 5px; vertical-align:middle; font-size:9.5pt; line-height:1.2; }
      .dt-an th { text-align:center; background:#ececec; font-weight:bold; }
      .ft-wrap-an { width:100%; margin-top:10px; font-size:10pt; display:flex; justify-content:space-between; page-break-inside:avoid; break-inside:avoid; }
      .ft-left-an { flex:1; text-align:center; } .ft-right-an { flex:1; text-align:center; } .sig-space-an { height:48px; }
      @page { size:A4 portrait; margin: 1.2cm 1.2cm 1.2cm 1.8cm; }
      @media print {
        body { padding:0!important; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        * { color:#000!important; }
        .dt-an th { background:#ececec!important; }
        tr { page-break-inside:avoid; break-inside:avoid; }
        .ft-wrap-an { page-break-inside:avoid; break-inside:avoid; }
      }`;

            const w = window.open('', '_blank');
            if (!w) { alert('Trình duyệt chặn popup!'); return; }
            w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Bảng thanh toán tiền trực GV (${tuNgayDMY} đến ${denNgayDMY})</title><style>${css}</style></head><body>${htmlPage}<script>window.onload=function(){setTimeout(window.print,400);}</script></body></html>`);
            w.document.close();
        } catch (err) {
            console.error('Lỗi xuất PDF:', err);
            alert('Lỗi xuất PDF: ' + err.message);
        } finally {
            setExportingTkPdf(false);
        }
    };

    // ── Tính toán số liệu Giáo Viên ──
    const totCaAn = gvData.reduce((a, g) => a + (g.so_ca_an || 0), 0);
    const totCaNgu = gvData.reduce((a, g) => a + (g.so_ca_ngu || 0), 0);
    const totTien = gvData.reduce((a, g) => a + (g.tong_tien || 0), 0);

    // ── Tính toán số liệu Học Sinh ──
    const totalHS = hsData.length;
    // (Ví dụ) Nếu so_ngay_co_mat_an == 0 và so_ngay_vang_an == 0 => có thể chưa ăn
    // Giả sử vang = HS có ít nhất 1 buổi vắng, phep = ít nhất 1 buổi phép
    const comAn = hsData.filter(h => h.so_ngay_co_mat_an > 0 || h.so_ngay_co_mat_ngu > 0).length;
    const vang = hsData.filter(h => h.so_ngay_vang_an > 0 || h.so_ngay_vang_ngu > 0).length;
    const phep = hsData.filter(h => h.so_ngay_phep_an > 0 || h.so_ngay_phep_ngu > 0).length;


    // Khối stats (đơn giản hóa)
    const khoiStats = useMemo(() => {
        const map = {};
        hsData.forEach(h => {
            const k = String(h.lop).substring(0, 2);
            if (!map[k]) map[k] = { k, t: 0, va: 0, vn: 0, p: 0 };
            map[k].t++;
            map[k].va += h.so_ngay_vang_an;
            map[k].vn += h.so_ngay_vang_ngu;
            map[k].p += (h.so_ngay_phep_an + h.so_ngay_phep_ngu);
        });
        return Object.values(map).sort((a, b) => a.k.localeCompare(b.k));
    }, [hsData]);

    // Lớp list (cho filter)
    const lopList = useMemo(() => [...new Set(hsData.map(h => h.lop))].sort(), [hsData]);


    // ── Tính các tuần trong tháng (cho chọn tuần xuất) ──
    const computeWeekMondayStrs = (month, year) => {
        let firstMon = new Date(year, month - 1, 1);
        const day = firstMon.getDay() || 7;
        firstMon.setDate(firstMon.getDate() - day + 1);
        const lastDay = new Date(year, month, 0);
        const result = [];
        let cur = new Date(firstMon);
        while (cur <= lastDay) {
            result.push(cur.getFullYear() + '-' + p2(cur.getMonth() + 1) + '-' + p2(cur.getDate()));
            cur = new Date(cur); cur.setDate(cur.getDate() + 7);
        }
        return result;
    };
    const weekLabelsAn = useMemo(() => {
        return computeWeekMondayStrs(exportAnMonth, exportAnYear).map((monStr, i) => {
            const mon = new Date(monStr + 'T00:00:00');
            const fri = new Date(mon); fri.setDate(mon.getDate() + 4);
            return `Tuần ${i + 1}: ${p2(mon.getDate())}/${p2(mon.getMonth() + 1)} – ${p2(fri.getDate())}/${p2(fri.getMonth() + 1)}`;
        });

    }, [exportAnMonth, exportAnYear]);
    // Reset chọn tuần khi tháng/năm thay đổi
    useEffect(() => {
        setExportAnWeeksActive(weekLabelsAn.map((_, i) => i));
    }, [weekLabelsAn]);

    const weekLabelsNgu = useMemo(() => {
        return computeWeekMondayStrs(exportNguMonth, exportNguYear).map((monStr, i) => {
            const mon = new Date(monStr + 'T00:00:00');
            const fri = new Date(mon); fri.setDate(mon.getDate() + 4);
            return `Tuần ${i + 1}: ${p2(mon.getDate())}/${p2(mon.getMonth() + 1)} – ${p2(fri.getDate())}/${p2(fri.getMonth() + 1)}`;
        });

    }, [exportNguMonth, exportNguYear]);
    // Reset chọn tuần khi tháng/năm thay đổi
    useEffect(() => {
        setExportNguWeeksActive(weekLabelsNgu.map((_, i) => i));
    }, [weekLabelsNgu]);

    // ── Mở modal: fetch danh sách phòng ──
    const openExportAnModal = async () => {
        const d = new Date();
        setExportAnMonth(d.getMonth() + 1);
        setExportAnYear(d.getFullYear());
        setExportAnRooms([]);
        try {
            const res = await api.get('/api/phong/an');
            if (res.data?.ok) { setExportAnPhongList(res.data.phong); setExportAnRooms(res.data.phong.map(p => p.ma_phong)); }
        } catch { /* ignore */ }
        // Chọn tất cả tuần mặc định
        setExportAnWeeksActive(computeWeekMondayStrs(new Date().getMonth() + 1, new Date().getFullYear()).map((_, i) => i));
        setShowExportAnModal(true);
    };

    // ── Mở modal (Ngủ): fetch danh sách phòng ──
    const openExportNguModal = async () => {
        const d = new Date();
        setExportNguMonth(d.getMonth() + 1);
        setExportNguYear(d.getFullYear());
        setExportNguRooms([]);
        try {
            const res = await api.get('/api/phong/ngu');
            if (res.data?.ok) { setExportNguPhongList(res.data.phong); setExportNguRooms(res.data.phong.map(p => p.ma_phong)); }
        } catch { /* ignore */ }
        // Chọn tất cả tuần mặc định
        setExportNguWeeksActive(computeWeekMondayStrs(new Date().getMonth() + 1, new Date().getFullYear()).map((_, i) => i));
        setShowExportNguModal(true);
    };

    // ── Hàm xuất PDF báo cáo điểm danh ăn chính thức ──
    const exportBaoCaoAnPDF = async () => {
        if (exportAnRooms.length === 0) return alert('Vui lòng chọn ít nhất 1 phòng!');
        setExportingAn(true);
        try {
            const res = await api.get(`/api/baocao/export-an/?thang=${exportAnMonth}&nam=${exportAnYear}`);
            if (!res.data?.ok) return alert('Lỗi tải dữ liệu: ' + (res.data?.error || ''));
            const { ngay_ban_tru: allNgay, data: dataByPhong, nam_hoc, nguoi_phu_trach, chuc_vu_ky: chucVuKyAn, so_thang, so_nam } = res.data;

            // Lọc ngày theo tuần được chọn
            const allWeekMons = computeWeekMondayStrs(exportAnMonth, exportAnYear);
            const ngay_ban_tru = allNgay.filter(ngay => {
                const d = new Date(ngay + 'T00:00:00');
                const dow = d.getDay() || 7;
                const mon = new Date(d); mon.setDate(d.getDate() - dow + 1);
                const monStr = mon.getFullYear() + '-' + p2(mon.getMonth() + 1) + '-' + p2(mon.getDate());
                const wIdx = allWeekMons.indexOf(monStr);
                return wIdx >= 0 && exportAnWeeksActive.includes(wIdx);
            });
            if (ngay_ban_tru.length === 0) return alert('Không có ngày bán trú nào trong các tuần đã chọn!');
            const numDays = ngay_ban_tru.length;
            const siAnPdf = resolveSchoolInfo(systemStatus, ngay_ban_tru[ngay_ban_tru.length - 1] || { nam: so_nam, thang: so_thang });
            const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;
            const luuY = 'Lưu ý: HS di chuyển đến đúng vị trí/phòng ăn đã phân công; giữ gìn vệ sinh khu vực ăn và chấp hành điều động của thầy cô.';
            const fmtD = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
            const tuStrBaoCao = ngay_ban_tru.length ? fmtD(ngay_ban_tru[0]) : '';
            const denStrBaoCao = ngay_ban_tru.length ? fmtD(ngay_ban_tru[ngay_ban_tru.length - 1]) : '';
            const dateSpanStr = tuStrBaoCao && denStrBaoCao ? `Từ ngày ${tuStrBaoCao} đến ngày ${denStrBaoCao}` : `Tháng ${so_thang}/${so_nam}`;

            const weekGroups = [];
            let curWeek = null;
            ngay_ban_tru.forEach((ngay, di) => {
                const d = new Date(ngay + 'T00:00:00');
                const mon = new Date(d); const dow = mon.getDay() || 7; mon.setDate(mon.getDate() - dow + 1);
                const monStr = mon.toISOString().split('T')[0];
                if (!curWeek || curWeek.monStr !== monStr) { curWeek = { monStr, days: [] }; weekGroups.push(curWeek); }
                curWeek.days.push({ ngay, d, di });
            });

            const weekTH1 = weekGroups.map((wg, wi) => {
                const fd = wg.days[0].d; const ld = wg.days[wg.days.length - 1].d;
                return `<th colspan="${wg.days.length}" style="white-space:nowrap;border-left:1.5px solid #333;">Tuần ${wi + 1}: ${p2(fd.getDate())}/${p2(fd.getMonth() + 1)}–${p2(ld.getDate())}/${p2(ld.getMonth() + 1)}</th>`;
            }).join('');
            const weekTH2 = weekGroups.map(wg => wg.days.map(({ d }, di2) =>
                `<th class="col-day-an"${di2 === 0 ? ' style="border-left:1.5px solid #333;"' : ''}>\n${d.getDate()}/${p2(d.getMonth() + 1)}<br><small>${DOWS[d.getDay()]}</small></th>`
            ).join('')).join('');

            const htmlPages = exportAnRooms.map(ma_phong => {
                const roomStudents = sortStudentsForRoom(
                    [...(dataByPhong[ma_phong] || [])].filter(s => {
                        if (s.dang_hoc === false && (!s.ngay_rut || s.ngay_rut <= ngay_ban_tru[0])) return false;
                        if (s.ngay_rut && s.ngay_rut <= ngay_ban_tru[0]) return false;
                        return ngay_ban_tru.some(ng => (!s.ngay_vao || ng >= s.ngay_vao) && (!s.ngay_rut || ng < s.ngay_rut));
                    }),
                    ma_phong
                );
                if (!roomStudents || roomStudents.length === 0) return null;
                const total10 = roomStudents.filter(s => s.lop?.startsWith('10')).length;
                const total11 = roomStudents.filter(s => s.lop?.startsWith('11')).length;
                const total12 = roomStudents.filter(s => s.lop?.startsWith('12')).length;
                const dataRows = roomStudents.map((s, i) => {
                    const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                    const dayCells = weekGroups.map(wg => wg.days.map(({ ngay }, di2) => {
                        const isOutOfRange = (s.ngay_vao && ngay < s.ngay_vao) || (s.ngay_rut && ngay >= s.ngay_rut);
                        if (isOutOfRange) {
                            return `<td class="col-day-an cell-inactive"${di2 === 0 ? ' style="border-left:1.5px solid #555;"' : ''}><span class="mk-slash">/</span></td>`;
                        }
                        const val = s.diemdanh[ngay];
                        // Chỉ hiển thị ký hiệu khi có bản ghi rõ ràng; null = chưa điểm danh → bỏ trống
                        const sym = val === 0 ? '<span class="mk-c">✓</span>' : val === 1 ? '<span class="mk-v">✗</span>' : val === 2 ? '<span class="mk-p">P</span>' : '';
                        return `<td class="col-day-an"${di2 === 0 ? ' style="border-left:1.5px solid #555;"' : ''}>${sym}</td>`;
                    }).join('')).join('');

                    const activeDays = ngay_ban_tru.filter(ng => (!s.ngay_vao || ng >= s.ngay_vao) && (!s.ngay_rut || ng < s.ngay_rut));
                    const filteredVang = activeDays.filter(ng => s.diemdanh[ng] === 1).length;
                    const filteredPhep = activeDays.filter(ng => s.diemdanh[ng] === 2).length;
                    const filteredCoMat = activeDays.filter(ng => s.diemdanh[ng] === 0).length; // Chỉ đếm khi đã ghi nhận rõ là có mặt

                    const noteParts = [];
                    if (s.ngay_vao && s.ngay_vao >= `${so_nam}-${p2(so_thang)}-01` && s.ngay_vao <= `${so_nam}-${p2(so_thang)}-31`) {
                        const [, vm, vd] = s.ngay_vao.split('-');
                        noteParts.push(`Vào ${vd}/${vm}`);
                    }
                    if (s.ngay_rut && s.ngay_rut >= `${so_nam}-${p2(so_thang)}-01` && s.ngay_rut <= `${so_nam}-${p2(so_thang)}-31`) {
                        const [, rm, rd] = s.ngay_rut.split('-');
                        noteParts.push(`Rút ${rd}/${rm}`);
                    } else if (s.ngay_rut) {
                        const [, rm, rd] = s.ngay_rut.split('-');
                        noteParts.push(`Rút ${rd}/${rm}`);
                    }
                    const noteStr = noteParts.join(', ');

                    return `<tr>
            <td class="col-stt-an">${i + 1}</td><td class="col-msbt-an">${s.id}</td>
            <td class="col-ten-an">${s.ho_ten}</td><td class="col-gt-an">${gt}</td>
            <td class="col-lop-an">${s.lop}</td><td class="col-phong-an">${ma_phong}</td>
            ${dayCells}
            <td class="col-sum-an">${activeDays.length}</td>
            <td class="col-sum-an">${filteredVang}</td>
            <td class="col-sum-an">${filteredPhep}</td>
            <td class="col-sum-an">${filteredCoMat}</td>
            <td class="col-ghichu-an" style="font-size:7.5pt;text-align:center;">${noteStr}</td></tr>`;
                }).join('');
                return `<div class="room-block">
<table class="hdr-inner-an"><tr>
  <td class="hdr-school-an">${siAnPdf.tenTruongHtml2Lines}</td>
  <td class="hdr-title-an">
    <h1>ĐIỂM DANH ĂN TRƯA</h1>
    <h2>NĂM HỌC ${nam_hoc}</h2>
    <div class="nh-an">Thời gian: 11g00–11g45 &nbsp;|&nbsp; ${dateSpanStr} &nbsp;|&nbsp; Phòng ăn: ${ma_phong} &nbsp;|&nbsp; Tổng: ${numDays} buổi ăn</div>
  </td>
  <td class="hdr-dummy-an"></td>
</tr></table>
<div class="ly-row-an-div">${luuY}</div>
<table class="dt-an"><thead>
  <tr>
    <th rowspan="2" class="col-stt-an">ST<br>T</th>
    <th rowspan="2" class="col-msbt-an" style="color:#c00;">Mã<br>số<br>BT</th>
    <th rowspan="2" class="col-ten-an">HỌC SINH</th>
    <th rowspan="2" class="col-gt-an">GT</th>
    <th rowspan="2" class="col-lop-an">LỚP</th>
    <th rowspan="2" class="col-phong-an">P.<br>ĂN</th>
    ${weekTH1}
    <th rowspan="2" class="col-sum-an">TS<br>Buổi ăn</th>
    <th rowspan="2" class="col-sum-an">SB<br>Vắng ăn</th>
    <th rowspan="2" class="col-sum-an">SB Vắng<br>ăn có P</th>
    <th rowspan="2" class="col-sum-an">Buổi ăn<br>thực tế</th>
    <th rowspan="2" class="col-ghichu-an">Ghi<br>chú</th>
  </tr><tr>${weekTH2}</tr>
</thead><tbody>${dataRows}</tbody></table>
<div style="margin-top: 8px; margin-bottom: 10px; font-size: 8.5pt; line-height: 1.4; text-align: left;">
  <div>* Danh sách có TC: <strong>${roomStudents.length} HS</strong></div>
  <div>&nbsp;&nbsp;Lớp 10: <strong>${total10} hs</strong> | Lớp 11: <strong>${total11} hs</strong> | Lớp 12: <strong>${total12} hs</strong></div>
  <div style="margin-top: 2px; color: #333; font-style: italic;">* Ký hiệu: <strong>(✓)</strong> Có mặt &nbsp;|&nbsp; <strong>(✗)</strong> Vắng &nbsp;|&nbsp; <strong>(P)</strong> Có phép &nbsp;|&nbsp; <strong>(/)</strong> Chưa vào / Đã rút bán trú</div>
</div>
<div style="width: 100%; display: flex; justify-content: space-between; align-items: flex-start; margin-top: 12px; page-break-inside: avoid;">
  <div style="width: 42%; text-align: center;">
    <div style="height: 16px;"></div>
    <div style="font-weight: bold; font-size: 9.5pt; text-transform: uppercase;">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
    <div style="font-style: italic; font-size: 8pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 42px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 9.5pt;">${user?.fullname?.trim() || user?.username || ''}</div>
  </div>
  <div style="width: 45%; text-align: center;">
    <div style="font-style: italic; font-size: 8.5pt; height: 16px; line-height: 16px;">${todayStr}</div>
    <div style="font-weight: bold; font-size: 9.5pt; text-transform: uppercase;">${chucVuKyAn || siAnPdf.chucVuKyUpper}</div>
    <div style="font-style: italic; font-size: 8pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 42px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 9.5pt;">${nguoi_phu_trach || siAnPdf.nguoiKy}</div>
  </div>
</div>
</div>`;
            });
            const css = `* { margin:0; padding:0; box-sizing:border-box; }
body { font-family:'Times New Roman',Times,serif; font-size:8pt; color:#000; background:#fff; }
.mk-c { color:#16a34a; font-weight:bold; } .mk-v { color:#dc2626; font-weight:bold; } .mk-p { color:#d97706; font-weight:bold; }
.cell-inactive { background-color:#f1f5f9!important; background:#f1f5f9 linear-gradient(to top right, transparent calc(50% - 0.75px), #94a3b8 calc(50% - 0.75px), #94a3b8 calc(50% + 0.75px), transparent calc(50% + 0.75px))!important; -webkit-print-color-adjust:exact!important; print-color-adjust:exact!important; text-align:center; }
.mk-slash { font-size:8.5pt; font-weight:bold; color:#64748b; }
.room-block { page-break-before: always; } .room-block:first-of-type { page-break-before: auto; }
.ly-row-an-div { padding:2px 4px; font-size:8pt; line-height:1.4; margin-bottom:4px; }
.dt-an { width:100%; border-collapse:collapse; }
.hdr-inner-an { width:100%; border-collapse:collapse; margin-bottom:2px; }
.hdr-inner-an td { border:none; padding:3px 6px; vertical-align:middle; }
.hdr-school-an { width:20%; text-align:center; font-size:8.5pt; line-height:1.6; }
.hdr-title-an { text-align:center; }
.hdr-title-an h1 { font-size:13pt; font-weight:bold; text-transform:uppercase; margin:0; line-height:1.2; text-align:center; }
.hdr-title-an h2 { font-size:10pt; font-weight:bold; margin-top:2px; line-height:1.2; text-align:center; }
.hdr-title-an .nh-an { font-size:9pt; margin-top:2px; text-align:center; }
.hdr-dummy-an { width:20%; }
.dt-an th { border:0.8px solid #333; padding:2px; text-align:center; background:#ececec; font-weight:bold; font-size:8pt; line-height:1.2; color:#000; }
.dt-an td { border:0.8px solid #555; padding:2px; vertical-align:middle; color:#000; font-size:8pt; }
.col-stt-an{width:4mm;text-align:center} .col-msbt-an{width:8mm;text-align:center;font-weight:bold}
.col-ten-an{width:40mm} .col-gt-an{width:7mm;text-align:center}
.col-lop-an{width:10mm;text-align:center} .col-phong-an{width:9mm;text-align:center}
.col-day-an{width:6mm;text-align:center;height:20px}
.col-sum-an{width:13mm;text-align:center;font-weight:bold;background:#f0fff0}
.col-ghichu-an{width:12mm}
.ft-wrap-an{width:100%;margin-top:10px;font-size:9pt;display:flex;justify-content:space-between;page-break-inside:avoid}
.ft-left-an{flex:1} .ft-right-an{flex:1;text-align:center} .sig-space-an{height:38px}
@page{size:A4 landscape;margin:0.8cm 0.8cm 1.2cm 1cm}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}*{color:#000!important}.dt-an th{background:#ececec!important}.col-sum-an{background:#f0fff0!important}.cell-inactive{background:#f1f5f9 linear-gradient(to top right, transparent calc(50% - 0.75px), #94a3b8 calc(50% - 0.75px), #94a3b8 calc(50% + 0.75px), transparent calc(50% + 0.75px))!important}.mk-slash{color:#64748b!important}}`;
            const w = window.open('', '_blank');
            if (!w) return alert('Trình duyệt chặn popup!');
            const htmlPagesStr = Array.isArray(htmlPages) ? htmlPages.filter(Boolean).join('') : String(htmlPages || '');
            if (htmlPagesStr.trim() === '') return alert('Không có dữ liệu để xuất!');
            w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Báo cáo điểm danh ăn tháng ${so_thang}/${so_nam}</title><style>${css}</style></head><body>${htmlPagesStr}<script>window.onload=function(){setTimeout(window.print,400);}</script></body></html>`);
            w.document.close();
            setShowExportAnModal(false);
        } catch (err) { alert(err.response?.data?.error || ('Lỗi: ' + err.message)); }
        finally { setExportingAn(false); }
    };

    // ── Hàm xuất Excel báo cáo điểm danh ăn chính thức ──
    const exportBaoCaoAnExcel = async () => {
        if (exportAnRooms.length === 0) return alert('Vui lòng chọn ít nhất 1 phòng!');
        setExportingAn(true);
        try {
            const res = await api.get(`/api/baocao/export-an/?thang=${exportAnMonth}&nam=${exportAnYear}`);
            if (!res.data?.ok) return alert('Lỗi tải dữ liệu');
            const { ngay_ban_tru: allNgay, data: dataByPhong, so_thang, so_nam } = res.data;
            // Lọc ngày theo tuần được chọn
            const allWeekMons2 = computeWeekMondayStrs(exportAnMonth, exportAnYear);
            const ngay_ban_tru = allNgay.filter(ngay => {
                const d = new Date(ngay + 'T00:00:00');
                const dow = d.getDay() || 7;
                const mon = new Date(d); mon.setDate(d.getDate() - dow + 1);
                const monStr = mon.getFullYear() + '-' + p2(mon.getMonth() + 1) + '-' + p2(mon.getDate());
                const wIdx = allWeekMons2.indexOf(monStr);
                return wIdx >= 0 && exportAnWeeksActive.includes(wIdx);
            });
            if (ngay_ban_tru.length === 0) return alert('Không có ngày bán trú trong các tuần đã chọn!');
            const numDays = ngay_ban_tru.length;
            const wb = XLSX.utils.book_new();
            exportAnRooms.forEach(ma_phong => {
                const roomStudents = sortStudentsForRoom(
                    [...(dataByPhong[ma_phong] || [])].filter(s => {
                        if (s.dang_hoc === false && (!s.ngay_rut || s.ngay_rut <= ngay_ban_tru[0])) return false;
                        if (s.ngay_rut && s.ngay_rut <= ngay_ban_tru[0]) return false;
                        return ngay_ban_tru.some(ng => (!s.ngay_vao || ng >= s.ngay_vao) && (!s.ngay_rut || ng < s.ngay_rut));
                    }),
                    ma_phong
                );
                if (!roomStudents || roomStudents.length === 0) return;
                const h1 = ['STT', 'STT\nDS BT', 'HỌ VÀ TÊN', 'GT', 'LỚP', 'Phòng\nĂn'];
                const h2 = ['', '', '', '', '', ''];
                ngay_ban_tru.forEach(ngay => {
                    const d = new Date(ngay + 'T00:00:00');
                    h1.push(`${d.getDate()}/${d.getMonth() + 1}`);
                    h2.push(DOWS[d.getDay()]);
                });
                h1.push('TS\nBuổi ăn', 'SB\nVắng', 'Vắng\ncó P', 'Buổi ăn\nthực tế', 'Ghi chú');
                h2.push('', '', '', '', '');
                const fmtD2 = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
                const tuStrXls = ngay_ban_tru.length ? fmtD2(ngay_ban_tru[0]) : '';
                const denStrXls = ngay_ban_tru.length ? fmtD2(ngay_ban_tru[ngay_ban_tru.length - 1]) : '';
                const dateSpanXls = tuStrXls && denStrXls ? `TỪ NGÀY ${tuStrXls} ĐẾN NGÀY ${denStrXls}` : `THÁNG ${so_thang}/${so_nam}`;
                const aoa = [
                    [`ĐIỂM DANH ĂN TRƯA – ${dateSpanXls} – PHÒNG ${ma_phong}`, ...Array(5 + numDays + 5).fill('')],
                    Array(6 + numDays + 5).fill(''), h1, h2,
                ];
                roomStudents.forEach((s, i) => {
                    const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                    const activeDays = ngay_ban_tru.filter(ng => (!s.ngay_vao || ng >= s.ngay_vao) && (!s.ngay_rut || ng < s.ngay_rut));
                    const dayCells = ngay_ban_tru.map(ngay => {
                        const isOutOfRange = (s.ngay_vao && ngay < s.ngay_vao) || (s.ngay_rut && ngay >= s.ngay_rut);
                        if (isOutOfRange) return '/';
                        const v = s.diemdanh[ngay]; return v === 0 ? '✓' : v === 1 ? '✗' : v === 2 ? 'P' : '';
                    });
                    const filteredVang2 = activeDays.filter(ng => s.diemdanh[ng] === 1).length;
                    const filteredPhep2 = activeDays.filter(ng => s.diemdanh[ng] === 2).length;
                    const filteredCoMat2 = activeDays.filter(ng => s.diemdanh[ng] === 0).length;

                    const noteParts = [];
                    if (s.ngay_vao && s.ngay_vao >= `${so_nam}-${p2(so_thang)}-01` && s.ngay_vao <= `${so_nam}-${p2(so_thang)}-31`) {
                        const [, vm, vd] = s.ngay_vao.split('-');
                        noteParts.push(`Vào ${vd}/${vm}`);
                    }
                    if (s.ngay_rut && s.ngay_rut >= `${so_nam}-${p2(so_thang)}-01` && s.ngay_rut <= `${so_nam}-${p2(so_thang)}-31`) {
                        const [, rm, rd] = s.ngay_rut.split('-');
                        noteParts.push(`Rút ${rd}/${rm}`);
                    } else if (s.ngay_rut) {
                        const [, rm, rd] = s.ngay_rut.split('-');
                        noteParts.push(`Rút ${rd}/${rm}`);
                    }
                    const noteStr = noteParts.join(', ');

                    aoa.push([i + 1, s.id, s.ho_ten, gt, s.lop, ma_phong, ...dayCells, activeDays.length, filteredVang2, filteredPhep2, filteredCoMat2, noteStr]);
                });
                aoa.push([]);
                aoa.push(['* Ký hiệu: (✓) Có mặt, (✗) Vắng, (P) Có phép, (/) Chưa vào / Đã rút bán trú']);
                const ws = XLSX.utils.aoa_to_sheet(aoa);
                const cols = [{ wch: 5 }, { wch: 8 }, { wch: 28 }, { wch: 5 }, { wch: 8 }, { wch: 7 }];
                for (let i = 0; i < numDays; i++) cols.push({ wch: 5 });
                cols.push({ wch: 7 }, { wch: 7 }, { wch: 9 }, { wch: 12 }, { wch: 14 });
                ws['!cols'] = cols;
                XLSX.utils.book_append_sheet(wb, ws, `Phong_${ma_phong}`.substring(0, 31));
            });
            XLSX.writeFile(wb, `BaoCao_DiemDanhAn_Thang${so_thang}_${so_nam}.xlsx`);
            setShowExportAnModal(false);
        } catch (err) { alert(err.response?.data?.error || ('Lỗi: ' + err.message)); }
        finally { setExportingAn(false); }
    };

    // ── Hàm xuất PDF báo cáo điểm danh ngủ chính thức ──
    const exportBaoCaoNguPDF = async () => {
        if (exportNguRooms.length === 0) return alert('Vui lòng chọn ít nhất 1 phòng!');
        setExportingNgu(true);
        try {
            const res = await api.get(`/api/baocao/export-ngu/?thang=${exportNguMonth}&nam=${exportNguYear}`);
            if (!res.data?.ok) return alert('Lỗi tải dữ liệu: ' + (res.data?.error || ''));
            const { ngay_ban_tru: allNgay, data: dataByPhong, nam_hoc, nguoi_phu_trach, chuc_vu_ky: chucVuKyNgu, so_thang, so_nam } = res.data;

            // Lọc ngày theo tuần được chọn
            const allWeekMons = computeWeekMondayStrs(exportNguMonth, exportNguYear);
            const ngay_ban_tru = allNgay.filter(ngay => {
                const d = new Date(ngay + 'T00:00:00');
                const dow = d.getDay() || 7;
                const mon = new Date(d); mon.setDate(d.getDate() - dow + 1);
                const monStr = mon.getFullYear() + '-' + p2(mon.getMonth() + 1) + '-' + p2(mon.getDate());
                const wIdx = allWeekMons.indexOf(monStr);
                return wIdx >= 0 && exportNguWeeksActive.includes(wIdx);
            });
            if (ngay_ban_tru.length === 0) return alert('Không có ngày bán trú nào trong các tuần đã chọn!');
            const numDays = ngay_ban_tru.length;
            const siNguPdf = resolveSchoolInfo(systemStatus, ngay_ban_tru[ngay_ban_tru.length - 1] || { nam: so_nam, thang: so_thang });
            const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;
            const luuY = 'Lưu ý: HS di chuyển đến đúng vị trí/phòng ngủ đã phân công; giữ trật tự giờ ngủ và chấp hành điều động của thầy cô.';

            const weekGroups = [];
            let curWeek = null;
            ngay_ban_tru.forEach((ngay, di) => {
                const d = new Date(ngay + 'T00:00:00');
                const mon = new Date(d); const dow = mon.getDay() || 7; mon.setDate(mon.getDate() - dow + 1);
                const monStr = mon.toISOString().split('T')[0];
                if (!curWeek || curWeek.monStr !== monStr) { curWeek = { monStr, days: [] }; weekGroups.push(curWeek); }
                curWeek.days.push({ ngay, d, di });
            });

            const weekTH1 = weekGroups.map((wg, wi) => {
                const fd = wg.days[0].d; const ld = wg.days[wg.days.length - 1].d;
                return `<th colspan="${wg.days.length}" style="white-space:nowrap;border-left:1.5px solid #333;">Tuần ${wi + 1}: ${p2(fd.getDate())}/${p2(fd.getMonth() + 1)}–${p2(ld.getDate())}/${p2(ld.getMonth() + 1)}</th>`;
            }).join('');
            const weekTH2 = weekGroups.map(wg => wg.days.map(({ d }, di2) =>
                `<th class="col-day-an"${di2 === 0 ? ' style="border-left:1.5px solid #333;"' : ''}>\n${d.getDate()}/${p2(d.getMonth() + 1)}<br><small>${DOWS[d.getDay()]}</small></th>`
            ).join('')).join('');

            const htmlPages = exportNguRooms.map(ma_phong => {
                const roomStudents = [...(dataByPhong[ma_phong] || [])]
                    .filter(s => {
                        if (s.dang_hoc === false && (!s.ngay_rut || s.ngay_rut <= ngay_ban_tru[0])) return false;
                        if (s.ngay_rut && s.ngay_rut <= ngay_ban_tru[0]) return false;
                        return ngay_ban_tru.some(ng => (!s.ngay_vao || ng >= s.ngay_vao) && (!s.ngay_rut || ng < s.ngay_rut));
                    })
                    .sort((a, b) => a.id - b.id);
                if (!roomStudents || roomStudents.length === 0) return null;
                const total10 = roomStudents.filter(s => s.lop?.startsWith('10')).length;
                const total11 = roomStudents.filter(s => s.lop?.startsWith('11')).length;
                const total12 = roomStudents.filter(s => s.lop?.startsWith('12')).length;

                // Phòng "đã điểm danh" ngày đó khi TẤT CẢ HS trong phòng có record (null != null = false)
                const markedDaySet = new Set(
                    ngay_ban_tru.filter(ngay =>
                        roomStudents.length > 0 && roomStudents.every(s => s.diemdanh[ngay] != null)
                    )
                );

                const dataRows = roomStudents.map((s, i) => {
                    const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                    const dayCells = weekGroups.map(wg => wg.days.map(({ ngay }, di2) => {
                        const isOutOfRange = (s.ngay_vao && ngay < s.ngay_vao) || (s.ngay_rut && ngay >= s.ngay_rut);
                        if (isOutOfRange) {
                            return `<td class="col-day-an cell-inactive"${di2 === 0 ? ' style="border-left:1.5px solid #555;"' : ''}><span class="mk-slash">/</span></td>`;
                        }
                        let sym = '';
                        const val = s.diemdanh[ngay];
                        if (val === 2) {
                            sym = '<span class="mk-p">P</span>';
                        } else if (markedDaySet.has(ngay)) {
                            sym = val === 1 ? '<span class="mk-v">✗</span>' : val === 0 ? '<span class="mk-c">✓</span>' : '';
                        }
                        return `<td class="col-day-an"${di2 === 0 ? ' style="border-left:1.5px solid #555;"' : ''}>${sym}</td>`;
                    }).join('')).join('');

                    const activeDays = ngay_ban_tru.filter(ng => (!s.ngay_vao || ng >= s.ngay_vao) && (!s.ngay_rut || ng < s.ngay_rut));
                    const filteredVang = activeDays.filter(ng => s.diemdanh[ng] === 1).length;
                    const filteredPhep = activeDays.filter(ng => s.diemdanh[ng] === 2).length;
                    const filteredCoMat = activeDays.filter(ng => s.diemdanh[ng] === 0).length;

                    const noteParts = [];
                    if (s.ngay_vao && s.ngay_vao >= `${so_nam}-${p2(so_thang)}-01` && s.ngay_vao <= `${so_nam}-${p2(so_thang)}-31`) {
                        const [, vm, vd] = s.ngay_vao.split('-');
                        noteParts.push(`Vào ${vd}/${vm}`);
                    }
                    if (s.ngay_rut && s.ngay_rut >= `${so_nam}-${p2(so_thang)}-01` && s.ngay_rut <= `${so_nam}-${p2(so_thang)}-31`) {
                        const [, rm, rd] = s.ngay_rut.split('-');
                        noteParts.push(`Rút ${rd}/${rm}`);
                    } else if (s.ngay_rut) {
                        const [, rm, rd] = s.ngay_rut.split('-');
                        noteParts.push(`Rút ${rd}/${rm}`);
                    }
                    const noteStr = noteParts.join(', ');

                    return `<tr>
            <td class="col-stt-an">${i + 1}</td><td class="col-msbt-an">${s.id}</td>
            <td class="col-ten-an">${s.ho_ten}</td><td class="col-gt-an">${gt}</td>
            <td class="col-lop-an">${s.lop}</td><td class="col-phong-an">${ma_phong}</td>
            ${dayCells}
            <td class="col-sum-an">${activeDays.length}</td>
            <td class="col-sum-an">${filteredVang}</td>
            <td class="col-sum-an">${filteredPhep}</td>
            <td class="col-sum-an">${filteredCoMat}</td>
            <td class="col-ghichu-an" style="font-size:7.5pt;text-align:center;">${noteStr}</td></tr>`;
                }).join('');
                return `<div class="room-block">
<table class="hdr-inner-an"><tr>
  <td class="hdr-school-an" rowspan="2">${siNguPdf.tenTruongHtml2Lines}</td>
  <td class="hdr-title-an"><h1>ĐIỂM DANH NGỦ TRƯA</h1></td></tr><tr>
  <td class="hdr-title-an"><h2>NĂM HỌC ${nam_hoc}</h2>
    <div class="nh-an">Thời gian: 11g45–13g15 &nbsp;|&nbsp; Tháng ${so_thang}/${so_nam} &nbsp;|&nbsp; Phòng ngủ: ${ma_phong} &nbsp;|&nbsp; Tổng: ${numDays} buổi ngủ</div>
  </td></tr></table>
<div class="ly-row-an-div">${luuY}</div>
<table class="dt-an"><thead>
  <tr>
    <th rowspan="2" class="col-stt-an">ST<br>T</th>
    <th rowspan="2" class="col-msbt-an" style="color:#c00;">Mã<br>số<br>BT</th>
    <th rowspan="2" class="col-ten-an">HỌC SINH</th>
    <th rowspan="2" class="col-gt-an">GT</th>
    <th rowspan="2" class="col-lop-an">LỚP</th>
    <th rowspan="2" class="col-phong-an">P.<br>NGỦ</th>
    ${weekTH1}
    <th rowspan="2" class="col-sum-an">TS<br>Buổi<br>ngủ</th>
    <th rowspan="2" class="col-sum-an">SB<br>Vắng</th>
    <th rowspan="2" class="col-sum-an">Vắng<br>có P</th>
    <th rowspan="2" class="col-sum-an">Buổi ngủ<br>thực tế</th>
    <th rowspan="2" class="col-ghichu-an">GHI<br>CHÚ</th>
  </tr>
  <tr>${weekTH2}</tr>
</thead><tbody>${dataRows}</tbody></table>
<div style="margin-top: 8px; margin-bottom: 10px; font-size: 8.5pt; line-height: 1.4; text-align: left;">
  <div>* Danh sách có TC: <strong>${roomStudents.length} HS</strong></div>
  <div>&nbsp;&nbsp;Lớp 10: <strong>${total10} hs</strong> | Lớp 11: <strong>${total11} hs</strong> | Lớp 12: <strong>${total12} hs</strong></div>
  <div style="margin-top: 2px; color: #333; font-style: italic;">* Ký hiệu: <strong>(✓)</strong> Có mặt &nbsp;|&nbsp; <strong>(✗)</strong> Vắng &nbsp;|&nbsp; <strong>(P)</strong> Có phép &nbsp;|&nbsp; <strong>(/)</strong> Chưa vào / Đã rút bán trú</div>
</div>
<div style="width: 100%; display: flex; justify-content: space-between; align-items: flex-start; margin-top: 12px; page-break-inside: avoid;">
  <div style="width: 42%; text-align: center;">
    <div style="height: 16px;"></div>
    <div style="font-weight: bold; font-size: 9.5pt; text-transform: uppercase;">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
    <div style="font-style: italic; font-size: 8pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 42px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 9.5pt;">${user?.fullname?.trim() || user?.username || ''}</div>
  </div>
  <div style="width: 45%; text-align: center;">
    <div style="font-style: italic; font-size: 8.5pt; height: 16px; line-height: 16px;">${todayStr}</div>
    <div style="font-weight: bold; font-size: 9.5pt; text-transform: uppercase;">${chucVuKyNgu || siNguPdf.chucVuKyUpper}</div>
    <div style="font-style: italic; font-size: 8pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 42px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 9.5pt;">${nguoi_phu_trach || siNguPdf.nguoiKy}</div>
  </div>
</div>
</div>`;
            });
            const htmlPagesStr = Array.isArray(htmlPages) ? htmlPages.filter(Boolean).join('') : String(htmlPages || '');
            if (htmlPagesStr.trim() === '') return alert('Không có dữ liệu để xuất!');
            const css = `* { margin:0; padding:0; box-sizing:border-box; }
body { font-family:'Times New Roman',Times,serif; font-size:8pt; color:#000; background:#fff; }
.mk-c { color:#16a34a; font-weight:bold; } .mk-v { color:#dc2626; font-weight:bold; } .mk-p { color:#d97706; font-weight:bold; }
.cell-inactive { background-color:#f1f5f9!important; background:#f1f5f9 linear-gradient(to top right, transparent calc(50% - 0.75px), #94a3b8 calc(50% - 0.75px), #94a3b8 calc(50% + 0.75px), transparent calc(50% + 0.75px))!important; -webkit-print-color-adjust:exact!important; print-color-adjust:exact!important; text-align:center; }
.mk-slash { font-size:8.5pt; font-weight:bold; color:#64748b; }
.room-block { page-break-before: always; } .room-block:first-of-type { page-break-before: auto; }
.ly-row-an-div { padding:2px 4px; font-size:8pt; line-height:1.4; margin-bottom:4px; }
.dt-an { width:100%; border-collapse:collapse; }
.hdr-inner-an { width:100%; border-collapse:collapse; margin-bottom:2px; }
.hdr-inner-an td { border:none; padding:3px 6px; vertical-align:middle; }
.hdr-school-an { width:20%; text-align:center; font-size:8.5pt; line-height:1.6; }
.hdr-title-an { text-align:center; }
.hdr-title-an h1 { font-size:13pt; font-weight:bold; text-transform:uppercase; }
.hdr-title-an h2 { font-size:10pt; font-weight:bold; margin-top:1px; }
.hdr-title-an .nh-an { font-size:9pt; margin-top:2px; }
.dt-an th { border:0.8px solid #333; padding:2px; text-align:center; background:#ececec; font-weight:bold; font-size:8pt; line-height:1.2; color:#000; }
.dt-an td { border:0.8px solid #555; padding:2px; vertical-align:middle; color:#000; font-size:8pt; }
.col-stt-an{width:4mm;text-align:center} .col-msbt-an{width:8mm;text-align:center;font-weight:bold}
.col-ten-an{width:40mm} .col-gt-an{width:7mm;text-align:center}
.col-lop-an{width:10mm;text-align:center} .col-phong-an{width:9mm;text-align:center}
.col-day-an{width:6mm;text-align:center;height:20px}
.col-sum-an{width:13mm;text-align:center;font-weight:bold;background:#f8f4ff}
.col-ghichu-an{width:12mm}
.ft-wrap-an{width:100%;margin-top:10px;font-size:9pt;display:flex;justify-content:space-between;page-break-inside:avoid}
.ft-left-an{flex:1} .ft-right-an{flex:1;text-align:center} .sig-space-an{height:38px}
@page{size:A4 landscape;margin:0.8cm 0.8cm 1.2cm 1cm}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}*{color:#000!important}.dt-an th{background:#ececec!important}.col-sum-an{background:#f8f4ff!important}.cell-inactive{background:#f1f5f9 linear-gradient(to top right, transparent calc(50% - 0.75px), #94a3b8 calc(50% - 0.75px), #94a3b8 calc(50% + 0.75px), transparent calc(50% + 0.75px))!important}.mk-slash{color:#64748b!important}}`;
            const win = window.open('', '_blank');
            if (!win) return alert('Trình duyệt chặn popup!');
            win.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Báo cáo điểm danh Ngủ tháng ${so_thang}/${so_nam}</title><style>${css}</style></head><body>${htmlPagesStr}<script>window.onload=function(){setTimeout(window.print,400);}</script></body></html>`);
            win.document.close();
            setShowExportNguModal(false);
        } catch (err) { alert(err.response?.data?.error || ('Lỗi: ' + err.message)); }
        finally { setExportingNgu(false); }
    };

    // ── Hàm xuất Excel báo cáo điểm danh ngủ chính thức ──
    const exportBaoCaoNguExcel = async () => {
        if (exportNguRooms.length === 0) return alert('Vui lòng chọn ít nhất 1 phòng!');
        setExportingNgu(true);
        try {
            const res = await api.get(`/api/baocao/export-ngu/?thang=${exportNguMonth}&nam=${exportNguYear}`);
            if (!res.data?.ok) return alert('Lỗi tải dữ liệu');
            const { ngay_ban_tru: allNgay, data: dataByPhong, so_thang, so_nam } = res.data;
            // Lọc ngày theo tuần được chọn
            const allWeekMons2 = computeWeekMondayStrs(exportNguMonth, exportNguYear);
            const ngay_ban_tru = allNgay.filter(ngay => {
                const d = new Date(ngay + 'T00:00:00');
                const dow = d.getDay() || 7;
                const mon = new Date(d); mon.setDate(d.getDate() - dow + 1);
                const monStr = mon.getFullYear() + '-' + p2(mon.getMonth() + 1) + '-' + p2(mon.getDate());
                const wIdx = allWeekMons2.indexOf(monStr);
                return wIdx >= 0 && exportNguWeeksActive.includes(wIdx);
            });
            if (ngay_ban_tru.length === 0) return alert('Không có ngày bán trú trong các tuần đã chọn!');
            const numDays = ngay_ban_tru.length;
            const wb = XLSX.utils.book_new();
            exportNguRooms.forEach(ma_phong => {
                const roomStudents = [...(dataByPhong[ma_phong] || [])]
                    .filter(s => {
                        if (s.dang_hoc === false && (!s.ngay_rut || s.ngay_rut <= ngay_ban_tru[0])) return false;
                        if (s.ngay_rut && s.ngay_rut <= ngay_ban_tru[0]) return false;
                        return ngay_ban_tru.some(ng => (!s.ngay_vao || ng >= s.ngay_vao) && (!s.ngay_rut || ng < s.ngay_rut));
                    })
                    .sort((a, b) => a.id - b.id);
                if (!roomStudents || roomStudents.length === 0) return;
                const h1 = ['STT', 'STT\nDS BT', 'HỌ VÀ TÊN', 'GT', 'LỚP', 'Phòng\nNgủ'];
                const h2 = ['', '', '', '', '', ''];
                ngay_ban_tru.forEach(ngay => {
                    const d = new Date(ngay + 'T00:00:00');
                    h1.push(`${d.getDate()}/${d.getMonth() + 1}`);
                    h2.push(DOWS[d.getDay()]);
                });
                h1.push('TS\nBuổi ngủ', 'SB\nVắng', 'Vắng\ncó P', 'Buổi ngủ\nthực tế', 'Ghi chú');
                h2.push('', '', '', '', '');
                const aoa = [
                    [`ĐIỂM DANH NGỦ TRƯA – THÁNG ${so_thang}/${so_nam} – PHÒNG ${ma_phong}`, ...Array(5 + numDays + 5).fill('')],
                    Array(6 + numDays + 5).fill(''), h1, h2,
                ];
                roomStudents.forEach((s, i) => {
                    const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                    const activeDays = ngay_ban_tru.filter(ng => (!s.ngay_vao || ng >= s.ngay_vao) && (!s.ngay_rut || ng < s.ngay_rut));
                    const dayCells = ngay_ban_tru.map(ngay => {
                        const isOutOfRange = (s.ngay_vao && ngay < s.ngay_vao) || (s.ngay_rut && ngay >= s.ngay_rut);
                        if (isOutOfRange) return '/';
                        const v = s.diemdanh[ngay]; return v === 0 ? '✓' : v === 1 ? '✗' : v === 2 ? 'P' : '';
                    });
                    const filteredVang2 = activeDays.filter(ng => s.diemdanh[ng] === 1).length;
                    const filteredPhep2 = activeDays.filter(ng => s.diemdanh[ng] === 2).length;
                    const filteredCoMat2 = activeDays.filter(ng => s.diemdanh[ng] === 0).length;

                    const noteParts = [];
                    if (s.ngay_vao && s.ngay_vao >= `${so_nam}-${p2(so_thang)}-01` && s.ngay_vao <= `${so_nam}-${p2(so_thang)}-31`) {
                        const [, vm, vd] = s.ngay_vao.split('-');
                        noteParts.push(`Vào ${vd}/${vm}`);
                    }
                    if (s.ngay_rut && s.ngay_rut >= `${so_nam}-${p2(so_thang)}-01` && s.ngay_rut <= `${so_nam}-${p2(so_thang)}-31`) {
                        const [, rm, rd] = s.ngay_rut.split('-');
                        noteParts.push(`Rút ${rd}/${rm}`);
                    } else if (s.ngay_rut) {
                        const [, rm, rd] = s.ngay_rut.split('-');
                        noteParts.push(`Rút ${rd}/${rm}`);
                    }
                    const noteStr = noteParts.join(', ');

                    aoa.push([i + 1, s.id, s.ho_ten, gt, s.lop, ma_phong, ...dayCells, activeDays.length, filteredVang2, filteredPhep2, filteredCoMat2, noteStr]);
                });
                aoa.push([]);
                aoa.push(['* Ký hiệu: (✓) Có mặt, (✗) Vắng, (P) Có phép, (/) Chưa vào / Đã rút bán trú']);
                const ws = XLSX.utils.aoa_to_sheet(aoa);
                const cols = [{ wch: 5 }, { wch: 8 }, { wch: 28 }, { wch: 5 }, { wch: 8 }, { wch: 7 }];
                for (let i = 0; i < numDays; i++) cols.push({ wch: 5 });
                cols.push({ wch: 7 }, { wch: 7 }, { wch: 9 }, { wch: 12 }, { wch: 14 });
                ws['!cols'] = cols;
                XLSX.utils.book_append_sheet(wb, ws, `Phong_${ma_phong}`.substring(0, 31));
            });
            XLSX.writeFile(wb, `BaoCao_DiemDanhNgu_Thang${so_thang}_${so_nam}.xlsx`);
            setShowExportNguModal(false);
        } catch (err) { alert(err.response?.data?.error || ('Lỗi: ' + err.message)); }
        finally { setExportingNgu(false); }
    };

    // ── Hàm xuất PDF ngày đặc biệt (cho cả Ăn và Ngủ) ──
    const exportSpecialDayPDF = async () => {
        setExportingSpecial(true);
        try {
            const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };

            const [hsCfgRes, ngayCfgRes, ddRes, hsRes, phongRes] = await Promise.all([
                api.get('/api/cauhinh/'),
                api.get(`/api/diemdanh/?ngay=${specialDate}&loai=${specialLoai}`),
                api.get(`/api/diemdanh/range/?tu=${specialDate}&den=${specialDate}`),
                api.get(`/api/hocsinh/${specialLoai}?ngay=${specialDate}`),
                api.get(`/api/phong/${specialLoai}`)
            ]);

            const cauHinhHT = hsCfgRes.data?.he_thong || {};
            const nguoiPhuTrach = cauHinhHT.nguoi_phu_trach || 'Người phụ trách';
            const namHoc = cauHinhHT.nam_hoc || '2026-2027';
            const allHs = hsRes.data?.hocsinh || [];
            const phongList = phongRes.data?.phong || [];
            const cfg = ngayCfgRes.data?.cauhinh_ngay || null;
            if (!cfg) {
                alert(`Ngày ${fmtDate(specialDate)} chưa được thiết lập Cấu hình ngày đặc biệt!\nVui lòng vào "Lịch trực Admin" > "Cấu hình ngày đặc biệt" để tạo cấu hình trước khi in.`);
                setExportingSpecial(false);
                return;
            }
            const ddMap = ddRes.data?.map || {};

            const phongTam = specialLoai === 'an' ? cfg?.phong_tam_an : cfg?.phong_tam_ngu;
            const loaiLabel = specialLoai === 'an' ? 'ĂN TRƯA' : 'NGỦ TRƯA';
            const loaiField = specialLoai === 'an' ? 'an' : 'ngu';
            const groupPhongMap = specialLoai === 'an' ? cfg?.lop_phong_an : cfg?.lop_phong_ngu;
            const extraHsList = cfg?.hs_them_vao || [];
            const phongCol = specialLoai === 'an' ? 'phong_an' : 'phong_ngu';

            const isAllowed = (hs) => {
                if (!cfg) return true;
                const lopList = cfg.lop_ap_dung;
                const loaiTru = cfg.hs_loai_tru;
                if (extraHsList.some(x => x.id === hs.id)) return true;
                if (lopList && lopList.length > 0 && !lopList.includes(hs.lop)) return false;
                if (loaiTru && loaiTru.length > 0 && loaiTru.includes(hs.id)) return false;
                return true;
            };

            const getStudentsForRoom = (ma_phong) => {
                const phongObj = phongList.find(p => p.ma_phong === ma_phong);
                const phongGt = phongObj ? phongObj.gioi_tinh : null;

                const isGenderCompatible = (hs) => {
                    if (specialLoai === 'an') return true;
                    if (phongGt === null || phongGt === undefined) return true;
                    if (hs.gioi_tinh === null || hs.gioi_tinh === undefined) return true;
                    return hs.gioi_tinh === phongGt;
                };

                const overridedElsewhere = new Set(
                    extraHsList.filter(x => x[phongCol] && x[phongCol] !== ma_phong).map(x => x.id)
                );

                const base = allHs.filter(hs => {
                    if (!isAllowed(hs)) return false;
                    if (!isGenderCompatible(hs)) return false;
                    if (overridedElsewhere.has(hs.id)) return false;
                    const groupPhong = groupPhongMap?.[hs.lop];
                    if (groupPhong) return groupPhong === ma_phong;
                    if (phongTam) return phongTam === ma_phong;
                    return hs[phongCol] === ma_phong;
                });

                const extraFiltered = extraHsList.filter(x => {
                    const baseHs = allHs.find(h => h.id === x.id);
                    if (!baseHs) return false;
                    if (!isGenderCompatible(baseHs)) return false;
                    const effectivePhong = x[phongCol] || groupPhongMap?.[baseHs.lop] || phongTam || baseHs[phongCol];
                    return effectivePhong === ma_phong;
                }).filter(x => !base.find(s => s.id === x.id))
                    .map(x => {
                        const baseHs = allHs.find(h => h.id === x.id);
                        return { ...(baseHs || {}), ...x, [phongCol]: ma_phong };
                    });

                return [...base, ...extraFiltered];
            };

            const overrideCodes = extraHsList.filter(x => x[phongCol]).map(x => x[phongCol]);
            const groupCodes = groupPhongMap ? Object.values(groupPhongMap) : [];
            const allCodes = [...new Set([phongTam, ...overrideCodes, ...groupCodes])].filter(Boolean);

            let visiblePhongList = [];
            if (cfg && allCodes.length > 0) {
                visiblePhongList = allCodes.map(code => phongList.find(p => p.ma_phong === code)).filter(Boolean);
            } else {
                visiblePhongList = phongList.filter(p => getStudentsForRoom(p.ma_phong).length > 0);
                if (visiblePhongList.length === 0) visiblePhongList = phongList;
            }

            const byPhong = {};
            visiblePhongList.forEach(p => {
                const stu = getStudentsForRoom(p.ma_phong);
                if (stu && stu.length > 0) {
                    byPhong[p.ma_phong] = stu;
                }
            });

            if (Object.keys(byPhong).length === 0) { alert('Không có học sinh nào trong ngày này!'); return; }

            const splitByTeachers = (students, numTeachers) => {
                if (numTeachers <= 1) return [students];
                const byClass = {};
                students.forEach(s => { const k = s.lop || ''; if (!byClass[k]) byClass[k] = []; byClass[k].push(s); });
                const classes = Object.keys(byClass).sort();
                const groups = Array.from({ length: numTeachers }, () => []);
                const sizes = Array(numTeachers).fill(0);
                classes.forEach(cls => {
                    const minIdx = sizes.indexOf(Math.min(...sizes));
                    byClass[cls].forEach(s => groups[minIdx].push(s));
                    sizes[minIdx] += byClass[cls].length;
                });
                const MAX_DIFF = 10;
                let changed = true;
                while (changed) {
                    changed = false;
                    for (let i = 0; i < groups.length; i++) {
                        for (let j = 0; j < groups.length; j++) {
                            if (i === j) continue;
                            const diff = groups[i].length - groups[j].length;
                            if (diff > MAX_DIFF) {
                                const clsInI = [...new Set(groups[i].map(s => s.lop || ''))].sort((a, b) =>
                                    groups[i].filter(s => (s.lop || '') === a).length - groups[i].filter(s => (s.lop || '') === b).length
                                );
                                let moved = false;
                                for (const cls of clsInI) {
                                    const clsStu = groups[i].filter(s => (s.lop || '') === cls);
                                    const newDiff = (groups[i].length - clsStu.length) - (groups[j].length + clsStu.length);
                                    if (Math.abs(newDiff) < Math.abs(diff)) {
                                        clsStu.forEach(s => groups[j].push(s));
                                        groups[i] = groups[i].filter(s => (s.lop || '') !== cls);
                                        sizes[i] -= clsStu.length; sizes[j] += clsStu.length;
                                        changed = true; moved = true; break;
                                    }
                                }
                                if (moved) break;
                            }
                        }
                        if (changed) break;
                    }
                }
                return groups.filter(g => g.length > 0);
            };

            const getSymHTML = (hsId) => {
                const val = ddMap[hsId]?.[specialDate]?.[loaiField];
                if (val === 0) return '<span class="mk-c">✓</span>';
                if (val === 1) return '<span class="mk-v">✗</span>';
                if (val === 2) return '<span class="mk-p">P</span>';
                return '';
            };

            const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;
            const siSpecial = resolveSchoolInfo(systemStatus, specialDate);

            const phongCodes = Object.keys(byPhong).sort();
            const htmlPages = phongCodes.flatMap(ma_phong => {
                const isAn = specialLoai === 'an';
                const roomStudents = isAn ? sortStudentsForRoom(byPhong[ma_phong], ma_phong) : byPhong[ma_phong].sort((a, b) => a.id - b.id);
                const phongInfo = phongList.find(p => p.ma_phong === ma_phong);
                const numTeachers = phongInfo?.sl_diem_danh || 1;
                const roomTotal = roomStudents.length;
                const roomComat = roomStudents.filter(s => ddMap[s.id]?.[specialDate]?.[loaiField] === 0).length;
                const roomVang = roomStudents.filter(s => ddMap[s.id]?.[specialDate]?.[loaiField] === 1).length;
                const roomPhep = roomStudents.filter(s => ddMap[s.id]?.[specialDate]?.[loaiField] === 2).length;
                const total10 = roomStudents.filter(s => s.lop?.startsWith('10')).length;
                const total11 = roomStudents.filter(s => s.lop?.startsWith('11')).length;
                const total12 = roomStudents.filter(s => s.lop?.startsWith('12')).length;
                const roomClasses = [...new Set(roomStudents.map(s => s.lop).filter(Boolean))].sort();
                const roomLopList = roomClasses.length > 0 ? roomClasses.join(', ') : 'Không rõ';

                const chunks = isAn ? splitStudentsByTeachers(roomStudents, numTeachers, ma_phong) : splitByTeachers(roomStudents, numTeachers);
                const totalPages = chunks.length;
                let off = 0;
                const offsets = chunks.map(chunk => { const o = off; off += chunk.length; return o; });

                return chunks.map((chunk, pageIdx) => {
                    if (isAn) {
                        chunk = sortStudentsForRoom(chunk, ma_phong);
                    } else {
                        chunk.sort((a, b) => a.id - b.id);
                    }
                    const pageLabel = totalPages > 1 ? ` (Tờ ${pageIdx + 1}/${totalPages})` : '';
                    const globalOffset = offsets[pageIdx];

                    const dataRows = chunk.map((s, i) => {
                        const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                        return `<tr>
  <td class="col-stt">${globalOffset + i + 1}</td>
  <td class="col-msbt">${s.id}</td>
  <td style="text-align:left;padding-left:6px;">${s.ho_ten}</td>
  <td class="col-gt">${gt}</td>
  <td class="col-lop">${s.lop}</td>
  <td class="col-phong">${ma_phong}</td>
  <td class="col-dd">${getSymHTML(s.id)}</td>
  <td class="col-ghichu"></td>
</tr>`;
                    }).join('');

                    return `<div class="room-block">
<table class="hdr-inner"><tr>
  <td class="hdr-school" rowspan="2">${siSpecial.tenTruongHtml2Lines}</td>
  <td class="hdr-title"><h1>ĐIỂM DANH ${loaiLabel}</h1></td>
</tr><tr><td class="hdr-title">
  <h2>NĂM HỌC ${namHoc} &nbsp;|&nbsp; ĐẶC BIỆT${pageLabel}</h2>
  <div style="font-size:10pt;margin-top:2px;">Ngày: <strong>${fmtDate(specialDate)}</strong> &nbsp;|&nbsp; Lớp: <strong>${roomLopList}</strong> &nbsp;|&nbsp; P.${specialLoai === 'an' ? 'Ăn' : 'Ngủ'}: <strong>${ma_phong}</strong></div>
</td></tr></table>
<div class="stat-box">Phòng ${ma_phong}: <strong>${roomTotal} HS</strong> &nbsp;|&nbsp; Có mặt: <strong style="color:#16a34a">${roomComat}</strong> &nbsp;|&nbsp; Vắng: <strong style="color:#dc2626">${roomVang}</strong> &nbsp;|&nbsp; Phép: <strong style="color:#d97706">${roomPhep}</strong></div>
<table class="dt" style="margin-top:6px;"><thead><tr>
  <th class="col-stt">STT</th><th class="col-msbt" style="color:#c00;">Mã<br>số BT</th>
  <th style="width:35%;">HỌC SINH</th><th class="col-gt">GT</th><th class="col-lop">Lớp</th>
  <th class="col-phong">P.${specialLoai === 'an' ? 'ĂN' : 'NGỦ'}</th>
  <th class="col-dd">Đ.DANH</th><th class="col-ghichu">Ghi chú</th>
</tr></thead><tbody>${dataRows}</tbody></table>
<div style="margin-top: 8px; margin-bottom: 10px; font-size: 9.5pt; line-height: 1.45; text-align: left;">
  <div>* Phòng ${ma_phong}: <strong>${roomTotal} HS</strong>${totalPages > 1 ? ` &nbsp;|&nbsp; Tờ này: <strong>${chunk.length} HS</strong>` : ''}</div>
  <div>&nbsp;&nbsp;Lớp 10: <strong>${total10} hs</strong> | Lớp 11: <strong>${total11} hs</strong> | Lớp 12: <strong>${total12} hs</strong></div>
</div>
<div style="width: 100%; display: flex; justify-content: space-between; align-items: flex-start; margin-top: 14px; page-break-inside: avoid;">
  <div style="width: 42%; text-align: center;">
    <div style="height: 19px;"></div>
    <div style="font-weight: bold; font-size: 10.5pt; text-transform: uppercase;">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
    <div style="font-style: italic; font-size: 9pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 50px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 10.5pt;">${user?.fullname?.trim() || user?.username || ''}</div>
  </div>
  <div style="width: 45%; text-align: center;">
    <div style="font-style: italic; font-size: 9.5pt; height: 19px; line-height: 19px;">${todayStr}</div>
    <div style="font-weight: bold; font-size: 10.5pt; text-transform: uppercase;">${siSpecial.chucVuKyUpper}</div>
    <div style="font-style: italic; font-size: 9pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 50px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 10.5pt;">${siSpecial.isNewPeriod ? siSpecial.nguoiKy : (nguoiPhuTrach || siSpecial.nguoiKy)}</div>
  </div>
</div>
</div>`;
                });
            }).join('');

            const css = `
* { margin:0; padding:0; box-sizing:border-box; }
body { font-family:'Times New Roman',Times,serif; font-size:11pt; color:#000; }
.mk-c { color:#16a34a; font-weight:bold; } .mk-v { color:#dc2626; font-weight:bold; } .mk-p { color:#d97706; font-weight:bold; }
.room-block { page-break-before: always; } .room-block:first-of-type { page-break-before: auto; }
.hdr-inner { width:100%; border-collapse:collapse; margin-bottom:4px; }
.hdr-inner td { border:none; padding:2px 4px; vertical-align:middle; }
.hdr-school { width:28%; text-align:center; font-size:10pt; line-height:1.4; }
.hdr-title { text-align:center; }
.hdr-title h1 { font-size:14pt; font-weight:bold; text-transform:uppercase; }
.hdr-title h2 { font-size:11pt; font-weight:bold; margin-top:2px; }
.stat-box { margin-top:4px; padding:4px 10px; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:4px; font-size:9.5pt; display:inline-flex; gap:16px; }
.dt { width:100%; border-collapse:collapse; }
.dt th { border:0.8px solid #333; padding:4px 2px; text-align:center; background:#ececec; font-weight:bold; font-size:9pt; }
.dt td { border:0.8px solid #555; padding:4px 2px; vertical-align:middle; font-size:11pt; }
.col-stt{width:6mm;text-align:center} .col-msbt{width:10mm;text-align:center;font-weight:bold}
.col-gt{width:7mm;text-align:center} .col-lop{width:12mm;text-align:center}
.col-phong{width:11mm;text-align:center} .col-dd{width:10mm;text-align:center} .col-ghichu{width:14mm}
.ft-wrap{width:100%;margin-top:10px;font-size:9pt;display:flex;justify-content:space-between;page-break-inside:avoid;}
.ft-left{flex:1;line-height:1.7} .ft-right{flex:1;text-align:center}
.sig-title{font-weight:bold;margin-top:4px} .sig-space{height:44px} .sig-name{font-weight:bold;font-style:italic}
@page{size:A4 portrait;margin:1cm 0.8cm 1.2cm 0.8cm}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}*{color:#000!important}.dt th{background:#ececec!important}}`;

            const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title></title><style>${css}</style></head><body>
${htmlPages}
<script>window.onload=function(){setTimeout(window.print,400);}</script>
</body></html>`;
            const w = window.open('', '_blank');
            if (!w) { alert('Trình duyệt chặn popup!'); return; }
            w.document.write(html); w.document.close();
            setShowSpecialModal(false);
        } catch (err) { alert(err.response?.data?.error || ('Lỗi: ' + err.message)); }
        finally { setExportingSpecial(false); }
    };

    // ── Hàm xuất Excel & PDF Bảng Thống kê Bán trú theo Lớp (Template 13 cột) ──
    const sortStudentsByABC = (list) => {
        return [...list].sort((a, b) => {
            const nameA = getSortNames(a.ho_ten);
            const nameB = getSortNames(b.ho_ten);
            let cmp = (nameA.first || '').localeCompare(nameB.first || '', 'vi');
            if (cmp !== 0) return cmp;
            cmp = (nameA.last || '').localeCompare(nameB.last || '', 'vi');
            if (cmp !== 0) return cmp;
            return (nameA.middle || '').localeCompare(nameB.middle || '', 'vi');
        });
    };

    const calcHsThanhTien = (h, donGia) => {
        // Công thức thanh toán bán trú: (Tổng số buổi - Phép) × Tiền ăn
        const soBuoi = Math.max(0, (h.tong_buoi_an || 0) - (h.phep_an || 0));
        return soBuoi * (donGia || 0);
    };

    const openTongHopLopModal = async () => {
        setShowTongHopLopModal(true);
        setThLopData(null);
        setThLopSelected('');
        if (thLopCheDo === 'dot') {
            const dotObj = dotThanhToanConfig.find(d => String(d.dot) === String(thLopDotSelected)) || dotThanhToanConfig[0] || DEFAULT_DOT_THANH_TOAN_CONFIG[0];
            setThLopTuNgay(dotObj.start);
            setThLopDenNgay(dotObj.end);
            await fetchThLop(undefined, undefined, dotObj.start, dotObj.end, dotObj.dot);
        } else {
            const [y, m] = thLopMonth.split('-');
            const lastDay = new Date(parseInt(y), parseInt(m), 0).getDate();
            const start = `${y}-${m}-01`;
            const end = `${y}-${m}-${p2(lastDay)}`;
            setThLopTuNgay(start);
            setThLopDenNgay(end);
            await fetchThLop(thLopMonth, undefined, start, end, null);
        }
    };

    const fetchThLop = async (monthStr, customGia, customStart, customEnd, customDot) => {
        const activeMonthStr = monthStr || thLopMonth;
        const [y, m] = activeMonthStr.split('-');
        setLoadingThLop(true);
        try {
            const startParam = customStart !== undefined ? customStart : thLopTuNgay;
            const endParam = customEnd !== undefined ? customEnd : thLopDenNgay;
            const dotParam = customDot !== undefined ? customDot : (thLopCheDo === 'dot' ? thLopDotSelected : null);
            let url = `/api/baocao/tong-hop-lop/?thang=${m}&nam=${y}`;
            if (customGia !== undefined && customGia !== null && customGia > 0) {
                url += `&don_gia_an=${customGia}`;
            }
            if (startParam) url += `&tu_ngay=${startParam}`;
            if (endParam) url += `&den_ngay=${endParam}`;
            if (dotParam) url += `&dot=${dotParam}`;
            const res = await api.get(url);
            if (res.data?.ok) {
                setThLopData(res.data);
                if (res.data.gia_an && res.data.gia_an > 0) {
                    setThLopDonGiaAn(res.data.gia_an);
                }
                if (res.data.tu_ngay && !customStart && !thLopTuNgay) setThLopTuNgay(res.data.tu_ngay);
                if (res.data.den_ngay && !customEnd && !thLopDenNgay) setThLopDenNgay(res.data.den_ngay);
            }
        } catch { /* ignore */ }
        finally { setLoadingThLop(false); }
    };

    const handleThLopDotChange = (dotVal) => {
        setThLopDotSelected(dotVal);
        const dotObj = dotThanhToanConfig.find(d => String(d.dot) === String(dotVal));
        if (dotObj) {
            setThLopTuNgay(dotObj.start);
            setThLopDenNgay(dotObj.end);
            fetchThLop(undefined, undefined, dotObj.start, dotObj.end, dotObj.dot);
        }
    };

    const handleThLopCheDoChange = (mode) => {
        setThLopCheDo(mode);
        if (mode === 'dot') {
            const dotObj = dotThanhToanConfig.find(d => String(d.dot) === String(thLopDotSelected)) || dotThanhToanConfig[0] || DEFAULT_DOT_THANH_TOAN_CONFIG[0];
            setThLopTuNgay(dotObj.start);
            setThLopDenNgay(dotObj.end);
            fetchThLop(undefined, undefined, dotObj.start, dotObj.end, dotObj.dot);
        } else {
            const [y, m] = thLopMonth.split('-');
            const lastDay = new Date(parseInt(y), parseInt(m), 0).getDate();
            const start = `${y}-${m}-01`;
            const end = `${y}-${m}-${p2(lastDay)}`;
            setThLopTuNgay(start);
            setThLopDenNgay(end);
            fetchThLop(thLopMonth, undefined, start, end, null);
        }
    };

    const handleAdd4Weeks = () => {
        if (!thLopTuNgay) return;
        const d = new Date(thLopTuNgay + 'T00:00:00');
        const endD = new Date(d);
        endD.setDate(d.getDate() + 25); // 4 tuần: T2 + 25 ngày = T6 tuần 4
        const endStr = endD.getFullYear() + '-' + p2(endD.getMonth() + 1) + '-' + p2(endD.getDate());
        setThLopDenNgay(endStr);
        fetchThLop(thLopMonth, undefined, thLopTuNgay, endStr);
    };

    const handleThLopMonthChange = (newMonth) => {
        setThLopMonth(newMonth);
        const [y, m] = newMonth.split('-');
        const lastDay = new Date(parseInt(y), parseInt(m), 0).getDate();
        const start = `${y}-${m}-01`;
        const end = `${y}-${m}-${p2(lastDay)}`;
        setThLopTuNgay(start);
        setThLopDenNgay(end);
        fetchThLop(newMonth, undefined, start, end);
    };

    const handleApplyThLopPreset = (type) => {
        const [y, m] = thLopMonth.split('-');
        let start, end;
        if (type === 'week') {
            const def = getDefaultSuatAnRange(parseInt(m), parseInt(y));
            start = def.startStr;
            end = def.endStr;
        } else {
            const lastDay = new Date(parseInt(y), parseInt(m), 0).getDate();
            start = `${y}-${m}-01`;
            end = `${y}-${m}-${p2(lastDay)}`;
        }
        setThLopTuNgay(start);
        setThLopDenNgay(end);
        fetchThLop(thLopMonth, undefined, start, end);
    };

    const exportThLopExcel = () => {
        if (!thLopData) return;
        const { data, so_thang, so_nam } = thLopData;
        const filteredData = thLopSelected ? data.filter(h => h.lop === thLopSelected) : data;
        if (!filteredData || filteredData.length === 0) { alert('Không có dữ liệu!'); return; }

        const currentDonGiaAn = thLopDonGiaAn || 0;
        const activeDot = thLopCheDo === 'dot' ? (thLopDotSelected || thLopData?.dot || '1') : null;
        const baseTitle = activeDot
            ? `BẢNG THỐNG KÊ BÁN TRÚ ĐỢT ${activeDot} (CHU KỲ 4 TUẦN)`
            : `BẢNG THỐNG KÊ BÁN TRÚ THÁNG ${so_thang}/${so_nam}`;
        const rangeText = (thLopTuNgay && thLopDenNgay)
            ? ` (Từ ngày ${formatDateDMY(thLopTuNgay)} đến ngày ${formatDateDMY(thLopDenNgay)})`
            : '';
        const headerAnText = currentDonGiaAn > 0
            ? `ĂN BÁN TRÚ (${currentDonGiaAn.toLocaleString('vi-VN')} Đ/NGÀY)`
            : 'ĂN BÁN TRÚ (GIÁ TIỀN/NGÀY )';

        const buildWorksheet = (hsList, titleText) => {
            const sortedHs = sortStudentsByABC(hsList);
            const dataRows = sortedHs.map((h, i) => {
                const anTinhTien = (h.buoi_an_tinh_tien !== undefined)
                    ? h.buoi_an_tinh_tien
                    : Math.max(0, (h.tong_buoi_an || 0) - (h.phep_an || 0));
                return [
                    i + 1,
                    h.lop || '',
                    h.id || '',
                    h.ho_ten || '',
                    h.tong_buoi_an || 0,
                    anTinhTien,
                    h.phep_an || 0,
                    calcHsThanhTien(h, currentDonGiaAn),
                    h.ghi_chu || ''
                ];
            });

            const sumTongBuoiAn = sortedHs.reduce((s, h) => s + (h.tong_buoi_an || 0), 0);
            const sumAnThucTe = sortedHs.reduce((s, h) => s + ((h.buoi_an_tinh_tien !== undefined) ? h.buoi_an_tinh_tien : Math.max(0, (h.tong_buoi_an || 0) - (h.phep_an || 0))), 0);
            const sumPhepAn = sortedHs.reduce((s, h) => s + (h.phep_an || 0), 0);
            const sumThanhTien = sortedHs.reduce((s, h) => s + calcHsThanhTien(h, currentDonGiaAn), 0);

            const totalRow = [
                'TỔNG CỘNG', '', '', '',
                sumTongBuoiAn, sumAnThucTe, sumPhepAn,
                sumThanhTien,
                ''
            ];

            const siThLopEx = resolveSchoolInfo(systemStatus, (thLopDenNgay || thLopTuNgay) ? { tu_ngay: thLopTuNgay, den_ngay: thLopDenNgay } : { nam: so_nam, thang: so_thang });
            const tenTruongThLopEx = thLopData?.ten_truong || siThLopEx.tenTruongUpper;
            const aoa = [
                ['SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH', '', '', '', '', 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', '', '', ''],
                [tenTruongThLopEx, '', '', '', '', 'Độc lập - Tự do - Hạnh phúc', '', '', ''],
                ['BỘ PHẬN BÁN TRÚ', '', '', '', '', '', '', '', ''],
                [],
                [titleText + rangeText],
                ['STT', 'LỚP', 'MÃ BT', 'HỌ TÊN ABC', headerAnText, '', '', '', 'GHI CHÚ'],
                ['', '', '', '', 'TỔNG SỐ BUỔI', 'SỐ NGÀY THỰC TẾ', 'PHÉP', 'THÀNH TIỀN', ''],
                ...dataRows,
                totalRow
            ];

            const ws = XLSX.utils.aoa_to_sheet(aoa);
            const totalRowIdx = 7 + sortedHs.length;
            ws['!merges'] = [
                { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },  // SỞ GD
                { s: { r: 0, c: 5 }, e: { r: 0, c: 8 } },  // CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                { s: { r: 1, c: 0 }, e: { r: 1, c: 3 } },  // TRƯỜNG THPT LÊ THỊ HỒNG GẤM
                { s: { r: 1, c: 5 }, e: { r: 1, c: 8 } },  // Độc lập - Tự do - Hạnh phúc
                { s: { r: 2, c: 0 }, e: { r: 2, c: 3 } },  // BỘ PHẬN BÁN TRÚ
                { s: { r: 4, c: 0 }, e: { r: 4, c: 8 } },  // Tiêu đề bảng
                { s: { r: 5, c: 0 }, e: { r: 6, c: 0 } },  // STT
                { s: { r: 5, c: 1 }, e: { r: 6, c: 1 } },  // LỚP
                { s: { r: 5, c: 2 }, e: { r: 6, c: 2 } },  // MÃ BT
                { s: { r: 5, c: 3 }, e: { r: 6, c: 3 } },  // HỌ TÊN ABC
                { s: { r: 5, c: 4 }, e: { r: 5, c: 7 } },  // ĂN BÁN TRÚ (4 cột)
                { s: { r: 5, c: 8 }, e: { r: 6, c: 8 } },  // GHI CHÚ
                { s: { r: totalRowIdx, c: 0 }, e: { r: totalRowIdx, c: 3 } } // TỔNG CỘNG (4 cột đầu)
            ];

            ws['!cols'] = [
                { wch: 6 },   // STT
                { wch: 8 },   // LỚP
                { wch: 10 },  // MÃ BT
                { wch: 28 },  // HỌ TÊN ABC
                { wch: 15 },  // TỔNG SỐ BUỔI
                { wch: 20 },  // SỐ NGÀY THỰC TẾ (tính ăn)
                { wch: 10 },  // PHÉP
                { wch: 16 },  // THÀNH TIỀN
                { wch: 18 }   // GHI CHÚ
            ];
            return ws;
        };

        const wb = XLSX.utils.book_new();
        const lopMap = {};
        filteredData.forEach(h => {
            if (!lopMap[h.lop]) lopMap[h.lop] = [];
            lopMap[h.lop].push(h);
        });

        if (!thLopSelected) {
            // Sheet Toàn trường (sắp xếp theo Lớp rồi theo ABC)
            const sortedAll = [...filteredData].sort((a, b) => {
                const cmpLop = (a.lop || '').localeCompare(b.lop || '', 'vi', { numeric: true });
                if (cmpLop !== 0) return cmpLop;
                const nameA = getSortNames(a.ho_ten);
                const nameB = getSortNames(b.ho_ten);
                let cmp = (nameA.first || '').localeCompare(nameB.first || '', 'vi');
                if (cmp !== 0) return cmp;
                cmp = (nameA.last || '').localeCompare(nameB.last || '', 'vi');
                if (cmp !== 0) return cmp;
                return (nameA.middle || '').localeCompare(nameB.middle || '', 'vi');
            });
            const wsAll = buildWorksheet(sortedAll, baseTitle);
            XLSX.utils.book_append_sheet(wb, wsAll, 'Toan_truong');
        }

        // Từng lớp
        Object.entries(lopMap).sort(([a], [b]) => a.localeCompare(b, 'vi', { numeric: true })).forEach(([lop, hsArr]) => {
            const wsLop = buildWorksheet(hsArr, `${baseTitle} - LỚP ${lop}`);
            XLSX.utils.book_append_sheet(wb, wsLop, `Lop_${lop}`.substring(0, 31));
        });

        const fileName = activeDot
            ? `ThongKe_BanTru_Dot${activeDot}${thLopSelected ? `_Lop_${thLopSelected}` : ''}.xlsx`
            : (thLopSelected
                ? `ThongKe_BanTru_Thang${so_thang}_${so_nam}_Lop_${thLopSelected}.xlsx`
                : `ThongKe_BanTru_Thang${so_thang}_${so_nam}.xlsx`);
        XLSX.writeFile(wb, fileName);
    };

    const exportThLopPDF = () => {
        if (!thLopData) return;
        const { data, so_thang, so_nam, nam_hoc, nguoi_phu_trach, ten_truong: thLopTenTruong, chuc_vu_ky: thLopChucVuKy } = thLopData;
        const siThLopPdf = resolveSchoolInfo(systemStatus, (thLopDenNgay || thLopTuNgay) ? { tu_ngay: thLopTuNgay, den_ngay: thLopDenNgay } : { nam: so_nam, thang: so_thang });
        const filteredData = thLopSelected ? data.filter(h => h.lop === thLopSelected) : data;
        if (!filteredData || filteredData.length === 0) { alert('Không có dữ liệu!'); return; }

        const fmtM = n => (n || 0).toLocaleString('vi-VN');
        const currentDonGiaAn = thLopDonGiaAn || 0;
        const activeDot = thLopCheDo === 'dot' ? (thLopDotSelected || thLopData?.dot || '1') : null;
        const baseTitle = activeDot
            ? `BẢNG THỐNG KÊ BÁN TRÚ ĐỢT ${activeDot} (CHU KỲ 4 TUẦN)`
            : `BẢNG THỐNG KÊ BÁN TRÚ THÁNG ${so_thang}/${so_nam}`;
        const rangeText = (thLopTuNgay && thLopDenNgay)
            ? ` (Từ ngày ${formatDateDMY(thLopTuNgay)} đến ngày ${formatDateDMY(thLopDenNgay)})`
            : '';

        const lopMap = {};
        filteredData.forEach(h => {
            if (!lopMap[h.lop]) lopMap[h.lop] = [];
            lopMap[h.lop].push(h);
        });

        const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;

        const htmlPages = Object.entries(lopMap).sort(([a], [b]) => a.localeCompare(b, 'vi', { numeric: true })).map(([lop, hsArr]) => {
            const sortedHs = sortStudentsByABC(hsArr);
            const sumTongBuoiAn = sortedHs.reduce((s, h) => s + (h.tong_buoi_an || 0), 0);
            const sumAnThucTe = sortedHs.reduce((s, h) => s + ((h.buoi_an_tinh_tien !== undefined) ? h.buoi_an_tinh_tien : Math.max(0, (h.tong_buoi_an || 0) - (h.phep_an || 0))), 0);
            const sumPhepAn = sortedHs.reduce((s, h) => s + (h.phep_an || 0), 0);
            const sumThanhTien = sortedHs.reduce((s, h) => s + calcHsThanhTien(h, currentDonGiaAn), 0);

            const rows = sortedHs.map((h, i) => {
                const tt = calcHsThanhTien(h, currentDonGiaAn);
                const anTinhTien = (h.buoi_an_tinh_tien !== undefined)
                    ? h.buoi_an_tinh_tien
                    : Math.max(0, (h.tong_buoi_an || 0) - (h.phep_an || 0));
                return `<tr>
        <td class="c">${i + 1}</td>
        <td class="c">${h.lop || ''}</td>
        <td class="c b">${h.id || ''}</td>
        <td class="l">${h.ho_ten || ''}</td>
        <td class="c">${h.tong_buoi_an || 0}</td>
        <td class="c hl">${anTinhTien}</td>
        <td class="c">${h.phep_an || 0}</td>
        <td class="r b total-cell">${fmtM(tt)}</td>
        <td class="c" style="font-size:7.5pt; color:#475569;">${h.ghi_chu || ''}</td>
      </tr>`;
            }).join('');

            return `<div class="page">
<table class="hdr" style="width: 100%; border-collapse: collapse; margin-bottom: 8px;">
  <tr>
    <td style="width: 45%; text-align: center; vertical-align: top; border: none; padding: 0;">
      <div style="font-size: 8.5pt; text-transform: uppercase;">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH</div>
      <div style="font-size: 9.5pt; font-weight: bold; text-transform: uppercase;">${thLopTenTruong || siThLopPdf.tenTruongUpper}</div>
      <div style="font-size: 8pt; font-weight: bold; margin-top: 1px;">BỘ PHẬN BÁN TRÚ</div>
      <div style="border-top: 1px solid #000; width: 80px; margin: 3px auto 0;"></div>
    </td>
    <td style="width: 55%; text-align: center; vertical-align: top; border: none; padding: 0;">
      <div style="font-size: 9.5pt; font-weight: bold; text-transform: uppercase;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
      <div style="font-size: 9.5pt; font-weight: bold;">Độc lập - Tự do - Hạnh phúc</div>
      <div style="border-top: 1px solid #000; width: 120px; margin: 3px auto 0;"></div>
    </td>
  </tr>
</table>
<div class="main-title" style="text-align: center; margin: 6px 0 8px 0;">
  <h1 style="font-size: 13pt; font-weight: bold; text-transform: uppercase; margin: 0;">${baseTitle}</h1>
  <h2 style="font-size: 9.5pt; font-weight: bold; margin-top: 3px;">
    LỚP: ${lop} &nbsp;|&nbsp; NĂM HỌC: ${nam_hoc || '2026-2027'}
    ${rangeText ? `<span style="font-weight:normal; font-size:8.5pt; margin-left:8px; color:#475569;">${rangeText}</span>` : ''}
  </h2>
</div>
<table class="dt">
<thead>
  <tr>
    <th rowspan="2" class="c" style="width:35px">STT</th>
    <th rowspan="2" class="c" style="width:50px">LỚP</th>
    <th rowspan="2" class="c" style="width:65px">MÃ BT</th>
    <th rowspan="2" class="l" style="width:200px">HỌ TÊN ABC</th>
    <th colspan="4" class="c an-hdr">ĂN BÁN TRÚ <span class="price-tag">(${currentDonGiaAn > 0 ? (fmtM(currentDonGiaAn) + ' Đ/NGÀY') : 'GIÁ TIỀN/NGÀY '})</span></th>
    <th rowspan="2" class="c" style="width:95px">GHI CHÚ</th>
  </tr>
  <tr>
    <th class="c" style="width:85px">TỔNG SỐ BUỔI</th>
    <th class="c" style="width:100px">SỐ NGÀY THỰC TẾ</th>
    <th class="c" style="width:55px">PHÉP</th>
    <th class="c" style="width:110px">THÀNH TIỀN</th>
  </tr>
</thead>
<tbody>
  ${rows}
  <tr class="tr-total">
    <td colspan="4" class="c b">TỔNG CỘNG</td>
    <td class="c b">${sumTongBuoiAn}</td>
    <td class="c b hl">${sumAnThucTe}</td>
    <td class="c b">${sumPhepAn}</td>
    <td class="r b total-cell">${fmtM(sumThanhTien)}</td>
    <td></td>
  </tr>
</tbody>
</table>
<div style="margin-top: 6px; margin-bottom: 8px; font-size: 8.5pt; line-height: 1.35; text-align: left;">
  * Lớp ${lop}: <strong>${hsArr.length} học sinh</strong> | Tổng thành tiền: <strong>${fmtM(sumThanhTien)} đồng</strong>
</div>
<div style="width: 100%; display: flex; justify-content: space-between; align-items: flex-start; margin-top: 10px; page-break-inside: avoid;">
  <div style="width: 42%; text-align: center;">
    <div style="height: 14px;"></div>
    <div style="font-weight: bold; font-size: 8.5pt; text-transform: uppercase;">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
    <div style="font-style: italic; font-size: 7.5pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 40px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 8.5pt;">${user?.fullname?.trim() || user?.username || ''}</div>
  </div>
  <div style="width: 45%; text-align: center;">
    <div style="font-style: italic; font-size: 8pt; height: 14px; line-height: 14px;">${todayStr}</div>
    <div style="font-weight: bold; font-size: 8.5pt; text-transform: uppercase;">${thLopChucVuKy || siThLopPdf.chucVuKyUpper}</div>
    <div style="font-style: italic; font-size: 7.5pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 40px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 8.5pt;">${nguoi_phu_trach || siThLopPdf.nguoiKy}</div>
  </div>
</div>
</div>`;
        }).join('');

        const css = `*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Times New Roman',Times,serif;font-size:8.8pt;color:#000;background:#fff}
.page{page-break-before:always;padding:5mm 8mm}.page:first-of-type{page-break-before:auto}
.hdr td{border:none!important;padding:0}
.main-title{text-align:center;margin-bottom:6px}
.main-title h1{font-size:13pt;font-weight:bold;text-transform:uppercase}
.main-title h2{font-size:10pt;font-weight:bold;margin-top:2px}
.dt{width:100%;border-collapse:collapse;margin-top:4px;border:1.2px solid #000}
.dt th,.dt td{border:1px solid #000;padding:3.5px 3px;vertical-align:middle;font-size:8.5pt;line-height:1.2}
.dt th{text-align:center;background:#f2f2f2;font-size:8.5pt;font-weight:bold;padding:4px 3px}
.c{text-align:center}.l{text-align:left;padding-left:4px}.r{text-align:right;padding-right:4px}.b{font-weight:bold}
.hl{font-weight:bold;color:#059669}
.ngu-hdr{background:#eef2ff!important}.an-hdr{background:#fefce8!important}
.price-tag{color:#dc2626!important;font-weight:bold}
.total-cell{color:#dc2626;font-weight:bold}
.tr-total{background:#f8fafc!important;font-weight:bold}
.tr-total td{font-weight:bold!important;border-top:1.5px solid #000!important}
@page{size:A4 landscape;margin:.5cm .6cm .5cm .6cm}
@media print{
  body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  *{color:#000!important}
  .dt th{background:#ececec!important}
  .price-tag,.total-cell{color:#dc2626!important}
  .hl{color:#059669!important}
  tfoot{display:none!important}
  thead{display:table-header-group}
  tr{page-break-inside:avoid}
}`;

        const w = window.open('', '_blank');
        if (!w) { alert('Trình duyệt chặn popup!'); return; }
        w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Bảng thống kê bán trú tháng ${so_thang}/${so_nam}</title><style>${css}</style></head><body>${htmlPages}<script>window.onload=function(){setTimeout(window.print,400);}</script></body></html>`);
        w.document.close();
    };

    // ── Hàm xuất PDF bảng tính tiền trực GV ──
    const [exportingGvPdf, setExportingGvPdf] = useState(false);
    const exportGvPDF = () => {
        if (gvData.length === 0) return alert('Không có dữ liệu để xuất!');
        setExportingGvPdf(true);
        try {
            const tuNgayDMY = tuNgayGV.split('-').reverse().join('/');
            const denNgayDMY = denNgayGV.split('-').reverse().join('/');
            const timeLabel = getTimeRangeLabel(tuNgayGV, denNgayGV);
            const dateStr = `Từ ngày ${tuNgayDMY} đến ngày ${denNgayDMY}`;
            const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;

            let tbody = '';
            gvData.forEach((g, i) => {
                let note = '';
                if (g.is_ngoai) note += ' (Ngoài DS)';
                tbody += `<tr>
          <td class="tc">${i + 1}</td>
          <td class="tl">${g.ho_ten}${note ? ` <span style="font-size:8pt;font-style:italic;">${note}</span>` : ''}</td>
          <td class="tc">${g.so_ca_an || 0}</td>
          <td class="tr">${giaAn.toLocaleString('vi-VN')}</td>
          <td class="tc">${g.so_ca_ngu || 0}</td>
          <td class="tr">${giaNgu.toLocaleString('vi-VN')}</td>
          <td class="tr" style="font-weight:bold;">${g.tong_tien.toLocaleString('vi-VN')} đ</td>
          <td class="tc"></td>
        </tr>`;
            });
            tbody += `<tr style="background:#ececec; font-weight:bold;">
        <td colspan="2" class="tc">TỔNG CỘNG</td>
        <td class="tc">${totCaAn || ''}</td>
        <td class="tc"></td>
        <td class="tc">${totCaNgu || ''}</td>
        <td class="tc"></td>
        <td class="tr" style="font-size:10pt; font-weight:bold;">${totTien.toLocaleString('vi-VN')} đ</td>
        <td class="tc"></td>
      </tr>`;

            const siGvPdf = resolveSchoolInfo(systemStatus, { tu_ngay: tuNgayGV, den_ngay: denNgayGV });
            const htmlPage = `
      <div class="hdr-inner-an">
        <table style="width:100%; border:none;">
          <tr>
            <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
              <div style="font-size:9.5pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO<br>THÀNH PHỐ HỒ CHÍ MINH</div>
              ${siGvPdf.tenTruongHeaderBlockHtml}
            </td>
            <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
              <div style="font-size:9.5pt; font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
              <div style="font-size:9.5pt; font-weight:bold; text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
            </td>
          </tr>
        </table>
      </div>
      <div style="text-align:center; margin: 10px 0 12px;">
        <h1 style="font-size:15pt; font-weight:bold;">BẢNG TÍNH TIỀN TRỰC BÁN TRÚ GIÁO VIÊN</h1>
        ${timeLabel ? `<div style="font-size:11pt; font-weight:bold; color:#1e293b; margin-top:2px;">${timeLabel.toUpperCase()}</div>` : ''}
        <div style="font-size:10pt; margin-top:3px; font-style:italic;">(${dateStr})</div>
      </div>

      <table class="dt-an">
        <thead>
          <tr>
            <th rowspan="2" style="width:36px;">STT</th>
            <th rowspan="2" style="text-align:left; padding-left:8px;">Họ và tên Giáo viên</th>
            <th colspan="2">Trực ca ăn</th>
            <th colspan="2">Trực ca ngủ</th>
            <th rowspan="2" style="width:125px;">Thành tiền (VNĐ)</th>
            <th rowspan="2" style="width:85px;">Ký nhận</th>
          </tr>
          <tr>
            <th style="width:48px;">Số ca</th>
            <th style="width:78px;">Đơn giá</th>
            <th style="width:48px;">Số ca</th>
            <th style="width:78px;">Đơn giá</th>
          </tr>
        </thead>
        <tbody>${tbody}</tbody>
      </table>
      <div class="ft-wrap-an">
        <div class="ft-left-an">
          <div style="height: 18px;"></div>
          <div style="font-weight:bold; margin-top:2px; font-size:10.5pt; text-transform:uppercase;">KẾ TOÁN</div>
          <div style="font-style:italic; font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
          <div class="sig-space-an" style="height: 48px;"></div>
          <div style="font-weight:bold; font-style:italic; font-size:11pt;">${keToanName || user?.fullname?.trim() || user?.username || ''}</div>
        </div>
        <div class="ft-right-an">
          <div style="font-style:italic; height: 18px; line-height: 18px; font-size:10pt;">${todayStr}</div>
          <div style="font-weight:bold; margin-top:2px; font-size:10.5pt; text-transform:uppercase;">${siGvPdf.chucVuKyUpper}</div>
          <div style="font-style:italic; font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
          <div class="sig-space-an" style="height: 48px;"></div>
          <div style="font-weight:bold; font-style:italic; font-size:11pt;">${siGvPdf.isNewPeriod ? siGvPdf.nguoiKy : (quanLyName || siGvPdf.nguoiKy)}</div>
        </div>
      </div>`;

            const css = `* { margin:0; padding:0; box-sizing:border-box; }
      body { font-family:'Times New Roman',Times,serif; font-size:10pt; color:#000; background:#fff; padding: 10px 15px; }
      .tc { text-align:center; } .tr { text-align:right; } .tl { text-align:left; padding-left:8px; }
      .dt-an { width:100%; border-collapse:collapse; margin-bottom: 8px; border: 1px solid #000; }
      .dt-an th, .dt-an td { border:1px solid #000; padding: 4px 5px; vertical-align:middle; font-size:9.5pt; line-height:1.2; }
      .dt-an th { text-align:center; background:#ececec; font-weight:bold; }
      .ft-wrap-an { width:100%; margin-top:10px; font-size:10pt; display:flex; justify-content:space-between; page-break-inside:avoid; break-inside:avoid; }
      .ft-left-an { flex:1; text-align:center; } .ft-right-an { flex:1; text-align:center; } .sig-space-an { height:48px; }
      @page { size:A4 portrait; margin: 1.2cm 1.2cm 1.2cm 1.8cm; }
      @media print {
        body { padding:0!important; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        * { color:#000!important; }
        .dt-an th { background:#ececec!important; }
        tr { page-break-inside:avoid; break-inside:avoid; }
        .ft-wrap-an { page-break-inside:avoid; break-inside:avoid; }
      }`;

            const w = window.open('', '_blank');
            if (!w) return alert('Trình duyệt chặn popup!');
            w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Bảng thanh toán tiền trực GV (${tuNgayDMY} đến ${denNgayDMY})</title><style>${css}</style></head><body>${htmlPage}<script>window.onload=function(){setTimeout(window.print,400);}</script></body></html>`);
            w.document.close();
        } catch (err) {
            alert('Lỗi: ' + err.message);
        } finally {
            setExportingGvPdf(false);
        }
    };

    // ── Hàm xuất Excel Công GV ──
    const exportGvCongExcel = () => {
        if (gvData.length === 0) return alert('Không có dữ liệu để xuất!');
        const tuNgayDMY = tuNgayGV.split('-').reverse().join('/');
        const denNgayDMY = denNgayGV.split('-').reverse().join('/');
        const timeLabel = getTimeRangeLabel(tuNgayGV, denNgayGV);
        const [yStart, mStart] = tuNgayGV.split('-');
        const year = parseInt(yStart, 10);
        const month = parseInt(mStart, 10);
        const activeDates = new Set();
        gvData.forEach(g => {
            (g.ngay_an || []).forEach(d => activeDates.add(d));
            (g.ngay_ngu || []).forEach(d => activeDates.add(d));
        });
        const workDays = Array.from(activeDates).sort().map(dateStr => {
            const d = new Date(dateStr);
            const dow = d.getDay();
            return {
                dateStr,
                dayNum: d.getDate(),
                dowStr: (dow === 1) ? '2' : (dow === 2) ? '3' : (dow === 3) ? '4' : (dow === 4) ? '5' : (dow === 5) ? '6' : (dow === 6) ? '7' : 'CN'
            };
        });

        const listAn = gvData.filter(g => (g.so_ca_an || 0) > 0);
        const listNgu = gvData.filter(g => (g.so_ca_ngu || 0) > 0);

        const daysAn = workDays.filter(wd => gvData.some(g => (g.ngay_an || []).includes(wd.dateStr)));
        const activeDaysAn = daysAn.length > 0 ? daysAn : workDays;

        const daysNgu = workDays.filter(wd => gvData.some(g => (g.ngay_ngu || []).includes(wd.dateStr)));
        const activeDaysNgu = daysNgu.length > 0 ? daysNgu : workDays;

        const headerRowAn = ['STT', 'Giáo viên', ...activeDaysAn.map(d => {
            const parts = d.dateStr.split('-');
            return `T${d.dowStr} (${parts[2]}/${parts[1]})`;
        }), 'Tổng', 'Ký tên'];
        const dataRowsAn = (listAn.length > 0 ? listAn : gvData).map((g, i) => {
            const row = [i + 1, g.ho_ten + (g.is_ngoai ? ' (Ngoài DS)' : '')];
            activeDaysAn.forEach(wd => {
                row.push((g.ngay_an || []).includes(wd.dateStr) ? 1 : '');
            });
            row.push(g.so_ca_an);
            row.push(''); // Ký tên
            return row;
        });
        const totalRowAn = ['', 'TỔNG CỘNG', ...activeDaysAn.map(wd => (listAn.length > 0 ? listAn : gvData).filter(g => (g.ngay_an || []).includes(wd.dateStr)).length || ''), totCaAn, ''];
        dataRowsAn.push(totalRowAn);

        const headerRowNgu = ['STT', 'Giáo viên', ...activeDaysNgu.map(d => {
            const parts = d.dateStr.split('-');
            return `T${d.dowStr} (${parts[2]}/${parts[1]})`;
        }), 'Tổng', 'Ký tên'];
        const dataRowsNgu = (listNgu.length > 0 ? listNgu : gvData).map((g, i) => {
            const row = [i + 1, g.ho_ten + (g.is_ngoai ? ' (Ngoài DS)' : '')];
            activeDaysNgu.forEach(wd => {
                row.push((g.ngay_ngu || []).includes(wd.dateStr) ? 1 : '');
            });
            row.push(g.so_ca_ngu);
            row.push(''); // Ký tên
            return row;
        });
        const totalRowNgu = ['', 'TỔNG CỘNG', ...activeDaysNgu.map(wd => (listNgu.length > 0 ? listNgu : gvData).filter(g => (g.ngay_ngu || []).includes(wd.dateStr)).length || ''), totCaNgu, ''];
        dataRowsNgu.push(totalRowNgu);

        const wb = XLSX.utils.book_new();
        const namHoc = month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
        const wsAn = XLSX.utils.aoa_to_sheet([
            [`BẢNG TÍNH CÔNG BÁN TRÚ ĂN${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''} - NĂM HỌC ${namHoc}`],
            [`(Từ ngày ${tuNgayDMY} đến ${denNgayDMY})`],
            [],
            headerRowAn,
            ...dataRowsAn
        ]);
        // Merge cell headers
        wsAn['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headerRowAn.length - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: headerRowAn.length - 1 } }];
        XLSX.utils.book_append_sheet(wb, wsAn, 'Công Ăn');

        const wsNgu = XLSX.utils.aoa_to_sheet([
            [`BẢNG TÍNH CÔNG BÁN TRÚ NGỦ${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''} - NĂM HỌC ${namHoc}`],
            [`(Từ ngày ${tuNgayDMY} đến ${denNgayDMY})`],
            [],
            headerRowNgu,
            ...dataRowsNgu
        ]);
        wsNgu['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headerRowNgu.length - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: headerRowNgu.length - 1 } }];
        XLSX.utils.book_append_sheet(wb, wsNgu, 'Công Ngủ');

        const gsSummaryGvEx = computeGsBanTruFromDates(activeDaysAn.map(d => d.dateStr), donGiaGsBanTru);
        const headerRowGs = ['STT', 'Họ và tên', 'Lịch trực', ...activeDaysAn.map(d => {
            const parts = d.dateStr.split('-');
            return `T${d.dowStr} (${parts[2]}/${parts[1]})`;
        }), 'Số ngày', 'Đơn giá', 'Thành tiền', 'Ký tên'];
        const dataRowsGs = gsSummaryGvEx.rows.map((g, i) => [
            i + 1,
            g.ho_ten,
            g.lich_truc,
            ...activeDaysAn.map(wd => (g.ngay_gs || []).includes(wd.dateStr) ? 1 : ''),
            g.so_ca,
            gsSummaryGvEx.donGia,
            g.thanh_tien,
            ''
        ]);
        dataRowsGs.push([
            '',
            'TỔNG CỘNG',
            '',
            ...activeDaysAn.map(wd => gsSummaryGvEx.rows.filter(g => (g.ngay_gs || []).includes(wd.dateStr)).length || ''),
            gsSummaryGvEx.totalDays,
            '',
            gsSummaryGvEx.totalMoney,
            ''
        ]);
        const wsGs = XLSX.utils.aoa_to_sheet([
            [`BẢNG TÍNH CÔNG TRỰC GIÁM SÁT BÁN TRÚ${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''} - NĂM HỌC ${namHoc}`],
            [`(Từ ngày ${tuNgayDMY} đến ${denNgayDMY} — ĐG: ${gsSummaryGvEx.donGia.toLocaleString('vi-VN')}đ/ngày)`],
            [],
            headerRowGs,
            ...dataRowsGs
        ]);
        wsGs['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headerRowGs.length - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: headerRowGs.length - 1 } }];
        XLSX.utils.book_append_sheet(wb, wsGs, 'Công GS Bán Trú');

        XLSX.writeFile(wb, `bang-cong-gv_${tuNgayGV}_den_${denNgayGV}.xlsx`);
    };

    // ── Hàm xuất PDF Công GV (Tách riêng 2 bảng Ăn và Ngủ) ──
    const [exportingGvCongPdf, setExportingGvCongPdf] = useState(false);
    const exportGvCongPDF = () => {
        if (gvData.length === 0) return alert('Không có dữ liệu để xuất!');
        setExportingGvCongPdf(true);
        try {
            const tuNgayDMY = tuNgayGV.split('-').reverse().join('/');
            const denNgayDMY = denNgayGV.split('-').reverse().join('/');
            const timeLabel = getTimeRangeLabel(tuNgayGV, denNgayGV);
            const [yStart, mStart] = tuNgayGV.split('-');
            const year = parseInt(yStart, 10);
            const month = parseInt(mStart, 10);
            const activeDates = new Set();
            gvData.forEach(g => {
                (g.ngay_an || []).forEach(d => activeDates.add(d));
                (g.ngay_ngu || []).forEach(d => activeDates.add(d));
            });
            const workDays = Array.from(activeDates).sort().map(dateStr => {
                const d = new Date(dateStr);
                const dow = d.getDay();
                return {
                    dateStr,
                    dayNum: d.getDate(),
                    dowStr: (dow === 1) ? '2' : (dow === 2) ? '3' : (dow === 3) ? '4' : (dow === 4) ? '5' : (dow === 5) ? '6' : (dow === 6) ? '7' : 'CN'
                };
            });

            const namHoc = month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
            const subtitle = `${timeLabel ? timeLabel + ' - ' : ''}Năm học ${namHoc} (Từ ngày ${tuNgayDMY} đến ${denNgayDMY})`;

            const css = `*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Times New Roman',Times,serif;font-size:10.5pt;color:#000;padding:15px;}
.page{page-break-after:always; break-after:page;}
.page:last-child{page-break-after:auto; break-after:auto;}
h1{font-size:15pt;font-weight:bold;text-align:center;text-transform:uppercase;margin-bottom:4px;color:#000;}
.sub{font-size:10.5pt;text-align:center;font-style:italic;margin-bottom:12px;color:#333;}
.dt{width:100%;border-collapse:collapse;margin-bottom:15px;border:1px solid #000;font-size:9.5pt;}
.dt th,.dt td{border:1px solid #000;padding:4px 3px;text-align:center;vertical-align:middle;color:#000;}
.dt th{font-weight:bold;background:#ececec;}
.dt .name{text-align:left;padding-left:8px;white-space:nowrap;}
.dt th.name-hdr{text-align:left;padding-left:8px;}
.c{text-align:center}
.hdr-inner-an { margin-bottom: 12px; }
.ft-wrap-an { width:100%; margin-top:15px; font-size:10.5pt; display:flex; justify-content:space-between; page-break-inside:avoid; break-inside:avoid; }
.ft-left-an { flex:1; text-align:center; } .ft-right-an { flex:1; text-align:center; } .sig-space-an { height:55px; }
@page{size:A4 landscape;margin:8mm 10mm;}
@media print{body{padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}*{color:#000!important}.dt th{background:#ececec!important}}`;

            const listAn = gvData.filter(g => (g.so_ca_an || 0) > 0);
            const daysAn = workDays.filter(wd => gvData.some(g => (g.ngay_an || []).includes(wd.dateStr)));
            const activeDaysAn = daysAn.length > 0 ? daysAn : workDays;

            let thAn = `<tr><th class="c" style="width:36px;">STT</th><th class="name-hdr">Giáo viên</th>`;
            activeDaysAn.forEach(wd => {
                const parts = wd.dateStr.split('-');
                thAn += `<th class="c" style="min-width:30px; padding:3px 1px; line-height:1.2;">
                    <div>T${wd.dowStr}</div>
                    <div style="font-size:7.5pt; font-weight:normal; margin-top:2px;">${parts[2]}/${parts[1]}</div>
                </th>`;
            });
            thAn += `<th class="c" style="width:55px; font-weight:bold; color:#059669;">Tổng</th><th class="c" style="width:85px; font-weight:bold;">Ký tên</th></tr>`;

            let tbodyAn = '';
            const renderListAn = listAn.length > 0 ? listAn : gvData;
            renderListAn.forEach((g, idx) => {
                let tr = `<tr><td class="c">${idx + 1}</td><td class="name">${g.ho_ten}${g.is_ngoai ? ' <span style="font-size:8.5pt;font-style:italic;color:#92400e;">(Ngoài DS)</span>' : ''}</td>`;
                activeDaysAn.forEach(wd => {
                    const hasAn = (g.ngay_an || []).includes(wd.dateStr);
                    tr += `<td class="c">${hasAn ? '✓' : ''}</td>`;
                });
                tr += `<td class="c" style="font-weight:bold; color:#059669;">${g.so_ca_an}</td><td class="c" style="height:28px;"></td></tr>`;
                tbodyAn += tr;
            });
            if (renderListAn.length === 0) {
                tbodyAn = `<tr><td colspan="${activeDaysAn.length + 4}" class="c" style="padding:14px; font-style:italic; color:#64748b;">Không có dữ liệu công trực ăn</td></tr>`;
            } else {
                tbodyAn += `<tr style="font-weight:bold; background:#f9fafb;">
                    <td class="c" colspan="2">TỔNG CỘNG</td>
                    ${activeDaysAn.map(wd => {
                        const cnt = renderListAn.filter(g => (g.ngay_an || []).includes(wd.dateStr)).length;
                        return `<td class="c">${cnt || ''}</td>`;
                    }).join('')}
                    <td class="c" style="font-weight:bold; color:#059669; font-size:11pt;">${totCaAn}</td>
                    <td class="c"></td>
                </tr>`;
            }

            const listNgu = gvData.filter(g => (g.so_ca_ngu || 0) > 0);
            const daysNgu = workDays.filter(wd => gvData.some(g => (g.ngay_ngu || []).includes(wd.dateStr)));
            const activeDaysNgu = daysNgu.length > 0 ? daysNgu : workDays;

            let thNgu = `<tr><th class="c" style="width:36px;">STT</th><th class="name-hdr">Giáo viên</th>`;
            activeDaysNgu.forEach(wd => {
                const parts = wd.dateStr.split('-');
                thNgu += `<th class="c" style="min-width:30px; padding:3px 1px; line-height:1.2;">
                    <div>T${wd.dowStr}</div>
                    <div style="font-size:7.5pt; font-weight:normal; margin-top:2px;">${parts[2]}/${parts[1]}</div>
                </th>`;
            });
            thNgu += `<th class="c" style="width:55px; font-weight:bold; color:#4f46e5;">Tổng</th><th class="c" style="width:85px; font-weight:bold;">Ký tên</th></tr>`;

            let tbodyNgu = '';
            const renderListNgu = listNgu.length > 0 ? listNgu : gvData;
            renderListNgu.forEach((g, idx) => {
                let tr = `<tr><td class="c">${idx + 1}</td><td class="name">${g.ho_ten}${g.is_ngoai ? ' <span style="font-size:8.5pt;font-style:italic;color:#92400e;">(Ngoài DS)</span>' : ''}</td>`;
                activeDaysNgu.forEach(wd => {
                    const hasNgu = (g.ngay_ngu || []).includes(wd.dateStr);
                    tr += `<td class="c">${hasNgu ? '✓' : ''}</td>`;
                });
                tr += `<td class="c" style="font-weight:bold; color:#4f46e5;">${g.so_ca_ngu}</td><td class="c" style="height:28px;"></td></tr>`;
                tbodyNgu += tr;
            });
            if (renderListNgu.length === 0) {
                tbodyNgu = `<tr><td colspan="${activeDaysNgu.length + 4}" class="c" style="padding:14px; font-style:italic; color:#64748b;">Không có dữ liệu công trực ngủ</td></tr>`;
            } else {
                tbodyNgu += `<tr style="font-weight:bold; background:#f9fafb;">
                    <td class="c" colspan="2">TỔNG CỘNG</td>
                    ${activeDaysNgu.map(wd => {
                        const cnt = renderListNgu.filter(g => (g.ngay_ngu || []).includes(wd.dateStr)).length;
                        return `<td class="c">${cnt || ''}</td>`;
                    }).join('')}
                    <td class="c" style="font-weight:bold; color:#4f46e5; font-size:11pt;">${totCaNgu}</td>
                    <td class="c"></td>
                </tr>`;
            }

            const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;
            const siGvCong = resolveSchoolInfo(systemStatus, { tu_ngay: tuNgayGV, den_ngay: denNgayGV });
            const managerName = siGvCong.isNewPeriod
                ? siGvCong.nguoiKy
                : (quanLyName || siGvCong.nguoiKy);

            const renderPage = (title, theadHtml, tbodyHtml) => `
            <div class="page">
                <div class="hdr-inner-an">
                    <table style="width:100%; border:none;">
                    <tr>
                        <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
                        <div style="font-size:10pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO<br>THÀNH PHỐ HỒ CHÍ MINH</div>
                        ${siGvCong.tenTruongHeaderBlockHtml}
                        </td>
                        <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
                        <div style="font-size:10pt; font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                        <div style="font-size:10pt; font-weight:bold; text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
                        </td>
                    </tr>
                    </table>
                </div>
                <h1>${title}</h1>
                <div class="sub">${subtitle}</div>
                <table class="dt">
                    <thead>
                        ${theadHtml}
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
                <div class="ft-wrap-an">
                    <div class="ft-left-an">
                        <div style="height: 20px;"></div>
                        <div style="font-weight:bold; margin-top:2px;">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
                        <div style="font-style:italic; font-size:10pt;">(Ký, ghi rõ họ tên)</div>
                        <div class="sig-space-an" style="height: 55px;"></div>
                        <div style="font-weight:bold; font-style:italic; font-size:11pt;">${user?.fullname?.trim() || user?.username || ''}</div>
                    </div>
                    <div class="ft-right-an">
                        <div style="font-style:italic; height: 20px; line-height: 20px;">${todayStr}</div>
                        <div style="font-weight:bold; margin-top:2px;">${siGvCong.chucVuKyUpper}</div>
                        <div style="font-style:italic; font-size:10pt;">(Ký, ghi rõ họ tên)</div>
                        <div class="sig-space-an" style="height: 55px;"></div>
                        <div style="font-weight:bold; font-style:italic; font-size:11pt;">${managerName}</div>
                    </div>
                </div>
            </div>`;

            const gsSummaryGvPdf = computeGsBanTruFromDates(activeDaysAn.map(d => d.dateStr), donGiaGsBanTru);
            let thGs = `<tr><th class="c" style="width:36px;">STT</th><th class="name-hdr">Họ và tên (Lịch trực)</th>`;
            activeDaysAn.forEach(wd => {
                const parts = wd.dateStr.split('-');
                thGs += `<th class="c" style="min-width:30px; padding:3px 1px; line-height:1.2;">
                    <div>T${wd.dowStr}</div>
                    <div style="font-size:7.5pt; font-weight:normal; margin-top:2px;">${parts[2]}/${parts[1]}</div>
                </th>`;
            });
            thGs += `<th class="c" style="width:55px; font-weight:bold; color:#b45309;">Số ngày</th><th class="c" style="width:98px; font-weight:bold;">Thành tiền<br><span style="font-size:7pt;font-weight:normal;">(${gsSummaryGvPdf.donGia.toLocaleString('vi-VN')}đ/ngày)</span></th><th class="c" style="width:85px; font-weight:bold;">Ký tên</th></tr>`;

            let tbodyGs = '';
            gsSummaryGvPdf.rows.forEach((g, idx) => {
                let tr = `<tr><td class="c">${idx + 1}</td><td class="name"><strong>${g.ho_ten}</strong> <span style="font-size:8.5pt;color:#475569;">(${g.lich_truc})</span></td>`;
                activeDaysAn.forEach(wd => {
                    const hasGs = (g.ngay_gs || []).includes(wd.dateStr);
                    tr += `<td class="c">${hasGs ? '✓' : ''}</td>`;
                });
                tr += `<td class="c" style="font-weight:bold; color:#b45309;">${g.so_ca}</td><td style="text-align:right;padding-right:6px;font-weight:bold;">${g.thanh_tien.toLocaleString('vi-VN')} đ</td><td class="c" style="height:28px;"></td></tr>`;
                tbodyGs += tr;
            });
            tbodyGs += `<tr style="font-weight:bold; background:#f9fafb;">
                <td class="c" colspan="2">TỔNG CỘNG</td>
                ${activeDaysAn.map(wd => {
                    const cnt = gsSummaryGvPdf.rows.filter(g => (g.ngay_gs || []).includes(wd.dateStr)).length;
                    return `<td class="c">${cnt || ''}</td>`;
                }).join('')}
                <td class="c" style="font-weight:bold; color:#b45309; font-size:11pt;">${gsSummaryGvPdf.totalDays}</td>
                <td style="text-align:right;padding-right:6px;font-weight:bold;color:#b91c1c;">${gsSummaryGvPdf.totalMoney.toLocaleString('vi-VN')} đ</td>
                <td class="c"></td>
            </tr>`;

            const pageAn = renderPage(`BẢNG TÍNH CÔNG BÁN TRÚ ĂN${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}`, thAn, tbodyAn);
            const pageNgu = renderPage(`BẢNG TÍNH CÔNG BÁN TRÚ NGỦ${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}`, thNgu, tbodyNgu);
            const pageGs = renderPage(`BẢNG TÍNH CÔNG TRỰC GIÁM SÁT BÁN TRÚ${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}`, thGs, tbodyGs);
            const htmlPages = `${pageAn}\n${pageNgu}\n${pageGs}`;

            const w = window.open('', '_blank');
            if (!w) return alert('Trình duyệt chặn popup!');
            w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Bảng tính công bán trú (${tuNgayDMY} đến ${denNgayDMY})</title><style>${css}</style></head><body>${htmlPages}<script>window.onload=function(){setTimeout(window.print,400);}</script></body></html>`);
            w.document.close();
        } catch (err) {
            alert('Lỗi: ' + err.message);
        } finally {
            setExportingGvCongPdf(false);
        }
    };

    // ── EXPORT ──
    const exportHsExcel = () => {
        const tuNgayDMY = tuNgayHS ? tuNgayHS.split('-').reverse().join('/') : '';
        const denNgayDMY = denNgayHS ? denNgayHS.split('-').reverse().join('/') : '';
        const rows = [
            ['DANH SÁCH TỔNG HỢP ĐIỂM DANH HỌC SINH'],
            [`Thời gian: Từ ngày ${tuNgayDMY} đến ngày ${denNgayDMY}`],
            [lopFilter ? `Lớp: ${lopFilter}` : 'Toàn trường'], [],
            ['STT', 'Họ tên', 'Lớp', 'Ngày có mặt(Ăn)', 'Vắng(Ăn)', 'Phép(Ăn)', 'Ngày có mặt(Ngủ)', 'Vắng(Ngủ)', 'Phép(Ngủ)'],
            ...hsData.map((h, i) => [i + 1, h.ho_ten, h.lop, h.so_ngay_co_mat_an, h.so_ngay_vang_an, h.so_ngay_phep_an, h.so_ngay_co_mat_ngu, h.so_ngay_vang_ngu, h.so_ngay_phep_ngu])
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'HS');
        XLSX.writeFile(wb, `baocao-hs-${tuNgayHS}-den-${denNgayHS}.xlsx`);
    };

    const exportGvExcel = () => {
        const tuNgayDMY = tuNgayGV.split('-').reverse().join('/');
        const denNgayDMY = denNgayGV.split('-').reverse().join('/');
        const timeLabel = getTimeRangeLabel(tuNgayGV, denNgayGV);
        const rows = [
            [`BẢNG TỔNG HỢP TIỀN TRỰC BÁN TRÚ GIÁO VIÊN${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}`],
            [`Thời gian: Từ ngày ${tuNgayDMY} đến ngày ${denNgayDMY}  |  Đơn giá ăn: ${giaAn.toLocaleString('vi-VN')}đ  |  Ngủ: ${giaNgu.toLocaleString('vi-VN')}đ`], [],
            ['STT', 'Họ tên GV / Nhân sự trực', 'Số ca ăn', 'Đơn giá ăn', 'Số ca ngủ', 'Đơn giá ngủ', 'Tổng số ca', 'Trong đó trực thay', 'Tổng thành tiền (VNĐ)', 'Ký nhận', 'Ghi chú'],
            ...gvData.map((g, i) => {
                let ghiChu = '';
                if (g.is_ngoai) ghiChu += 'Nhân sự ngoài DS. ';
                if (g.so_ca_truc_thay > 0) ghiChu += `Gồm ${g.so_ca_truc_thay} ca trực thay. `;
                if (g.so_ca_bi_thay > 0) ghiChu += `Có ${g.so_ca_bi_thay} ca người khác trực thay. `;
                return [
                    i + 1,
                    g.ho_ten + (g.is_ngoai ? ' (Ngoài DS)' : ''),
                    g.so_ca_an,
                    giaAn,
                    g.so_ca_ngu,
                    giaNgu,
                    g.so_ca_an + g.so_ca_ngu,
                    g.so_ca_truc_thay || 0,
                    g.tong_tien,
                    '', // Ký nhận
                    ghiChu.trim()
                ];
            }),
            [],
            ['', 'TỔNG CỘNG', totCaAn, '', totCaNgu, '', totCaAn + totCaNgu, '', totTien, '', '']
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'GV');
        XLSX.writeFile(wb, `bang-luong-gv_${tuNgayGV}_den_${denNgayGV}.xlsx`);
    };

    // ── Hàm nạp dữ liệu HS vắng theo ngày ──
    const fetchHsVangData = async (dateStr, loaiVal, lopVal) => {
        setLoadingHsVang(true);
        try {
            const d = dateStr || hsVangDate;
            const l = loaiVal !== undefined ? loaiVal : hsVangLoai;
            let url = `/api/baocao/hs-vang-ngay/?ngay=${d}&loai=${l}`;
            const targetLop = lopVal !== undefined ? lopVal : hsVangLop;
            if (targetLop) url += `&lop=${encodeURIComponent(targetLop)}`;
            const res = await api.get(url);
            if (res.data?.ok) {
                setHsVangData(res.data);
            } else {
                alert('Lỗi tải dữ liệu HS vắng: ' + (res.data?.error || ''));
            }
        } catch (err) {
            console.error('Lỗi fetchHsVangData:', err);
            alert('Lỗi tải dữ liệu: ' + (err.response?.data?.error || err.message));
        } finally {
            setLoadingHsVang(false);
        }
    };

    const openHsVangModal = (loaiInit = 'all') => {
        setHsVangLoai(loaiInit);
        setHsVangStatus('all');
        setHsVangPhong('');
        setShowHsVangModal(true);
        fetchHsVangData(hsVangDate, loaiInit, hsVangLop);
    };

    const dsHsVangAn = useMemo(() => {
        if (!hsVangData?.danh_sach) return [];
        return hsVangData.danh_sach.filter(hs => {
            const isVang = hs.diem_danh_an === 1;
            const isPhep = hs.diem_danh_an === 2;
            if (!isVang && !isPhep) return false;
            if (hsVangPhong && hs.ma_phong_an_id !== hsVangPhong) return false;
            if (hsVangStatus === 'vang' && !isVang) return false;
            if (hsVangStatus === 'phep' && !isPhep) return false;
            return true;
        });
    }, [hsVangData, hsVangPhong, hsVangStatus]);

    const dsHsVangNgu = useMemo(() => {
        if (!hsVangData?.danh_sach) return [];
        return hsVangData.danh_sach.filter(hs => {
            const isVang = hs.diem_danh_ngu === 1;
            const isPhep = hs.diem_danh_ngu === 2;
            if (!isVang && !isPhep) return false;
            if (hsVangPhong && hs.ma_phong_ngu_id !== hsVangPhong) return false;
            if (hsVangStatus === 'vang' && !isVang) return false;
            if (hsVangStatus === 'phep' && !isPhep) return false;
            return true;
        });
    }, [hsVangData, hsVangPhong, hsVangStatus]);

    const hsVangStats = useMemo(() => {
        const vangAn = dsHsVangAn.filter(s => s.diem_danh_an === 1).length;
        const phepAn = dsHsVangAn.filter(s => s.diem_danh_an === 2).length;
        const vangNgu = dsHsVangNgu.filter(s => s.diem_danh_ngu === 1).length;
        const phepNgu = dsHsVangNgu.filter(s => s.diem_danh_ngu === 2).length;

        const allIds = new Set();
        if (hsVangLoai === 'all' || hsVangLoai === 'an') {
            dsHsVangAn.forEach(s => allIds.add(s.id));
        }
        if (hsVangLoai === 'all' || hsVangLoai === 'ngu') {
            dsHsVangNgu.forEach(s => allIds.add(s.id));
        }

        return {
            totalUnique: allIds.size,
            totalAn: dsHsVangAn.length,
            vangAn,
            phepAn,
            totalNgu: dsHsVangNgu.length,
            vangNgu,
            phepNgu
        };
    }, [dsHsVangAn, dsHsVangNgu, hsVangLoai]);

    const phongVangList = useMemo(() => {
        if (!hsVangData?.danh_sach) return [];
        const set = new Set();
        hsVangData.danh_sach.forEach(s => {
            if (s.ma_phong_an_id) set.add(s.ma_phong_an_id);
            if (s.ma_phong_ngu_id) set.add(s.ma_phong_ngu_id);
        });
        return Array.from(set).sort();
    }, [hsVangData]);

    const printHsVangPDF = () => {
        const hasAn = hsVangLoai === 'all' || hsVangLoai === 'an';
        const hasNgu = hsVangLoai === 'all' || hsVangLoai === 'ngu';
        const totalToPrint = (hasAn ? dsHsVangAn.length : 0) + (hasNgu ? dsHsVangNgu.length : 0);

        if (totalToPrint === 0) {
            return alert('Không có học sinh vắng / phép nào để in!');
        }
        const dObj = new Date(hsVangDate + 'T00:00:00');
        const dowStr = DOW_NAMES_VN[dObj.getDay()] || 'Thứ Hai';
        const dayLabel = `${dowStr}, ngày ${p2(dObj.getDate())}/${p2(dObj.getMonth() + 1)}/${dObj.getFullYear()}`;
        const buoiLabel = hsVangLoai === 'an' ? 'CA ĂN TRƯA' : (hsVangLoai === 'ngu' ? 'CA NGỦ TRƯA' : 'CẢ NGÀY (ĂN & NGỦ)');
        const lopLabel = hsVangLop ? ` - LỚP ${hsVangLop}` : '';
        const phongLabel = hsVangPhong ? ` - PHÒNG ${hsVangPhong}` : '';

        // 1. Tạo bảng Ca Ăn trưa riêng
        let tableAnHTML = '';
        if (hasAn) {
            const rowsAn = dsHsVangAn.map((s, idx) => {
                const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                const statusStr = s.diem_danh_an === 1 
                    ? '<span style="color:#dc2626;font-weight:bold;">Vắng ăn</span>' 
                    : '<span style="color:#d97706;font-weight:bold;">Phép ăn</span>';
                return `<tr>
                    <td style="text-align:center;">${idx + 1}</td>
                    <td style="text-align:center; font-weight:bold; color:#b91c1c;">${s.id}</td>
                    <td style="text-align:left; font-weight:600; padding-left:6px;">${s.ho_ten}</td>
                    <td style="text-align:center;">${gt}</td>
                    <td style="text-align:center; font-weight:bold;">${s.lop}</td>
                    <td style="text-align:center;">${s.ma_phong_an_id || ''}</td>
                    <td style="text-align:center;">${statusStr}</td>
                    <td style="text-align:left; font-size:9pt; font-style:italic; padding-left:4px;">${s.ghi_chu || ''}</td>
                </tr>`;
            }).join('');

            tableAnHTML = `
                ${hsVangLoai === 'all' ? `<div style="font-size:10.5pt; font-weight:bold; text-transform:uppercase; margin-top:12px; margin-bottom:5px; color:#b91c1c;">I. DANH SÁCH CA ĂN TRƯA (${dsHsVangAn.length} HỌC SINH)</div>` : ''}
                <table class="print-table">
                    <thead>
                        <tr>
                            <th style="width:5%;">STT</th>
                            <th style="width:11%;">Mã BT</th>
                            <th style="width:30%;">Họ và tên</th>
                            <th style="width:7%;">GT</th>
                            <th style="width:9%;">Lớp</th>
                            <th style="width:11%;">Phòng ăn</th>
                            <th style="width:13%;">Trạng thái</th>
                            <th style="width:14%;">Ghi chú</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${dsHsVangAn.length > 0 ? rowsAn : '<tr><td colspan="8" style="text-align:center; padding:12px; color:#666;">Không có học sinh vắng / phép ca ăn</td></tr>'}
                    </tbody>
                    <tfoot>
                        <tr style="font-weight:bold; background:#f4f4f4;">
                            <td colspan="6" style="text-align:right; padding-right:10px;">TỔNG CỘNG CA ĂN:</td>
                            <td style="text-align:center;">${dsHsVangAn.length} HS</td>
                            <td style="font-size:8.5pt; text-align:center;">Vắng: ${hsVangStats.vangAn} | Phép: ${hsVangStats.phepAn}</td>
                        </tr>
                    </tfoot>
                </table>
            `;
        }

        // 2. Tạo bảng Ca Ngủ trưa riêng
        let tableNguHTML = '';
        if (hasNgu) {
            const rowsNgu = dsHsVangNgu.map((s, idx) => {
                const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                const statusStr = s.diem_danh_ngu === 1 
                    ? '<span style="color:#dc2626;font-weight:bold;">Vắng ngủ</span>' 
                    : '<span style="color:#d97706;font-weight:bold;">Phép ngủ</span>';
                return `<tr>
                    <td style="text-align:center;">${idx + 1}</td>
                    <td style="text-align:center; font-weight:bold; color:#b91c1c;">${s.id}</td>
                    <td style="text-align:left; font-weight:600; padding-left:6px;">${s.ho_ten}</td>
                    <td style="text-align:center;">${gt}</td>
                    <td style="text-align:center; font-weight:bold;">${s.lop}</td>
                    <td style="text-align:center;">${s.ma_phong_ngu_id || ''}</td>
                    <td style="text-align:center;">${statusStr}</td>
                    <td style="text-align:left; font-size:9pt; font-style:italic; padding-left:4px;">${s.ghi_chu || ''}</td>
                </tr>`;
            }).join('');

            tableNguHTML = `
                ${hsVangLoai === 'all' ? `<div style="font-size:10.5pt; font-weight:bold; text-transform:uppercase; margin-top:16px; margin-bottom:5px; color:#1e40af; page-break-before:auto;">II. DANH SÁCH CA NGỦ TRƯA (${dsHsVangNgu.length} HỌC SINH)</div>` : ''}
                <table class="print-table">
                    <thead>
                        <tr>
                            <th style="width:5%;">STT</th>
                            <th style="width:11%;">Mã BT</th>
                            <th style="width:30%;">Họ và tên</th>
                            <th style="width:7%;">GT</th>
                            <th style="width:9%;">Lớp</th>
                            <th style="width:11%;">Phòng ngủ</th>
                            <th style="width:13%;">Trạng thái</th>
                            <th style="width:14%;">Ghi chú</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${dsHsVangNgu.length > 0 ? rowsNgu : '<tr><td colspan="8" style="text-align:center; padding:12px; color:#666;">Không có học sinh vắng / phép ca ngủ</td></tr>'}
                    </tbody>
                    <tfoot>
                        <tr style="font-weight:bold; background:#f4f4f4;">
                            <td colspan="6" style="text-align:right; padding-right:10px;">TỔNG CỘNG CA NGỦ:</td>
                            <td style="text-align:center;">${dsHsVangNgu.length} HS</td>
                            <td style="font-size:8.5pt; text-align:center;">Vắng: ${hsVangStats.vangNgu} | Phép: ${hsVangStats.phepNgu}</td>
                        </tr>
                    </tfoot>
                </table>
            `;
        }

        // 3. Khối tổng hợp tóm tắt (ĐƯA XUỐNG DƯỚI CÙNG THEO YÊU CẦU)
        let summaryBoxHTML;
        if (hsVangLoai === 'all') {
            summaryBoxHTML = `
                <div style="margin-top:14px; margin-bottom:18px; padding:7px 12px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:4px; font-size:9.5pt; display:flex; justify-content:space-between; align-items:center; page-break-inside:avoid;">
                    <div>Tổng số học sinh vắng / phép: <strong>${hsVangStats.totalUnique} HS</strong></div>
                    <div style="font-size:9pt;">
                        Vắng ăn: <strong style="color:#dc2626;">${hsVangStats.vangAn}</strong> &nbsp;|&nbsp; 
                        Phép ăn: <strong style="color:#d97706;">${hsVangStats.phepAn}</strong> &nbsp;|&nbsp; 
                        Vắng ngủ: <strong style="color:#dc2626;">${hsVangStats.vangNgu}</strong> &nbsp;|&nbsp; 
                        Phép ngủ: <strong style="color:#d97706;">${hsVangStats.phepNgu}</strong>
                    </div>
                </div>
            `;
        } else if (hsVangLoai === 'an') {
            summaryBoxHTML = `
                <div style="margin-top:14px; margin-bottom:18px; padding:7px 12px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:4px; font-size:9.5pt; display:flex; justify-content:space-between; align-items:center; page-break-inside:avoid;">
                    <div>Tổng số học sinh vắng / phép Ca Ăn: <strong>${dsHsVangAn.length} HS</strong></div>
                    <div style="font-size:9pt;">
                        Vắng ăn: <strong style="color:#dc2626;">${hsVangStats.vangAn}</strong> &nbsp;|&nbsp; 
                        Phép ăn: <strong style="color:#d97706;">${hsVangStats.phepAn}</strong>
                    </div>
                </div>
            `;
        } else {
            summaryBoxHTML = `
                <div style="margin-top:14px; margin-bottom:18px; padding:7px 12px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:4px; font-size:9.5pt; display:flex; justify-content:space-between; align-items:center; page-break-inside:avoid;">
                    <div>Tổng số học sinh vắng / phép Ca Ngủ: <strong>${dsHsVangNgu.length} HS</strong></div>
                    <div style="font-size:9pt;">
                        Vắng ngủ: <strong style="color:#dc2626;">${hsVangStats.vangNgu}</strong> &nbsp;|&nbsp; 
                        Phép ngủ: <strong style="color:#d97706;">${hsVangStats.phepNgu}</strong>
                    </div>
                </div>
            `;
        }

        const css = `
            * { box-sizing: border-box; font-family: 'Times New Roman', Times, serif; }
            body { margin: 0; padding: 0; color: #000; background: #fff; line-height: 1.3; }
            table.print-table { width: 100%; border-collapse: collapse; margin-top: 5px; margin-bottom: 12px; font-size: 10pt; }
            table.print-table th, table.print-table td { border: 1px solid #333; padding: 5px 6px; }
            table.print-table th { background: #ececec !important; font-weight: bold; text-align: center; }
            table.print-table tfoot td { background: #f4f4f4 !important; font-weight: bold; }
            @page { size: A4 portrait; margin: 1cm 0.8cm 1.2cm 0.8cm; }
            @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
        `;

        const siHsVang = resolveSchoolInfo(systemStatus, hsVangDate);
        const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>DS_HS_Vang_${hsVangDate}</title><style>${css}</style></head><body>
            <table style="width:100%; border:none; margin-bottom:8px;">
                <tr>
                    <td style="width:45%; text-align:center; vertical-align:top; border:none; padding:0;">
                        <div style="font-size:9.5pt; text-transform:uppercase;">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP.HCM</div>
                        <div style="font-size:10pt; font-weight:bold; text-transform:uppercase;">${hsVangData?.ten_truong || siHsVang.tenTruongUpper}</div>
                        <div style="border-top:1px solid #333; width:60px; margin:4px auto 0;"></div>
                    </td>
                    <td style="width:55%; text-align:center; vertical-align:top; border:none; padding:0;">
                        <div style="font-size:9.5pt; font-weight:bold; text-transform:uppercase;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                        <div style="font-size:9.5pt; font-weight:bold;">Độc lập - Tự do - Hạnh phúc</div>
                        <div style="border-top:1px solid #333; width:100px; margin:4px auto 0;"></div>
                    </td>
                </tr>
            </table>

            <div style="text-align:center; margin-top:10px; margin-bottom:12px;">
                <h1 style="font-size:13.5pt; font-weight:bold; text-transform:uppercase; margin:0;">DANH SÁCH HỌC SINH VẮNG / NGHỈ PHÉP BÁN TRÚ</h1>
                <div style="font-size:10.5pt; font-weight:bold; margin-top:4px;">${dayLabel} &nbsp;|&nbsp; ${buoiLabel}${lopLabel}${phongLabel}</div>
                <div style="font-size:9pt; margin-top:2px; font-style:italic;">Năm học: ${hsVangData?.nam_hoc || '2026-2027'}</div>
            </div>

            ${tableAnHTML}
            ${tableNguHTML}

            ${summaryBoxHTML}

            <div style="width:100%; display:flex; justify-content:space-between; margin-top:20px; page-break-inside:avoid;">
                <div style="width:40%; text-align:center;">
                    <div style="font-size:9.5pt; font-weight:bold; text-transform:uppercase;">NGƯỜI LẬP BẢNG</div>
                    <div style="font-size:8.5pt; font-style:italic; margin-top:2px;">(Ký và ghi rõ họ tên)</div>
                    <div style="height:55px;"></div>
                    <div style="font-size:10pt; font-weight:bold;">${user?.fullname || user?.username || ''}</div>
                </div>
                <div style="width:50%; text-align:center;">
                    <div style="font-size:9pt; font-style:italic;">TP. Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}</div>
                    <div style="font-size:9.5pt; font-weight:bold; text-transform:uppercase; margin-top:2px;">${hsVangData?.chuc_vu_ky || siHsVang.chucVuKyUpper}</div>
                    <div style="font-size:8.5pt; font-style:italic; margin-top:2px;">(Ký và ghi rõ họ tên)</div>
                    <div style="height:55px;"></div>
                    <div style="font-size:10pt; font-weight:bold;">${hsVangData?.nguoi_phu_trach || siHsVang.nguoiKy}</div>
                </div>
            </div>
            <script>window.onload=function(){setTimeout(window.print,400);};</script>
        </body></html>`;

        const w = window.open('', '_blank');
        if (!w) return alert('Trình duyệt chặn popup! Vui lòng cho phép mở popup để in.');
        w.document.write(html);
        w.document.close();
    };

    const exportHsVangExcel = () => {
        const hasAn = hsVangLoai === 'all' || hsVangLoai === 'an';
        const hasNgu = hsVangLoai === 'all' || hsVangLoai === 'ngu';
        const totalToExport = (hasAn ? dsHsVangAn.length : 0) + (hasNgu ? dsHsVangNgu.length : 0);

        if (totalToExport === 0) {
            return alert('Không có dữ liệu học sinh vắng / phép để xuất Excel!');
        }
        const wb = XLSX.utils.book_new();
        const siHsVangEx = resolveSchoolInfo(systemStatus, hsVangDate);
        const schoolHeaderHsVang = `${hsVangData?.ten_truong || siHsVangEx.tenTruongUpper} - BÁN TRÚ`;

        if (hasAn) {
            const wsDataAn = [
                [schoolHeaderHsVang],
                [`DANH SÁCH HỌC SINH VẮNG / NGHỈ PHÉP - CA ĂN TRƯA (NGÀY ${hsVangDate})`],
                [`Lớp: ${hsVangLop || 'Tất cả'} | Phòng: ${hsVangPhong || 'Tất cả'} | Trạng thái: ${hsVangStatus === 'vang' ? 'Chỉ vắng' : (hsVangStatus === 'phep' ? 'Chỉ phép' : 'Tất cả')}`],
                [],
                ['STT', 'Mã BT', 'Họ và tên', 'Giới tính', 'Lớp', 'Phòng ăn', 'Trạng thái', 'Ghi chú']
            ];
            dsHsVangAn.forEach((s, idx) => {
                wsDataAn.push([
                    idx + 1,
                    s.id,
                    s.ho_ten,
                    s.gioi_tinh === 0 ? 'Nam' : 'Nữ',
                    s.lop,
                    s.ma_phong_an_id || '',
                    s.diem_danh_an === 1 ? 'Vắng ăn' : (s.diem_danh_an === 2 ? 'Phép ăn' : ''),
                    s.ghi_chu || ''
                ]);
            });
            wsDataAn.push([]);
            wsDataAn.push([
                'TỔNG CỘNG CA ĂN:', '', '', '', '',
                `${dsHsVangAn.length} HS`,
                `Vắng: ${hsVangStats.vangAn} | Phép: ${hsVangStats.phepAn}`,
                ''
            ]);
            const wsAn = XLSX.utils.aoa_to_sheet(wsDataAn);
            XLSX.utils.book_append_sheet(wb, wsAn, 'Vang_An_Trua');
        }

        if (hasNgu) {
            const wsDataNgu = [
                [schoolHeaderHsVang],
                [`DANH SÁCH HỌC SINH VẮNG / NGHỈ PHÉP - CA NGỦ TRƯA (NGÀY ${hsVangDate})`],
                [`Lớp: ${hsVangLop || 'Tất cả'} | Phòng: ${hsVangPhong || 'Tất cả'} | Trạng thái: ${hsVangStatus === 'vang' ? 'Chỉ vắng' : (hsVangStatus === 'phep' ? 'Chỉ phép' : 'Tất cả')}`],
                [],
                ['STT', 'Mã BT', 'Họ và tên', 'Giới tính', 'Lớp', 'Phòng ngủ', 'Trạng thái', 'Ghi chú']
            ];
            dsHsVangNgu.forEach((s, idx) => {
                wsDataNgu.push([
                    idx + 1,
                    s.id,
                    s.ho_ten,
                    s.gioi_tinh === 0 ? 'Nam' : 'Nữ',
                    s.lop,
                    s.ma_phong_ngu_id || '',
                    s.diem_danh_ngu === 1 ? 'Vắng ngủ' : (s.diem_danh_ngu === 2 ? 'Phép ngủ' : ''),
                    s.ghi_chu || ''
                ]);
            });
            wsDataNgu.push([]);
            wsDataNgu.push([
                'TỔNG CỘNG CA NGỦ:', '', '', '', '',
                `${dsHsVangNgu.length} HS`,
                `Vắng: ${hsVangStats.vangNgu} | Phép: ${hsVangStats.phepNgu}`,
                ''
            ]);
            const wsNgu = XLSX.utils.aoa_to_sheet(wsDataNgu);
            XLSX.utils.book_append_sheet(wb, wsNgu, 'Vang_Ngu_Trua');
        }

        XLSX.writeFile(wb, `DS_HS_Vang_${hsVangLoai}_${hsVangDate}.xlsx`);
    };

    // ── Xử lý Báo cáo Suất ăn hàng tháng cho bên cung cấp ──
    const fetchSuatAnData = async (m, y, tu, den) => {
        const targetMonth = m !== undefined ? m : suatAnMonth;
        const targetYear = y !== undefined ? y : suatAnYear;
        const targetTu = tu !== undefined ? tu : suatAnTuNgay;
        const targetDen = den !== undefined ? den : suatAnDenNgay;

        setSuatAnLoading(true);
        try {
            let url = `/api/baocao/suat-an-thang/?thang=${targetMonth}&nam=${targetYear}`;
            if (targetTu) url += `&tu_ngay=${targetTu}`;
            if (targetDen) url += `&den_ngay=${targetDen}`;
            const res = await api.get(url);
            if (res.data?.ok) {
                const d = res.data;
                setSuatAnData(d);
                setSuatAnRows((d.days || []).map(r => ({
                    ...r,
                    sl_suat_an: r.sl_suat_an,
                    hs_phep: r.hs_phep,
                    ghi_chu: r.ghi_chu || ''
                })));
                const siSa = resolveSchoolInfo(systemStatus, (targetDen || targetTu) ? { tu_ngay: targetTu, den_ngay: targetDen } : { nam: targetYear, thang: targetMonth });
                if (d.nguoi_lap_bang) setSuatAnNguoiLap(d.nguoi_lap_bang);
                if (d.dai_dien_cong_ty) setSuatAnDaiDienCT(d.dai_dien_cong_ty);
                setSuatAnGiamDoc(d.giam_doc || siSa.nguoiKy);
                setSuatAnChucVuKy(d.chuc_vu_ky || siSa.chucVuKyUpper);
                if (d.dia_danh) setSuatAnDiaDanh(d.dia_danh);
                if (d.so_gd) setSuatAnSoGD(d.so_gd);
                if (d.ten_truong) {
                    const fullTen = (d.ten_truong.includes('TRƯỜNG') || d.ten_truong.includes('TRUNG TÂM'))
                        ? d.ten_truong
                        : `TRƯỜNG THPT ${d.ten_truong}`;
                    setSuatAnTenTruong(fullTen);
                } else {
                    setSuatAnTenTruong(siSa.tenTruongUpper);
                }
                if (d.bo_phan) setSuatAnBoPhan(d.bo_phan);
            } else {
                alert('Lỗi tải dữ liệu: ' + (res.data?.error || ''));
            }
        } catch (err) {
            console.error('Error fetching suat-an:', err);
            alert('Lỗi khi tải dữ liệu suất ăn: ' + err.message);
        } finally {
            setSuatAnLoading(false);
        }
    };

    const openSuatAnModal = async (m, y) => {
        const targetMonth = m !== undefined ? m : suatAnMonth;
        const targetYear = y !== undefined ? y : suatAnYear;
        const def = getDefaultSuatAnRange(targetMonth, targetYear);
        setSuatAnMonth(targetMonth);
        setSuatAnYear(targetYear);
        setSuatAnTuNgay(def.startStr);
        setSuatAnDenNgay(def.endStr);
        setShowSuatAnModal(true);
        await fetchSuatAnData(targetMonth, targetYear, def.startStr, def.endStr);
    };

    const handleSuatAnMonthChange = (m, y) => {
        const def = getDefaultSuatAnRange(m, y);
        setSuatAnMonth(m);
        setSuatAnYear(y);
        setSuatAnTuNgay(def.startStr);
        setSuatAnDenNgay(def.endStr);
        fetchSuatAnData(m, y, def.startStr, def.endStr);
    };

    const handleResetSuatAnFullMonth = () => {
        const def = getDefaultSuatAnRange(suatAnMonth, suatAnYear);
        setSuatAnTuNgay(def.startStr);
        setSuatAnDenNgay(def.endStr);
        fetchSuatAnData(suatAnMonth, suatAnYear, def.startStr, def.endStr);
    };

    const handleSuatAnRowChange = (index, field, value) => {
        if (field !== 'ghi_chu') return; // Số suất ăn và HS phép lấy từ CSDL điểm danh, không cho sửa
        setSuatAnRows(prev => {
            const next = [...prev];
            next[index] = { ...next[index], [field]: value };
            return next;
        });
    };

    const exportSuatAnPDF = () => {
        if (!suatAnRows || suatAnRows.length === 0) return alert('Không có dữ liệu để in!');
        const pM = p2(suatAnMonth);
        const title = `TỔNG HỢP SỐ LƯỢNG SUẤT ĂN HÀNG NGÀY THÁNG ${pM}/${suatAnYear}`;
        const subTitle = (suatAnTuNgay && suatAnDenNgay)
            ? `(Từ ngày ${formatDateDMY(suatAnTuNgay)} đến ngày ${formatDateDMY(suatAnDenNgay)})`
            : '';

        let sumSuatAn = 0;
        let sumPhep = 0;

        const tbodyHtml = suatAnRows.map(r => {
            const sa = Number(r.sl_suat_an) || 0;
            const hp = Number(r.hs_phep) || 0;
            sumSuatAn += sa;
            sumPhep += hp;
            return `
            <tr>
              <td class="tc">${r.stt}</td>
              <td class="tc">${r.ngay_format || r.ngay}</td>
              <td class="tc" style="font-weight:600;">${sa > 0 ? sa.toLocaleString('vi-VN') : ''}</td>
              <td class="tc">${hp > 0 ? hp.toLocaleString('vi-VN') : (hp === 0 ? '0' : '')}</td>
              <td>${r.ghi_chu || ''}</td>
            </tr>`;
        }).join('');

        const siSaPdf = resolveSchoolInfo(systemStatus, (suatAnDenNgay || suatAnTuNgay) ? { tu_ngay: suatAnTuNgay, den_ngay: suatAnDenNgay } : { nam: suatAnYear, thang: suatAnMonth });
        const todayStr = suatAnNgayKy || `${suatAnDiaDanh || 'Thành phố Hồ Chí Minh'}, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;

        const htmlPage = `
        <div class="page">
          <table style="width:100%; border:none; margin-bottom:12px;">
            <tr>
              <td style="width:48%; text-align:center; vertical-align:top; border:none; padding:0;">
                <div style="font-size:9.5pt; text-transform:uppercase; letter-spacing:0.2px;">${suatAnSoGD || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH'}</div>
                <div style="font-size:10.5pt; font-weight:bold; text-transform:uppercase; margin-top:2px;">${suatAnTenTruong || siSaPdf.tenTruongUpper}</div>
                <div style="font-size:10pt; font-weight:bold; text-transform:uppercase; margin-top:2px;">${suatAnBoPhan || 'BỘ PHẬN BÁN TRÚ'}</div>
                <div style="border-top:1px solid #000; width:75px; margin:4px auto 0;"></div>
              </td>
              <td style="width:52%; text-align:center; vertical-align:top; border:none; padding:0;">
                <div style="font-size:10pt; font-weight:bold; text-transform:uppercase;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                <div style="font-size:10.5pt; font-weight:bold; margin-top:2px;">Độc lập - Tự do - Hạnh phúc</div>
                <div style="border-top:1px solid #000; width:125px; margin:4px auto 0;"></div>
              </td>
            </tr>
          </table>

          <div style="text-align:center; margin: 20px 0 14px 0;">
            <h1 style="font-size:15pt; font-weight:bold; text-transform:uppercase; letter-spacing:0.5px; margin:0;">
              ${title}
            </h1>
            ${subTitle ? `<div style="font-size:10.5pt; font-style:italic; margin-top:4px;">${subTitle}</div>` : ''}
          </div>

          <table class="dt-suat-an">
            <thead>
              <tr>
                <th style="width: 50px;">STT</th>
                <th style="width: 130px;">NGÀY THÁNG</th>
                <th style="width: 140px;">SL SUẤT ĂN</th>
                <th style="width: 180px;">HỌC SINH VẮNG (PHÉP)</th>
                <th>GHI CHÚ</th>
              </tr>
            </thead>
            <tbody>
              ${tbodyHtml}
              <tr style="font-weight:bold; background:#fafafa;">
                <td colspan="2" style="text-align:center; font-weight:bold; text-transform:uppercase;">TỔNG CỘNG</td>
                <td class="tc" style="font-weight:bold; font-size:11pt;">${sumSuatAn.toLocaleString('vi-VN')}</td>
                <td class="tc" style="font-weight:bold; font-size:11pt;">${sumPhep.toLocaleString('vi-VN')}</td>
                <td></td>
              </tr>
            </tbody>
          </table>

          <div style="margin-top: 25px; page-break-inside: avoid;">
            <div style="text-align: right; font-style: italic; font-size: 10.5pt; margin-bottom: 8px; padding-right: 15px;">
              ${todayStr}
            </div>
            <table style="width: 100%; border: none; text-align: center;">
              <tr>
                <td style="width: 33.33%; vertical-align: top; border: none; padding: 0;">
                  <div style="font-weight: bold; font-size: 10.5pt;">Người lập bảng</div>
                  <div style="font-size: 9.5pt; font-style: italic; color: #444;">(Ký, ghi rõ họ tên)</div>
                  <div style="height: 75px;"></div>
                  <div style="font-weight: bold; font-size: 11pt;">${suatAnNguoiLap || 'Mai Quỳnh Châu'}</div>
                </td>
                <td style="width: 33.33%; vertical-align: top; border: none; padding: 0;">
                  <div style="font-weight: bold; font-size: 10.5pt; text-transform: uppercase;">ĐẠI DIỆN CÔNG TY</div>
                  <div style="font-size: 9.5pt; font-style: italic; color: #444;">(Ký, đóng dấu, ghi rõ họ tên)</div>
                  <div style="height: 75px;"></div>
                  <div style="font-weight: bold; font-size: 11pt;">${suatAnDaiDienCT || 'Lê Thị Ngọc Bích'}</div>
                </td>
                <td style="width: 33.33%; vertical-align: top; border: none; padding: 0;">
                  <div style="font-weight: bold; font-size: 10.5pt; text-transform: uppercase;">${suatAnChucVuKy || siSaPdf.chucVuKyUpper}</div>
                  <div style="font-size: 9.5pt; font-style: italic; color: #444;">(Ký, đóng dấu, ghi rõ họ tên)</div>
                  <div style="height: 75px;"></div>
                  <div style="font-weight: bold; font-size: 11pt;">${suatAnGiamDoc || siSaPdf.nguoiKy}</div>
                </td>
              </tr>
            </table>
          </div>
        </div>`;

        const css = `
        * { margin:0; padding:0; box-sizing:border-box; }
        body { font-family:'Times New Roman',Times,serif; font-size:11pt; color:#000; background:#fff; padding: 20px; }
        .tc { text-align:center; } .tr { text-align:right; }
        .dt-suat-an { width:100%; border-collapse:collapse; margin-top: 10px; margin-bottom: 15px; border: 1px solid #000; }
        .dt-suat-an th, .dt-suat-an td { border: 1px solid #000; padding: 8px 6px; vertical-align: middle; }
        .dt-suat-an th { text-align: center; background: #ececec; font-weight: bold; text-transform: uppercase; font-size: 10pt; }
        @page { size: A4 portrait; margin: 15mm 15mm 15mm 15mm; }
        @media print {
          body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .dt-suat-an th { background: #ececec !important; }
        }`;

        const w = window.open('', '_blank');
        if (!w) return alert('Trình duyệt chặn popup! Vui lòng cho phép mở popup để in.');
        w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>${title}</title><style>${css}</style></head><body>${htmlPage}<script>window.onload=function(){setTimeout(window.print,400);}</script></body></html>`);
        w.document.close();
    };

    const exportSuatAnExcel = () => {
        if (!suatAnRows || suatAnRows.length === 0) return alert('Không có dữ liệu để xuất!');
        const pM = p2(suatAnMonth);
        const title = `TỔNG HỢP SỐ LƯỢNG SUẤT ĂN HÀNG NGÀY THÁNG ${pM}/${suatAnYear}`;
        const subTitle = (suatAnTuNgay && suatAnDenNgay)
            ? `(Từ ngày ${formatDateDMY(suatAnTuNgay)} đến ngày ${formatDateDMY(suatAnDenNgay)})`
            : '';

        const siSaEx = resolveSchoolInfo(systemStatus, (suatAnDenNgay || suatAnTuNgay) ? { tu_ngay: suatAnTuNgay, den_ngay: suatAnDenNgay } : { nam: suatAnYear, thang: suatAnMonth });
        const aoa = [
            [suatAnSoGD || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH', '', '', 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'],
            [suatAnTenTruong || siSaEx.tenTruongUpper, '', '', 'Độc lập - Tự do - Hạnh phúc'],
            [suatAnBoPhan || 'BỘ PHẬN BÁN TRÚ', '', '', ''],
            ['', '', '', ''],
            [title, '', '', '', ''],
        ];

        if (subTitle) {
            aoa.push([subTitle, '', '', '', '']);
        }
        aoa.push(['', '', '', '', '']);
        aoa.push(['STT', 'NGÀY THÁNG', 'SL SUẤT ĂN', 'HỌC SINH VẮNG (PHÉP)', 'GHI CHÚ']);

        let sumSuatAn = 0;
        let sumPhep = 0;

        suatAnRows.forEach(r => {
            const sa = Number(r.sl_suat_an) || 0;
            const hp = Number(r.hs_phep) || 0;
            sumSuatAn += sa;
            sumPhep += hp;
            aoa.push([
                r.stt,
                r.ngay_format || r.ngay,
                sa,
                hp,
                r.ghi_chu || ''
            ]);
        });

        // Summary row
        aoa.push(['', 'TỔNG CỘNG', sumSuatAn, sumPhep, '']);
        aoa.push(['', '', '', '', '']);

        const dateLine = suatAnNgayKy || `${suatAnDiaDanh || 'Thành phố Hồ Chí Minh'}, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;
        aoa.push(['', '', '', dateLine, '']);
        aoa.push(['Người lập bảng', '', 'ĐẠI DIỆN CÔNG TY', '', suatAnChucVuKy || siSaEx.chucVuKyUpper]);
        aoa.push(['(Ký, ghi rõ họ tên)', '', '(Ký, đóng dấu, ghi rõ họ tên)', '', '(Ký, đóng dấu, ghi rõ họ tên)']);
        aoa.push(['', '', '', '', '']);
        aoa.push(['', '', '', '', '']);
        aoa.push(['', '', '', '', '']);
        aoa.push([suatAnNguoiLap || 'Mai Quỳnh Châu', '', suatAnDaiDienCT || 'Lê Thị Ngọc Bích', '', suatAnGiamDoc || siSaEx.nguoiKy]);

        const ws = XLSX.utils.aoa_to_sheet(aoa);

        // Merge tiêu đề & Quốc hiệu
        ws['!merges'] = [
            { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
            { s: { r: 0, c: 3 }, e: { r: 0, c: 4 } },
            { s: { r: 1, c: 0 }, e: { r: 1, c: 2 } },
            { s: { r: 1, c: 3 }, e: { r: 1, c: 4 } },
            { s: { r: 2, c: 0 }, e: { r: 2, c: 2 } },
            { s: { r: 4, c: 0 }, e: { r: 4, c: 4 } }, // Tiêu đề
        ];
        if (subTitle) {
            ws['!merges'].push({ s: { r: 5, c: 0 }, e: { r: 5, c: 4 } });
        }

        ws['!cols'] = [
            { wch: 8 },
            { wch: 18 },
            { wch: 16 },
            { wch: 25 },
            { wch: 25 },
        ];

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, `Suat_An_T${pM}_${suatAnYear}`);
        XLSX.writeFile(wb, `Bao_Cao_Suat_An_Thang_${pM}_${suatAnYear}.xlsx`);
    };

    if (user?.role === 'giao_vien' || user?.is_giao_vien) {
        return (
            <div style={{ padding: '60px', textAlign: 'center' }}>
                <i className="fas fa-lock" style={{ fontSize: '3rem', color: '#ef4444', marginBottom: 16, display: 'block' }}></i>
                <h2 style={{ color: '#1a202c', marginBottom: 8 }}>Không có quyền truy cập</h2>
                <p style={{ color: '#64748b' }}>Giáo viên trực không có quyền xem thống kê & báo cáo.</p>
                <Link to="/" className="btn btn-primary" style={{ marginTop: 16 }}>Về Dashboard</Link>
            </div>
        );
    }

    return (
        <>
            <div className="page-header">
                <div className="page-header-left">
                    <div className="breadcrumb">
                        <Link to="/">Dashboard</Link>
                        <span className="breadcrumb-sep"><i className="fas fa-chevron-right"></i></span>
                        <span>Thống kê &amp; Báo cáo</span>
                    </div>
                    <h2><i className="fas fa-chart-bar" style={{ color: 'var(--primary)', marginRight: 8 }}></i>Thống kê &amp; Báo cáo</h2>
                    <p>Báo cáo chuyên cần học sinh và thống kê công trực giáo viên theo thời gian thực tế.</p>
                </div>
            </div>

            {/* MAIN TABS */}
            <div className="bc-main-tabs">
                <button className={`bc-main-tab${activeTab === 'panel-hs' ? ' active' : ''}`} onClick={() => setActiveTab('panel-hs')}>
                    <i className="fas fa-users"></i> Thống kê Học sinh
                </button>
                <button className={`bc-main-tab${activeTab === 'panel-siso-thang' ? ' active' : ''}`} onClick={() => setActiveTab('panel-siso-thang')}>
                    <i className="fas fa-user-graduate"></i> Sĩ số HS từng tháng
                </button>
                {canExportGV && (
                <button className={`bc-main-tab${activeTab === 'panel-gv' ? ' active' : ''}`} onClick={() => setActiveTab('panel-gv')}>
                    <i className="fas fa-chalkboard-teacher"></i> Thống kê Trực Giáo viên
                </button>
                )}
                {canAccessTaiChinh && (
                <button className={`bc-main-tab${activeTab === 'panel-taichinh' ? ' active' : ''}`} onClick={() => { setActiveTab('panel-taichinh'); if (tcData.length === 0) fetchTaiChinh(tcDotSelected, tcLopSelected); }}>
                    <i className="fas fa-file-invoice-dollar"></i> Sổ Thu Tiền &amp; Khóa Kỳ
                </button>
                )}
            </div>

            {/* PANEL SĨ SỐ HỌC SINH TỪNG THÁNG (TÍNH VÀO NGÀY CUỐI THÁNG) */}
            {activeTab === 'panel-siso-thang' && (
                <ThongKeSiSoThangPanel user={user} />
            )}

            {/* PANEL HỌC SINH */}
            {activeTab === 'panel-hs' && (
                <div className="bc-main-panel active">
                    {/* Filter bar */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#f8fafc', padding: '6px 12px', borderRadius: 8, border: '1.5px solid #e2e8f0', flexWrap: 'wrap' }}>
                            <label style={{ fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: 5 }}>
                                <i className="fas fa-calendar-alt" style={{ color: '#0ea5e9' }}></i> Từ ngày:
                            </label>
                            <input
                                type="date"
                                value={tuNgayHS}
                                onChange={e => setTuNgayHS(e.target.value)}
                                style={{ padding: '5px 8px', borderRadius: 6, border: '1.5px solid #cbd5e1', fontFamily: 'inherit', fontWeight: 600, fontSize: '0.85rem' }}
                            />
                            <label style={{ fontWeight: 600, color: '#334155', marginLeft: 4 }}>
                                Đến ngày:
                            </label>
                            <input
                                type="date"
                                value={denNgayHS}
                                onChange={e => setDenNgayHS(e.target.value)}
                                style={{ padding: '5px 8px', borderRadius: 6, border: '1.5px solid #cbd5e1', fontFamily: 'inherit', fontWeight: 600, fontSize: '0.85rem' }}
                            />
                            <span style={{ fontSize: '0.8rem', color: '#0284c7', background: '#e0f2fe', padding: '3px 8px', borderRadius: 5, fontWeight: 700 }}>
                                {tuNgayHS && denNgayHS ? `${tuNgayHS.split('-').reverse().join('/')} – ${denNgayHS.split('-').reverse().join('/')}` : ''}
                            </span>
                            <div style={{ display: 'inline-flex', gap: 4, marginLeft: 4 }}>
                                <button className="btn btn-outline btn-sm" style={{ padding: '3px 8px', fontSize: '0.78rem', borderRadius: 5 }} onClick={() => handleQuickSetHS('hom_nay')} title="Xem hôm nay">Hôm nay</button>
                                <button className="btn btn-outline btn-sm" style={{ padding: '3px 8px', fontSize: '0.78rem', borderRadius: 5 }} onClick={() => handleQuickSetHS('tuan_nay')} title="Xem tuần này">Tuần này</button>
                                <button className="btn btn-outline btn-sm" style={{ padding: '3px 8px', fontSize: '0.78rem', borderRadius: 5 }} onClick={() => handleQuickSetHS('thang_nay')} title="Xem cả tháng này">Tháng này</button>
                                <button className="btn btn-outline btn-sm" style={{ padding: '3px 8px', fontSize: '0.78rem', borderRadius: 5 }} onClick={() => handleQuickSetHS('khai_giang_den_nay')} title="Từ khai giảng đến nay">Kỳ hiện tại</button>
                            </div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 6, borderLeft: '1px solid #cbd5e1', paddingLeft: 8 }}>
                                <span style={{ fontSize: '0.76rem', color: '#64748b' }}>hoặc tháng:</span>
                                <input
                                    type="month"
                                    value={monthHS}
                                    onChange={e => handleMonthHSChange(e.target.value)}
                                    title="Chọn nhanh cả tháng"
                                    style={{ padding: '3px 6px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.78rem', fontFamily: 'inherit', background: '#fff' }}
                                />
                            </div>
                        </div>
                        {canExportHS && (
                        <div style={{ marginLeft: 'auto', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <button
                                className="btn btn-primary btn-sm"
                                style={{ background: '#2563eb', borderColor: '#2563eb', fontWeight: 700, fontSize: '0.82rem', padding: '6px 11px', borderRadius: 8, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6, boxShadow: '0 1px 2px rgba(37,99,235,0.2)' }}
                                onClick={() => setActiveTab('panel-siso-thang')}
                                title="Bảng thống kê số học sinh bán trú từng tháng (tính vào ngày cuối tháng)"
                            >
                                <i className="fas fa-user-graduate"></i> Sĩ số từng tháng
                            </button>
                            <button
                                className="btn btn-primary btn-sm"
                                style={{ background: '#ea580c', borderColor: '#ea580c', fontWeight: 600, fontSize: '0.82rem', padding: '6px 11px', borderRadius: 8, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6, boxShadow: '0 1px 2px rgba(234,88,12,0.15)' }}
                                onClick={() => openSuatAnModal()}
                                title="Báo cáo Suất ăn Nhà cung cấp"
                            >
                                <i className="fas fa-utensils"></i> Suất ăn NCC
                            </button>
                            <button
                                className="btn btn-primary btn-sm"
                                style={{ background: '#e11d48', borderColor: '#e11d48', fontWeight: 600, fontSize: '0.82rem', padding: '6px 11px', borderRadius: 8, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6, boxShadow: '0 1px 2px rgba(225,29,72,0.15)' }}
                                onClick={() => openHsVangModal('all')}
                                title="In danh sách học sinh vắng / phép theo ngày"
                            >
                                <i className="fas fa-user-times"></i> HS Vắng / Phép
                            </button>
                            <button
                                className="btn btn-primary btn-sm"
                                style={{ background: '#10b981', borderColor: '#10b981', fontWeight: 600, fontSize: '0.82rem', padding: '6px 11px', borderRadius: 8, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6, boxShadow: '0 1px 2px rgba(16,185,129,0.15)' }}
                                onClick={openTongHopLopModal}
                                title="Xuất bảng tổng hợp chuyên cần & thu tiền theo lớp"
                            >
                                <i className="fas fa-table"></i> Tổng hợp theo Lớp
                            </button>
                            <div className="bc-dropdown">
                                <button
                                    className="btn btn-primary btn-sm"
                                    style={{ background: '#0ea5e9', borderColor: '#0ea5e9', fontWeight: 600, fontSize: '0.82rem', padding: '6px 11px', borderRadius: 8, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5, boxShadow: '0 1px 2px rgba(14,165,233,0.15)' }}
                                    title="Menu báo cáo & in ấn Điểm danh Ăn"
                                >
                                    <i className="fas fa-utensils"></i> Điểm danh Ăn <i className="fas fa-chevron-down" style={{ fontSize: '0.7rem', marginLeft: 2, opacity: 0.85 }}></i>
                                </button>
                                <div className="bc-dropdown-content">
                                    <button onClick={() => openSuatAnModal()}><i className="fas fa-truck-loading" style={{ color: '#ea580c' }}></i> Báo cáo suất ăn NCC (tháng)</button>
                                    <button onClick={openExportAnModal}><i className="fas fa-file-pdf" style={{ color: '#0ea5e9' }}></i> In DS chính thức</button>
                                    <button onClick={() => { setSpecialLoai('an'); setSpecialDate(today); setShowSpecialModal(true); }}><i className="fas fa-print" style={{ color: '#f59e0b' }}></i> In ngày đặc biệt</button>
                                    <button onClick={() => openHsVangModal('an')}><i className="fas fa-user-times" style={{ color: '#e11d48' }}></i> In HS vắng ăn theo ngày</button>
                                </div>
                            </div>
                            <div className="bc-dropdown">
                                <button
                                    className="btn btn-primary btn-sm"
                                    style={{ background: '#6366f1', borderColor: '#6366f1', fontWeight: 600, fontSize: '0.82rem', padding: '6px 11px', borderRadius: 8, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5, boxShadow: '0 1px 2px rgba(99,102,241,0.15)' }}
                                    title="Menu báo cáo & in ấn Điểm danh Ngủ"
                                >
                                    <i className="fas fa-bed"></i> Điểm danh Ngủ <i className="fas fa-chevron-down" style={{ fontSize: '0.7rem', marginLeft: 2, opacity: 0.85 }}></i>
                                </button>
                                <div className="bc-dropdown-content">
                                    <button onClick={openExportNguModal}><i className="fas fa-file-pdf" style={{ color: '#6366f1' }}></i> In DS chính thức</button>
                                    <button onClick={() => { setSpecialLoai('ngu'); setSpecialDate(today); setShowSpecialModal(true); }}><i className="fas fa-print" style={{ color: '#6c5ce7' }}></i> In ngày đặc biệt</button>
                                    <button onClick={() => openHsVangModal('ngu')}><i className="fas fa-user-times" style={{ color: '#e11d48' }}></i> In HS vắng ngủ theo ngày</button>
                                </div>
                            </div>
                        </div>
                        )}
                    </div>

                    <div className="bc-filter-row">
                        <div className="bc-filter-item">
                            <label><i className="fas fa-chalkboard"></i> Lớp:</label>
                            <select value={lopFilter} onChange={e => setLopFilter(e.target.value)}>
                                <option value="">Tất cả</option>
                                {lopList.map(l => <option key={l} value={l}>{l}</option>)}
                            </select>
                        </div>
                        {lopList.length > 0 && !lopFilter && (
                            <div style={{
                                display: 'inline-flex', alignItems: 'flex-start', gap: 6,
                                background: '#f0f9ff', border: '1.5px solid #7dd3fc', borderRadius: 8,
                                padding: '5px 12px', fontSize: '0.82rem', color: '#0369a1', fontWeight: 600,
                                flexWrap: 'wrap', maxWidth: '100%'
                            }}>
                                <i className="fas fa-school" style={{ marginTop: 2, color: '#0284c7' }}></i>
                                <span>
                                    <span style={{ opacity: 0.75, fontWeight: 500 }}>Đang hiện </span>
                                    <strong>{lopList.length} lớp</strong>
                                    <span style={{ marginLeft: 6, fontWeight: 400, fontSize: '0.78rem', color: '#0369a1' }}>
                                        ({formatLopList(lopList)})
                                    </span>
                                </span>
                            </div>
                        )}
                        {lopFilter && (
                            <div style={{
                                display: 'inline-flex', alignItems: 'center', gap: 6,
                                background: '#fef3c7', border: '1.5px solid #fbbf24', borderRadius: 8,
                                padding: '5px 12px', fontSize: '0.82rem', color: '#92400e', fontWeight: 600
                            }}>
                                <i className="fas fa-filter"></i>
                                Đang lọc lớp: <strong style={{ marginLeft: 4 }}>{lopFilter}</strong>
                                <button onClick={() => setLopFilter('')} style={{
                                    marginLeft: 6, background: 'none', border: 'none', cursor: 'pointer',
                                    color: '#b45309', fontSize: '0.75rem', padding: '0 2px', lineHeight: 1
                                }} title="Bỏ lọc">
                                    <i className="fas fa-times-circle"></i>
                                </button>
                            </div>
                        )}
                        {loadingHS && <span style={{ color: 'var(--primary)' }}><i className="fas fa-spinner fa-spin"></i> Đang tải...</span>}
                    </div>

                    {/* Cảnh báo chưa chốt điểm danh */}
                    {hsChuaChotError && (
                        <div style={{ background: '#fef2f2', border: '1.5px solid #fecaca', borderRadius: 12, padding: '14px 18px', marginBottom: 16, color: '#991b1b' }}>
                            <div style={{ fontWeight: 800, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                                <i className="fas fa-lock" style={{ color: '#dc2626' }}></i>
                                <span>CHƯA CHỐT ĐIỂM DANH ĐẦY ĐỦ (HỆ THỐNG TỰ CHỐT TÍNH LÀ CHƯA CHỐT)</span>
                            </div>
                            <div style={{ fontSize: '0.85rem', whiteSpace: 'pre-line', lineHeight: 1.55, color: '#7f1d1d' }}>
                                {hsChuaChotError}
                            </div>
                            <div style={{ marginTop: 10 }}>
                                <Link to="/giam-sat-chot" className="btn btn-outline btn-sm" style={{ background: '#fff', borderColor: '#fca5a5', color: '#b91c1c', fontWeight: 700 }}>
                                    <i className="fas fa-tasks"></i> Mở trang Giám sát &amp; Xác nhận chốt điểm danh
                                </Link>
                            </div>
                        </div>
                    )}

                    {/* Stat cards */}
                    <div className="bc-metrics-grid">
                        <div className="stat-card blue"><div className="stat-card-icon"><i className="fas fa-users"></i></div><div className="stat-card-info"><p>Tổng HS</p><h3>{totalHS}</h3><small></small></div></div>
                        <div className="stat-card green"><div className="stat-card-icon"><i className="fas fa-check-circle"></i></div><div className="stat-card-info"><p>HS có đi</p><h3>{comAn}</h3></div></div>
                        <div className="stat-card red"><div className="stat-card-icon"><i className="fas fa-times-circle"></i></div><div className="stat-card-info"><p>HS có vắng</p><h3>{vang}</h3></div></div>
                        <div className="stat-card yellow"><div className="stat-card-icon"><i className="fas fa-file-alt"></i></div><div className="stat-card-info"><p>HS có phép</p><h3>{phep}</h3></div></div>
                    </div>

                    {/* Khối cards */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 16 }}>
                        {khoiStats.map(({ k, t, va, vn, p }) => {
                            return (
                                <div key={k} className="bc-khoi-card" style={{ margin: 0 }}>
                                    <div className={`bc-khoi-header k${k}`}><i className="fas fa-school"></i> KHỐI {k}</div>
                                    <div className="bc-khoi-body" style={{ padding: '8px 12px' }}>
                                        <div className="bc-khoi-stat"><span className="bc-khoi-stat-label">Tổng HS</span><span className="bc-khoi-stat-value">{t}</span></div>
                                        <div className="bc-khoi-stat"><span className="bc-khoi-stat-label">Tổng lượt vắng (Ăn/Ngủ)</span><span className="bc-khoi-stat-value">{va} / {vn}</span></div>
                                        <div className="bc-khoi-stat"><span className="bc-khoi-stat-label">Lượt phép</span><span className="bc-khoi-stat-value">{p}</span></div>
                                    </div>
                                </div>
                            );
                        })}
                        {khoiStats.length === 0 && <div className="bc-empty"><i className="fas fa-inbox"></i> Chưa có dữ liệu điểm danh trong khoảng ngày này</div>}
                    </div>

                    {/* Bảng chi tiết HS */}
                    <div className="bc-detail-section" style={{ marginTop: 18 }}>
                        <div className="bc-detail-header">
                            <h3><i className="fas fa-list-alt"></i> Tổng hợp chuyên cần từng học sinh ({tuNgayHS && denNgayHS ? `Từ ${tuNgayHS.split('-').reverse().join('/')} đến ${denNgayHS.split('-').reverse().join('/')}` : `Tháng ${monthHS.split('-')[1]}/${monthHS.split('-')[0]}`})</h3>
                            {canExportHS && (
                                <div className="bc-export-btns">
                                    <button className="btn btn-success btn-sm" onClick={exportHsExcel}><i className="fas fa-file-excel"></i> Xuất Excel</button>
                                </div>
                            )}
                        </div>
                        <div style={{ overflowX: 'auto' }}>
                            <table className="data-table" id="bc-detail-table">
                                <thead>
                                    <tr>
                                        <th rowSpan={2}>#</th><th rowSpan={2}>Họ tên</th><th rowSpan={2}>Lớp</th>
                                        <th colSpan={3} style={{ textAlign: 'center', background: '#fdf8f6' }}>Ca Ăn</th>
                                        <th colSpan={3} style={{ textAlign: 'center', background: '#f8f9fa' }}>Ca Ngủ</th>
                                    </tr>
                                    <tr>
                                        <th style={{ background: '#fdf8f6' }}>Có mặt</th><th style={{ background: '#fdf8f6' }}>Vắng</th><th style={{ background: '#fdf8f6' }}>Phép</th>
                                        <th style={{ background: '#f8f9fa' }}>Có mặt</th><th style={{ background: '#f8f9fa' }}>Vắng</th><th style={{ background: '#f8f9fa' }}>Phép</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {hsData.slice(hsPage * HS_PER_PAGE, (hsPage + 1) * HS_PER_PAGE).map((h, i) => (
                                        <tr key={h.id}>
                                            <td>{hsPage * HS_PER_PAGE + i + 1}</td><td><b>{h.ho_ten}</b></td><td>{h.lop}</td>
                                            <td>{h.so_ngay_co_mat_an}</td>
                                            <td><span className={h.so_ngay_vang_an > 0 ? 'badge badge-danger' : ''}>{h.so_ngay_vang_an || '0'}</span></td>
                                            <td>{h.so_ngay_phep_an}</td>
                                            <td>{h.so_ngay_co_mat_ngu}</td>
                                            <td><span className={h.so_ngay_vang_ngu > 0 ? 'badge badge-warning' : ''}>{h.so_ngay_vang_ngu || '0'}</span></td>
                                            <td>{h.so_ngay_phep_ngu}</td>
                                        </tr>
                                    ))}
                                    {hsData.length === 0 && <tr><td colSpan={9} style={{ textAlign: 'center', padding: 16, color: '#94a3b8' }}>Không có dữ liệu điểm danh từ {tuNgayHS ? tuNgayHS.split('-').reverse().join('/') : ''} đến {denNgayHS ? denNgayHS.split('-').reverse().join('/') : ''}</td></tr>}
                                </tbody>
                            </table>
                        </div>
                        {/* Phân trang */}
                        {hsData.length > HS_PER_PAGE && (() => {
                            const totalPages = Math.ceil(hsData.length / HS_PER_PAGE);
                            // Build range: 1, ..., cur-1, cur, cur+1, ..., last
                            const buildRange = (cur, total) => {
                                const pages = [];
                                const add = (n) => { if (n >= 0 && n < total && !pages.includes(n)) pages.push(n); };
                                add(0); add(1);
                                add(cur - 1); add(cur); add(cur + 1);
                                add(total - 2); add(total - 1);
                                pages.sort((a, b) => a - b);
                                // Insert '...' between gaps
                                const result = [];
                                pages.forEach((p, i) => {
                                    if (i > 0 && p - pages[i - 1] > 1) result.push('...');
                                    result.push(p);
                                });
                                return result;
                            };
                            return (
                                <div className="bc-pagination" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, padding: '8px 4px', flexWrap: 'wrap', gap: 8 }}>
                                    <span style={{ fontSize: '0.85rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                                        Hiển thị <strong>{hsPage * HS_PER_PAGE + 1}</strong>–<strong>{Math.min((hsPage + 1) * HS_PER_PAGE, hsData.length)}</strong> / <strong>{hsData.length}</strong> HS
                                    </span>
                                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                        <button className="btn btn-ghost btn-sm" onClick={() => setHsPage(p => Math.max(0, p - 1))} disabled={hsPage === 0}>
                                            <i className="fas fa-chevron-left"></i> Trước
                                        </button>
                                        {buildRange(hsPage, totalPages).map((item, idx) =>
                                            item === '...'
                                                ? <span key={`dot-${idx}`} style={{ padding: '0 4px', color: '#94a3b8', userSelect: 'none' }}>…</span>
                                                : <button key={item} className={`btn btn-sm ${item === hsPage ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setHsPage(item)} style={{ minWidth: 36 }}>{item + 1}</button>
                                        )}
                                        <button className="btn btn-ghost btn-sm" onClick={() => setHsPage(p => Math.min(totalPages - 1, p + 1))} disabled={hsPage >= totalPages - 1}>
                                            Tiếp <i className="fas fa-chevron-right"></i>
                                        </button>
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                </div>
            )}

            {/* PANEL GIÁO VIÊN */}
            {canExportGV && activeTab === 'panel-gv' && (
                <div className="bc-main-panel active">
                    {/* Sub-tabs chuyển đổi: Kỳ trực & Thanh toán VS Thống kê linh hoạt */}
                    <div style={{ display: 'flex', gap: 8, marginBottom: 16, borderBottom: '2px solid #e2e8f0', paddingBottom: 8 }}>
                        <button
                            type="button"
                            className={`btn btn-sm ${subTabGV === 'ky_truc' ? 'btn-primary' : 'btn-ghost'}`}
                            onClick={() => setSubTabGV('ky_truc')}
                            style={{ fontWeight: 700, borderRadius: 8, display: 'flex', alignItems: 'center', gap: 6 }}
                        >
                            <i className="fas fa-calendar-check"></i> Kỳ chốt tiền trực
                        </button>
                        <button
                            type="button"
                            className={`btn btn-sm ${subTabGV === 'thong_ke' ? 'btn-primary' : 'btn-ghost'}`}
                            onClick={() => {
                                setSubTabGV('thong_ke');
                                if (!thongKeData || thongKeData.tu_ngay !== tkTuNgay || thongKeData.den_ngay !== tkDenNgay) {
                                    fetchThongKe(tkTuNgay, tkDenNgay);
                                }
                            }}
                            style={{ fontWeight: 700, borderRadius: 8, display: 'flex', alignItems: 'center', gap: 6 }}
                        >
                            <i className="fas fa-chart-line"></i> Thống kê theo khoảng ngày
                        </button>
                    </div>

                    {/* ═══ SUB-TAB 1: KỲ CHỐT TIỀN TRỰC ═══ */}
                    {subTabGV === 'ky_truc' && (
                        <div>
                            {/* Filter & Action Row */}
                            <div className="bc-filter-row" style={{ marginBottom: 18, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
                                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                                    <label style={{ fontWeight: 700, fontSize: '0.9rem', color: '#1e293b', display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <i className="fas fa-layer-group" style={{ color: 'var(--primary)' }}></i> Kỳ trực:
                                    </label>
                                    <select
                                        value={selectedKyId}
                                        onChange={e => {
                                            const newId = e.target.value;
                                            setSelectedKyId(newId);
                                            fetchKyDetail(newId);
                                        }}
                                        disabled={loadingKyList}
                                        style={{
                                            padding: '7px 14px',
                                            borderRadius: 8,
                                            border: '2px solid #93c5fd',
                                            background: '#eff6ff',
                                            color: '#1e3a8a',
                                            fontWeight: 700,
                                            fontSize: '0.9rem',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        {kyList.map(k => (
                                            <option key={k.id} value={k.id}>
                                                {k.ten_ky} ({formatDateDMY(k.tu_ngay)} → {k.den_ngay ? formatDateDMY(k.den_ngay) : 'Hiện tại'}) • {k.trang_thai === 'da_chot' ? 'Đã chốt' : 'Đang diễn ra'}
                                            </option>
                                        ))}
                                    </select>

                                    {/* Badge trạng thái kỳ */}
                                    {selectedKy && (
                                        <span
                                            className="badge"
                                            style={{
                                                background: selectedKy.trang_thai === 'dang_dien_ra' ? '#dbeafe' : '#f3e8ff',
                                                color: selectedKy.trang_thai === 'dang_dien_ra' ? '#1e40af' : '#6b21a8',
                                                fontWeight: 700,
                                                fontSize: '0.8rem',
                                                padding: '5px 10px'
                                            }}
                                        >
                                            <i className={selectedKy.trang_thai === 'dang_dien_ra' ? 'fas fa-play-circle' : 'fas fa-check-double'} style={{ marginRight: 4 }}></i>
                                            {selectedKy.trang_thai === 'dang_dien_ra' ? 'Đang diễn ra' : `Đã chốt (${formatDateDMY(selectedKy.ngay_chot)})`}
                                        </span>
                                    )}
                                </div>

                                {/* Nút thao tác chốt kỳ để reset qua tháng/kỳ tiếp theo */}
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                                    {selectedKy?.trang_thai === 'dang_dien_ra' ? (
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() => {
                                                setChotTuNgay(selectedKy.tu_ngay);
                                                setChotDenNgay(today);
                                                setChotGhiChu('');
                                                setConfirmChotKyText('');
                                                fetchPreviewChot(today, selectedKy.tu_ngay);
                                                setShowChotKyModal(true);
                                            }}
                                            style={{
                                                background: '#4f46e5',
                                                color: '#fff',
                                                fontWeight: 700,
                                                borderRadius: 8,
                                                boxShadow: '0 2px 6px rgba(79,70,229,0.25)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: 6
                                            }}
                                        >
                                            <i className="fas fa-lock"></i> Chốt kỳ này
                                        </button>
                                    ) : (
                                        isSuperAdmin && selectedKy?.id && (
                                            <button
                                                type="button"
                                                className="btn btn-sm"
                                                onClick={async () => {
                                                    if (!window.confirm(`Bạn có chắc muốn MỞ LẠI ${selectedKy.ten_ky}? Kỳ sẽ chuyển về "Đang diễn ra" và đồng bộ với phần Kế toán.`)) return;
                                                    try {
                                                        const res = await api.post(`/api/baocao/ky-truc/${selectedKy.id}/mo-lai`);
                                                        if (res.data?.ok) {
                                                            alert(res.data.message || 'Đã mở lại kỳ thành công!');
                                                            await fetchKyList(selectedKy.id);
                                                        }
                                                    } catch (err) {
                                                        alert(err.response?.data?.error || 'Có lỗi khi mở lại kỳ');
                                                    }
                                                }}
                                                style={{
                                                    background: '#dc2626',
                                                    color: '#fff',
                                                    fontWeight: 700,
                                                    borderRadius: 8,
                                                    boxShadow: '0 2px 6px rgba(220,38,38,0.25)',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: 6
                                                }}
                                                title="Mở lại kỳ để chỉnh sửa số liệu (đồng bộ với Kế toán)"
                                            >
                                                <i className="fas fa-lock-open"></i> Mở lại kỳ
                                            </button>
                                        )
                                    )}
                                </div>

                                {loadingGV && <span style={{ color: 'var(--primary)', fontSize: '0.88rem' }}><i className="fas fa-spinner fa-spin"></i> Đang tải dữ liệu...</span>}

                                {/* Nút Bảng Tổng Hợp mới + 4 nút xuất Báo cáo giữ nguyên */}
                                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => setShowTongHopModal(true)}
                                        style={{
                                            background: '#0284c7',
                                            color: '#ffffff',
                                            fontWeight: 700,
                                            border: 'none',
                                            boxShadow: '0 2px 6px rgba(2,132,199,0.3)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 6
                                        }}
                                        title="Bảng tổng hợp CB-GV-NV tham gia bán trú và Bảng tính công ăn có Đơn giá"
                                    >
                                        <i className="fas fa-file-invoice-dollar"></i> Bảng Tổng Hợp & Công (Mới)
                                    </button>
                                    <div style={{ width: 1, background: '#cbd5e1', margin: '0 2px' }}></div>
                                    <button className="btn btn-sm" onClick={exportGvCongExcel} style={{ color: '#059669', border: '1.5px solid #34d399', backgroundColor: '#ecfdf5', fontWeight: 600, boxShadow: '0 2px 4px rgba(52,211,153,0.1)' }}><i className="fas fa-file-excel" style={{ marginRight: 4 }}></i> Bảng Công (Excel)</button>
                                    <button className="btn btn-sm" onClick={exportGvCongPDF} disabled={exportingGvCongPdf} style={{ color: '#dc2626', border: '1.5px solid #f87171', backgroundColor: '#fef2f2', fontWeight: 600, boxShadow: '0 2px 4px rgba(248,113,113,0.1)' }}>
                                        {exportingGvCongPdf ? <i className="fas fa-spinner fa-spin" style={{ marginRight: 4 }}></i> : <i className="fas fa-file-pdf" style={{ marginRight: 4 }}></i>} Bảng Công (PDF)
                                    </button>
                                    <div style={{ width: 1, background: '#cbd5e1', margin: '0 2px' }}></div>
                                    <button className="btn btn-sm" onClick={exportGvExcel} style={{ color: '#16a34a', border: '1.5px solid #86efac', backgroundColor: '#f0fdf4', fontWeight: 600, boxShadow: '0 2px 4px rgba(22,163,74,0.1)' }} title="Xuất Bảng tính tiền trực GV ra Excel">
                                        <i className="fas fa-file-excel" style={{ marginRight: 4 }}></i> Bảng Tiền (Excel)
                                    </button>
                                    <button className="btn btn-sm" onClick={exportGvPDF} disabled={exportingGvPdf} style={{ color: '#dc2626', border: '1.5px solid #f87171', backgroundColor: '#fef2f2', fontWeight: 600, boxShadow: '0 2px 4px rgba(248,113,113,0.1)' }} title="Xuất Bảng tính tiền trực GV ra PDF">
                                        {exportingGvPdf ? <i className="fas fa-spinner fa-spin" style={{ marginRight: 4 }}></i> : <i className="fas fa-file-pdf" style={{ marginRight: 4 }}></i>} Bảng Tiền (PDF)
                                    </button>
                                </div>
                            </div>

                            {/* Stat cards GV */}
                            <div className="gv-stat-grid">
                                <div className="gv-unit-card theme-purple">
                                    <div className="gv-unit-icon purple">
                                        <i className="fas fa-chalkboard-teacher"></i>
                                    </div>
                                    <div className="gv-unit-info">
                                        <p>GV tham gia</p>
                                        <h3>{gvData.length} <small style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 500 }}>người</small></h3>
                                    </div>
                                </div>
                                <div className="gv-unit-card theme-blue">
                                    <div className="gv-unit-icon blue">
                                        <i className="fas fa-calendar-check"></i>
                                    </div>
                                    <div className="gv-unit-info">
                                        <p>Tổng ca trực</p>
                                        <h3>{totCaAn + totCaNgu} <small style={{ fontSize: '0.72rem', color: '#0284c7', fontWeight: 600 }}>ca</small></h3>
                                        <span className="gv-sub-text">{totCaAn} ăn • {totCaNgu} ngủ</span>
                                    </div>
                                </div>
                                <div className="gv-unit-card theme-amber">
                                    <div className="gv-unit-icon amber">
                                        <i className="fas fa-layer-group"></i>
                                    </div>
                                    <div className="gv-unit-info">
                                        <p>Ca ăn / Ca ngủ</p>
                                        <div className="gv-shift-badges">
                                            <span className="gv-shift-pill an" title="Ca trực trưa ăn">
                                                <i className="fas fa-utensils"></i> {totCaAn} ăn
                                            </span>
                                            <span className="gv-shift-pill ngu" title="Ca trực trưa ngủ">
                                                <i className="fas fa-bed"></i> {totCaNgu} ngủ
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div className="gv-unit-card theme-green" style={{ background: 'linear-gradient(145deg, #ffffff 0%, #f0fdf4 100%)' }}>
                                    <div className="gv-unit-icon green">
                                        <i className="fas fa-money-bill-wave"></i>
                                    </div>
                                    <div className="gv-unit-info">
                                        <p>Tổng tiền trực</p>
                                        <div className="gv-money-display">
                                            <span className="gv-money-num">{totTien.toLocaleString('vi-VN')}</span>
                                            <span className="gv-money-curr">đ</span>
                                        </div>
                                        <span className="gv-sub-text" style={{ color: '#16a34a', fontWeight: 600 }}>
                                            <i className="fas fa-check-circle" style={{ marginRight: 3 }}></i>
                                            kỳ này
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Bảng chi tiết GV theo kỳ */}
                            <div className="bc-detail-section">
                                <div className="bc-detail-header">
                                    <h3>
                                        <i className="fas fa-table"></i> Bảng tính tiền trực theo giáo viên — {selectedKy?.ten_ky || ''}
                                        <span style={{ fontSize: '0.85rem', fontWeight: 400, color: '#64748b', marginLeft: 8 }}>
                                            (Từ {formatDateDMY(tuNgayGV)} đến {formatDateDMY(denNgayGV)})
                                        </span>
                                    </h3>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#f8fafc', borderRadius: 8, padding: '7px 14px' }}>
                                            <i className="fas fa-tag" style={{ color: '#64748b', fontSize: '.8rem' }}></i>
                                            <span className="ca-an-badge" style={{ fontSize: '.8rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                                <i className="fas fa-utensils"></i> {giaAn.toLocaleString('vi-VN')}đ/ca
                                            </span>
                                            <span className="ca-ngu-badge" style={{ fontSize: '.8rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                                <i className="fas fa-bed"></i> {giaNgu.toLocaleString('vi-VN')}đ/ca
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div style={{ overflowX: 'auto' }}>
                                    <table className="data-table" id="gv-detail-table">
                                        <thead>
                                            <tr>
                                                <th style={{ width: 44 }}>STT</th>
                                                <th>Họ tên GV / Nhân sự trực</th>
                                                <th style={{ textAlign: 'center' }}><i className="fas fa-utensils" style={{ marginRight: 4 }}></i> Số ca ăn 🍽️</th>
                                                <th style={{ textAlign: 'center' }}><i className="fas fa-bed" style={{ marginRight: 4 }}></i> Số ca ngủ 🛏️</th>
                                                <th style={{ textAlign: 'right', minWidth: 180 }}>Thành tiền (VNĐ)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {gvData.map((g, i) => (
                                                <tr key={g.id}>
                                                    <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600 }}>{i + 1}</td>
                                                    <td>
                                                        <strong>{g.ho_ten}</strong>
                                                        {g.is_ngoai && (
                                                            <span
                                                                style={{
                                                                    fontSize: '0.7rem',
                                                                    background: '#fef3c7',
                                                                    color: '#92400e',
                                                                    border: '1px solid #fde68a',
                                                                    padding: '2px 6px',
                                                                    borderRadius: 4,
                                                                    marginLeft: 8,
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: 4,
                                                                    fontWeight: 600,
                                                                }}
                                                            >
                                                                <i className="fas fa-user-tag"></i>
                                                                Ngoài DS
                                                            </span>
                                                        )}
                                                        {g.so_ca_truc_thay > 0 && (
                                                            <span
                                                                style={{
                                                                    fontSize: '0.7rem',
                                                                    background: '#fff7ed',
                                                                    color: '#c2410c',
                                                                    border: '1px solid #ffedd5',
                                                                    padding: '2px 6px',
                                                                    borderRadius: 4,
                                                                    marginLeft: 6,
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: 4,
                                                                    fontWeight: 600,
                                                                }}
                                                                title={g.chi_tiet_truc_thay?.map(c => `${c.ngay} (${c.loai_truc === 0 ? 'Ăn' : 'Ngủ'} - ${c.phong}): trực thay ${c.thay_cho}`).join('\n')}
                                                            >
                                                                <i className="fas fa-exchange-alt"></i>
                                                                +{g.so_ca_truc_thay} ca trực thay
                                                            </span>
                                                        )}
                                                        {g.so_ca_bi_thay > 0 && (
                                                            <span
                                                                style={{
                                                                    fontSize: '0.7rem',
                                                                    background: '#f1f5f9',
                                                                    color: '#475569',
                                                                    border: '1px solid #e2e8f0',
                                                                    padding: '2px 6px',
                                                                    borderRadius: 4,
                                                                    marginLeft: 6,
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: 4,
                                                                    fontWeight: 500,
                                                                }}
                                                                title={g.chi_tiet_bi_thay?.map(c => `${c.ngay} (${c.loai_truc === 0 ? 'Ăn' : 'Ngủ'} - ${c.phong}): ${c.nguoi_thay} trực thay`).join('\n')}
                                                            >
                                                                <i className="fas fa-user-clock"></i>
                                                                -{g.so_ca_bi_thay} ca được trực thay
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td style={{ textAlign: 'center' }}><span className="ca-an-badge">{g.so_ca_an} ca</span></td>
                                                    <td style={{ textAlign: 'center' }}><span className="ca-ngu-badge">{g.so_ca_ngu} ca</span></td>
                                                    <td style={{ textAlign: 'right' }}>
                                                        <div style={{ fontWeight: 800, color: '#00b894', fontSize: '0.95rem' }}>{g.tong_tien.toLocaleString('vi-VN')}đ</div>
                                                        <div style={{ fontSize: '.72rem', color: '#b7791f' }}>{(g.so_ca_an * giaAn).toLocaleString('vi-VN')}đ ăn</div>
                                                        <div style={{ fontSize: '.72rem', color: '#6c5ce7' }}>{(g.so_ca_ngu * giaNgu).toLocaleString('vi-VN')}đ ngủ</div>
                                                    </td>
                                                </tr>
                                            ))}
                                            {gvData.length === 0 && (
                                                <tr>
                                                    <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: '#94a3b8' }}>
                                                        <i className="fas fa-info-circle" style={{ marginRight: 6 }}></i>
                                                        Chưa có ca trực nào trong {selectedKy?.ten_ky || 'kỳ này'} ({formatDateDMY(tuNgayGV)} đến {formatDateDMY(denNgayGV)})
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                        {gvData.length > 0 && (
                                            <tfoot>
                                                <tr style={{ background: 'linear-gradient(90deg,rgba(0,156,255,.06),rgba(108,92,231,.04))' }}>
                                                    <td colSpan={2} style={{ fontWeight: 800, fontSize: '.9rem' }}><i className="fas fa-sigma" style={{ color: 'var(--primary)', marginRight: 4 }}></i>TỔNG CỘNG</td>
                                                    <td style={{ textAlign: 'center' }}><span className="ca-an-badge" style={{ fontWeight: 800 }}>{totCaAn} ca</span></td>
                                                    <td style={{ textAlign: 'center' }}><span className="ca-ngu-badge" style={{ fontWeight: 800 }}>{totCaNgu} ca</span></td>
                                                    <td style={{ textAlign: 'right', fontWeight: 800, color: '#00b894', fontSize: '1.05rem' }}>{totTien.toLocaleString('vi-VN')}đ</td>
                                                </tr>
                                            </tfoot>
                                        )}
                                    </table>
                                </div>
                            </div>

                            {/* Bảng Thống kê Trực Giám sát Bán trú theo lịch Thứ 2, 3 & Thứ 4, 5 */}
                            <div className="bc-detail-section" style={{ marginTop: 18 }}>
                                <div className="bc-detail-header">
                                    <h3>
                                        <i className="fas fa-user-shield" style={{ color: '#d97706' }}></i> Thống kê Trực Giám sát Bán trú — {selectedKy?.ten_ky || ''}
                                        <span style={{ fontSize: '0.85rem', fontWeight: 400, color: '#64748b', marginLeft: 8 }}>
                                            (Từ {formatDateDMY(tuNgayGV)} đến {formatDateDMY(denNgayGV)})
                                        </span>
                                    </h3>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '6px 12px', fontSize: '0.8rem', fontWeight: 700, color: '#b45309' }}>
                                        <i className="fas fa-tag"></i>
                                        <span>Đơn giá: {gsBanTruKySummary.donGia.toLocaleString('vi-VN')}đ/ngày</span>
                                    </div>
                                </div>
                                <div style={{ overflowX: 'auto' }}>
                                    <table className="data-table">
                                        <thead>
                                            <tr>
                                                <th style={{ width: 44 }}>STT</th>
                                                <th>Họ và tên</th>
                                                <th style={{ textAlign: 'center' }}>Lịch trực phân công</th>
                                                <th style={{ textAlign: 'center' }}>Số ngày công</th>
                                                <th style={{ textAlign: 'right' }}>Đơn giá</th>
                                                <th style={{ textAlign: 'right', minWidth: 160 }}>Thành tiền (VNĐ)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {gsBanTruKySummary.rows.map((g, idx) => (
                                                <tr key={g.id}>
                                                    <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600 }}>{idx + 1}</td>
                                                    <td><strong>{g.ho_ten}</strong></td>
                                                    <td style={{ textAlign: 'center' }}>
                                                        <span className="badge" style={{ background: '#fef3c7', color: '#92400e', fontWeight: 700 }}>
                                                            {g.lich_truc}
                                                        </span>
                                                    </td>
                                                    <td style={{ textAlign: 'center', fontWeight: 700, color: '#b45309' }}>{g.so_ca} ngày</td>
                                                    <td style={{ textAlign: 'right', color: '#475569' }}>{gsBanTruKySummary.donGia.toLocaleString('vi-VN')}đ</td>
                                                    <td style={{ textAlign: 'right', fontWeight: 800, color: '#00b894' }}>{g.thanh_tien.toLocaleString('vi-VN')}đ</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot>
                                            <tr style={{ background: 'linear-gradient(90deg,rgba(245,158,11,.08),rgba(234,179,8,.05))' }}>
                                                <td colSpan={3} style={{ fontWeight: 800, fontSize: '.9rem' }}><i className="fas fa-sigma" style={{ color: '#d97706', marginRight: 4 }}></i>TỔNG CỘNG</td>
                                                <td style={{ textAlign: 'center', fontWeight: 800, color: '#b45309' }}>{gsBanTruKySummary.totalDays} ngày</td>
                                                <td></td>
                                                <td style={{ textAlign: 'right', fontWeight: 800, color: '#00b894', fontSize: '1.02rem' }}>{gsBanTruKySummary.totalMoney.toLocaleString('vi-VN')}đ</td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ═══ SUB-TAB 2: THỐNG KÊ LINH HOẠT THEO KHOẢNG NGÀY ═══ */}
                    {subTabGV === 'thong_ke' && (
                        <div>
                            {/* Bộ lọc Từ ngày - Đến ngày */}
                            <div className="bc-filter-row" style={{ marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
                                <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <label style={{ fontWeight: 700, fontSize: '0.9rem', color: '#334155' }}>
                                            <i className="fas fa-calendar-alt" style={{ marginRight: 4, color: 'var(--primary)' }}></i> Từ ngày:
                                        </label>
                                        <input
                                            type="date"
                                            value={tkTuNgay}
                                            max={tkDenNgay || today}
                                            onChange={e => {
                                                const val = e.target.value;
                                                setTkTuNgay(val);
                                                if (val && tkDenNgay && val <= tkDenNgay) {
                                                    fetchThongKe(val, tkDenNgay);
                                                }
                                            }}
                                            style={{ padding: '6px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.9rem' }}
                                        />
                                        <span style={{ fontWeight: 600, color: 'var(--primary)', fontSize: '0.85rem' }}>({formatDateDMY(tkTuNgay)})</span>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <label style={{ fontWeight: 700, fontSize: '0.9rem', color: '#334155' }}>
                                            <i className="fas fa-calendar-alt" style={{ marginRight: 4, color: 'var(--primary)' }}></i> Đến ngày:
                                        </label>
                                        <input
                                            type="date"
                                            value={tkDenNgay}
                                            min={tkTuNgay}
                                            max={today}
                                            onChange={e => {
                                                const val = e.target.value;
                                                setTkDenNgay(val);
                                                if (val && tkTuNgay && tkTuNgay <= val) {
                                                    fetchThongKe(tkTuNgay, val);
                                                }
                                            }}
                                            style={{ padding: '6px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.9rem' }}
                                        />
                                        <span style={{ fontWeight: 600, color: 'var(--primary)', fontSize: '0.85rem' }}>({formatDateDMY(tkDenNgay)})</span>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        onClick={() => fetchThongKe(tkTuNgay, tkDenNgay)}
                                        disabled={loadingThongKe}
                                        style={{ fontWeight: 700, borderRadius: 8, display: 'flex', alignItems: 'center', gap: 6 }}
                                    >
                                        {loadingThongKe ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-search"></i>}
                                        Xem thống kê
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline"
                                        onClick={() => {
                                            setTkTuNgay('2026-09-07');
                                            setTkDenNgay('2026-09-30');
                                            fetchThongKe('2026-09-07', '2026-09-30');
                                        }}
                                        style={{ fontWeight: 600, borderRadius: 8 }}
                                    >
                                        Tháng 9 (07/09 - 30/09)
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline"
                                        onClick={() => {
                                            const endOct = today < '2026-10-31' ? today : '2026-10-31';
                                            setTkTuNgay('2026-10-01');
                                            setTkDenNgay(endOct);
                                            fetchThongKe('2026-10-01', endOct);
                                        }}
                                        style={{ fontWeight: 600, borderRadius: 8 }}
                                    >
                                        Tháng 10 (01/10 - {formatDateDMY(today < '2026-10-31' ? today : '2026-10-31').slice(0, 5)})
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline"
                                        onClick={() => {
                                            setTkTuNgay('2026-09-07');
                                            setTkDenNgay(today);
                                            fetchThongKe('2026-09-07', today);
                                        }}
                                        style={{ fontWeight: 600, borderRadius: 8 }}
                                    >
                                        Đến nay ({formatDateDMY(today)})
                                    </button>
                                </div>

                                {/* Export buttons for Thống kê (Đồng bộ format với Kỳ chốt tiền trực) */}
                                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={exportThongKeCongExcel}
                                        style={{ color: '#059669', border: '1.5px solid #34d399', backgroundColor: '#ecfdf5', fontWeight: 600, boxShadow: '0 2px 4px rgba(52,211,153,0.1)' }}
                                        title="Xuất Bảng tính công bán trú (Ăn & Ngủ) khung nằm ngang ra Excel"
                                    >
                                        <i className="fas fa-file-excel" style={{ marginRight: 4 }}></i> Bảng Công (Excel)
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={exportThongKeCongPDF}
                                        disabled={exportingTkCongPdf}
                                        style={{ color: '#dc2626', border: '1.5px solid #f87171', backgroundColor: '#fef2f2', fontWeight: 600, boxShadow: '0 2px 4px rgba(248,113,113,0.1)' }}
                                        title="Xuất Bảng tính công bán trú (Ăn & Ngủ) khung nằm ngang A4 Landscape ra PDF"
                                    >
                                        {exportingTkCongPdf ? <i className="fas fa-spinner fa-spin" style={{ marginRight: 4 }}></i> : <i className="fas fa-file-pdf" style={{ marginRight: 4 }}></i>}
                                        Bảng Công (PDF)
                                    </button>
                                    <div style={{ width: 1, height: 22, background: '#cbd5e1', margin: '0 2px' }}></div>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={exportThongKeExcel}
                                        style={{ color: '#16a34a', border: '1.5px solid #86efac', backgroundColor: '#f0fdf4', fontWeight: 600, boxShadow: '0 2px 4px rgba(22,163,74,0.1)' }}
                                        title="Xuất Bảng tính tiền trực GV ra Excel"
                                    >
                                        <i className="fas fa-file-excel" style={{ marginRight: 4 }}></i> Bảng Tiền (Excel)
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={exportThongKePDF}
                                        disabled={exportingTkPdf}
                                        style={{ color: '#dc2626', border: '1.5px solid #f87171', backgroundColor: '#fef2f2', fontWeight: 600, boxShadow: '0 2px 4px rgba(248,113,113,0.1)' }}
                                        title="Xuất Bảng tính tiền trực GV ra PDF"
                                    >
                                        {exportingTkPdf ? <i className="fas fa-spinner fa-spin" style={{ marginRight: 4 }}></i> : <i className="fas fa-file-pdf" style={{ marginRight: 4 }}></i>}
                                        Bảng Tiền (PDF)
                                    </button>
                                </div>
                            </div>

                            {/* Ghi chú giải thích */}
                            <div style={{ background: '#f8fafc', borderLeft: '4px solid #3b82f6', borderTop: '1px solid #e2e8f0', borderRight: '1px solid #e2e8f0', borderBottom: '1px solid #e2e8f0', borderRadius: '0 8px 8px 0', padding: '10px 16px', marginBottom: 16, fontSize: '0.85rem', color: '#334155', lineHeight: 1.5 }}>
                                <i className="fas fa-info-circle" style={{ color: '#3b82f6', marginRight: 6 }}></i>
                                Số ca trực và tiền trực phát sinh được tổng hợp chính xác theo <strong>ngày thực hiện của từng ca trực</strong> trong khoảng ({formatDateDMY(tkTuNgay)} → {formatDateDMY(tkDenNgay)}).
                            </div>

                            {/* Stat cards Thống kê */}
                            <div className="gv-stat-grid">
                                <div className="gv-unit-card theme-purple">
                                    <div className="gv-unit-icon purple">
                                        <i className="fas fa-chalkboard-teacher"></i>
                                    </div>
                                    <div className="gv-unit-info">
                                        <p>GV tham gia</p>
                                        <h3>{thongKeData?.summary?.tong_so_gv || 0} <small style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 500 }}>người</small></h3>
                                    </div>
                                </div>
                                <div className="gv-unit-card theme-blue">
                                    <div className="gv-unit-icon blue">
                                        <i className="fas fa-calendar-check"></i>
                                    </div>
                                    <div className="gv-unit-info">
                                        <p>Tổng ca trực</p>
                                        <h3>{(thongKeData?.summary?.totCaAn || 0) + (thongKeData?.summary?.totCaNgu || 0)} <small style={{ fontSize: '0.72rem', color: '#0284c7', fontWeight: 600 }}>ca</small></h3>
                                        <span className="gv-sub-text">
                                            {thongKeData?.summary?.totCaAn || 0} ăn • {thongKeData?.summary?.totCaNgu || 0} ngủ
                                        </span>
                                    </div>
                                </div>
                                <div className="gv-unit-card theme-amber">
                                    <div className="gv-unit-icon amber">
                                        <i className="fas fa-layer-group"></i>
                                    </div>
                                    <div className="gv-unit-info">
                                        <p>Ca ăn / Ca ngủ</p>
                                        <div className="gv-shift-badges">
                                            <span className="gv-shift-pill an">
                                                <i className="fas fa-utensils"></i> {thongKeData?.summary?.totCaAn || 0} ăn
                                            </span>
                                            <span className="gv-shift-pill ngu">
                                                <i className="fas fa-bed"></i> {thongKeData?.summary?.totCaNgu || 0} ngủ
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div className="gv-unit-card theme-green" style={{ background: 'linear-gradient(145deg, #ffffff 0%, #f0fdf4 100%)' }}>
                                    <div className="gv-unit-icon green">
                                        <i className="fas fa-money-bill-wave"></i>
                                    </div>
                                    <div className="gv-unit-info">
                                        <p>Tổng tiền trực</p>
                                        <div className="gv-money-display">
                                            <span className="gv-money-num">{(thongKeData?.summary?.totTienPhatSinh || 0).toLocaleString('vi-VN')}</span>
                                            <span className="gv-money-curr">đ</span>
                                        </div>
                                        <span className="gv-sub-text" style={{ color: '#16a34a', fontWeight: 600 }}>
                                            <i className="fas fa-check-circle" style={{ marginRight: 3 }}></i>
                                            phát sinh
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Bảng 1: Phân bổ theo các kỳ trực liên quan */}
                            {thongKeData?.kyList && thongKeData.kyList.length > 0 && (
                                <div className="bc-detail-section" style={{ marginBottom: 20 }}>
                                    <div className="bc-detail-header">
                                        <h3 style={{ fontSize: '0.9rem' }}>
                                            <i className="fas fa-layer-group" style={{ color: '#6366f1' }}></i> Các kỳ trực có ca thuộc khoảng ngày này
                                        </h3>
                                    </div>
                                    <div style={{ overflowX: 'auto' }}>
                                        <table className="data-table" style={{ fontSize: '0.85rem' }}>
                                            <thead>
                                                <tr>
                                                    <th style={{ width: 44 }}>STT</th>
                                                    <th>Tên kỳ</th>
                                                    <th>Thời gian kỳ</th>
                                                    <th>Trạng thái</th>
                                                    <th style={{ textAlign: 'right' }}>Tổng tiền cả kỳ</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {thongKeData.kyList.map((k, idx) => (
                                                    <tr key={k.id}>
                                                        <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                                                        <td><strong>{k.ten_ky}</strong></td>
                                                        <td>{formatDateDMY(k.tu_ngay)} → {k.den_ngay ? formatDateDMY(k.den_ngay) : 'Đang diễn ra'}</td>
                                                        <td>
                                                            <span className="badge" style={{ background: k.trang_thai === 'da_chot' ? '#f3e8ff' : '#dbeafe', color: k.trang_thai === 'da_chot' ? '#6b21a8' : '#1e40af', fontSize: '0.75rem' }}>
                                                                {k.trang_thai === 'da_chot' ? 'Đã chốt' : 'Đang diễn ra'}
                                                            </span>
                                                        </td>
                                                        <td style={{ textAlign: 'right', fontWeight: 600, color: '#059669' }}>{(k.tong_tien || 0).toLocaleString('vi-VN')} đ</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {/* Bảng 2: Chi tiết theo từng giáo viên */}
                            <div className="bc-detail-section">
                                <div className="bc-detail-header">
                                    <h3>
                                        <i className="fas fa-table"></i> Chi tiết tiền trực theo giáo viên ({formatDateDMY(tkTuNgay)} đến {formatDateDMY(tkDenNgay)})
                                    </h3>
                                </div>
                                <div style={{ overflowX: 'auto' }}>
                                    <table className="data-table" id="thongke-gv-table">
                                        <thead>
                                            <tr>
                                                <th style={{ width: 44 }}>STT</th>
                                                <th>Họ tên GV / Nhân sự trực</th>
                                                <th style={{ textAlign: 'center' }}><i className="fas fa-utensils" style={{ marginRight: 4 }}></i> Số ca ăn</th>
                                                <th style={{ textAlign: 'center' }}><i className="fas fa-bed" style={{ marginRight: 4 }}></i> Số ca ngủ</th>
                                                <th style={{ textAlign: 'right' }}>Tiền phát sinh (VNĐ)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(thongKeData?.data || []).map((g, i) => (
                                                <tr key={g.id}>
                                                    <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600 }}>{i + 1}</td>
                                                    <td>
                                                        <strong>{g.ho_ten}</strong>
                                                        {g.is_ngoai && <span style={{ fontSize: '0.7rem', background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '2px 6px', borderRadius: 4, marginLeft: 8, fontWeight: 600 }}>Ngoài DS</span>}
                                                    </td>
                                                    <td style={{ textAlign: 'center' }}><span className="ca-an-badge">{g.so_ca_an} ca</span></td>
                                                    <td style={{ textAlign: 'center' }}><span className="ca-ngu-badge">{g.so_ca_ngu} ca</span></td>
                                                    <td style={{ textAlign: 'right', fontWeight: 700, color: '#00b894' }}>{g.tong_tien.toLocaleString('vi-VN')} đ</td>
                                                </tr>
                                            ))}
                                            {(!thongKeData?.data || thongKeData.data.length === 0) && (
                                                <tr><td colSpan={5} style={{ textAlign: 'center', padding: 20, color: '#94a3b8' }}>Không có lịch trực nào từ ngày {formatDateDMY(tkTuNgay)} đến {formatDateDMY(tkDenNgay)}</td></tr>
                                            )}
                                        </tbody>
                                        {thongKeData?.data && thongKeData.data.length > 0 && (
                                            <tfoot>
                                                <tr style={{ background: 'linear-gradient(90deg,rgba(0,156,255,.06),rgba(108,92,231,.04))' }}>
                                                    <td colSpan={2} style={{ fontWeight: 800, fontSize: '.9rem' }}><i className="fas fa-sigma" style={{ color: 'var(--primary)', marginRight: 4 }}></i>TỔNG CỘNG</td>
                                                    <td style={{ textAlign: 'center' }}><span className="ca-an-badge" style={{ fontWeight: 800 }}>{thongKeData.summary?.totCaAn || 0} ca</span></td>
                                                    <td style={{ textAlign: 'center' }}><span className="ca-ngu-badge" style={{ fontWeight: 800 }}>{thongKeData.summary?.totCaNgu || 0} ca</span></td>
                                                    <td style={{ textAlign: 'right', fontWeight: 800, color: '#00b894' }}>{(thongKeData.summary?.totTienPhatSinh || 0).toLocaleString('vi-VN')} đ</td>
                                                </tr>
                                            </tfoot>
                                        )}
                                    </table>
                                </div>
                            </div>

                            {/* Bảng 3: Thống kê Trực Giám sát Bán trú theo khoảng ngày */}
                            <div className="bc-detail-section" style={{ marginTop: 18 }}>
                                <div className="bc-detail-header">
                                    <h3>
                                        <i className="fas fa-user-shield" style={{ color: '#d97706' }}></i> Thống kê Trực Giám sát Bán trú ({formatDateDMY(tkTuNgay)} đến {formatDateDMY(tkDenNgay)})
                                    </h3>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '6px 12px', fontSize: '0.8rem', fontWeight: 700, color: '#b45309' }}>
                                        <i className="fas fa-tag"></i>
                                        <span>Đơn giá: {gsBanTruThongKeSummary.donGia.toLocaleString('vi-VN')}đ/ngày</span>
                                    </div>
                                </div>
                                <div style={{ overflowX: 'auto' }}>
                                    <table className="data-table">
                                        <thead>
                                            <tr>
                                                <th style={{ width: 44 }}>STT</th>
                                                <th>Họ và tên</th>
                                                <th style={{ textAlign: 'center' }}>Lịch trực phân công</th>
                                                <th style={{ textAlign: 'center' }}>Số ngày công</th>
                                                <th style={{ textAlign: 'right' }}>Đơn giá</th>
                                                <th style={{ textAlign: 'right', minWidth: 160 }}>Thành tiền (VNĐ)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {gsBanTruThongKeSummary.rows.map((g, idx) => (
                                                <tr key={g.id}>
                                                    <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600 }}>{idx + 1}</td>
                                                    <td><strong>{g.ho_ten}</strong></td>
                                                    <td style={{ textAlign: 'center' }}>
                                                        <span className="badge" style={{ background: '#fef3c7', color: '#92400e', fontWeight: 700 }}>
                                                            {g.lich_truc}
                                                        </span>
                                                    </td>
                                                    <td style={{ textAlign: 'center', fontWeight: 700, color: '#b45309' }}>{g.so_ca} ngày</td>
                                                    <td style={{ textAlign: 'right', color: '#475569' }}>{gsBanTruThongKeSummary.donGia.toLocaleString('vi-VN')}đ</td>
                                                    <td style={{ textAlign: 'right', fontWeight: 800, color: '#00b894' }}>{g.thanh_tien.toLocaleString('vi-VN')}đ</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot>
                                            <tr style={{ background: 'linear-gradient(90deg,rgba(245,158,11,.08),rgba(234,179,8,.05))' }}>
                                                <td colSpan={3} style={{ fontWeight: 800, fontSize: '.9rem' }}><i className="fas fa-sigma" style={{ color: '#d97706', marginRight: 4 }}></i>TỔNG CỘNG</td>
                                                <td style={{ textAlign: 'center', fontWeight: 800, color: '#b45309' }}>{gsBanTruThongKeSummary.totalDays} ngày</td>
                                                <td></td>
                                                <td style={{ textAlign: 'right', fontWeight: 800, color: '#00b894', fontSize: '1.02rem' }}>{gsBanTruThongKeSummary.totalMoney.toLocaleString('vi-VN')}đ</td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* PANEL TÀI CHÍNH / SỔ THU TIỀN */}
            {canAccessTaiChinh && activeTab === 'panel-taichinh' && (
                <div className="bc-main-panel active">
                    {/* Header bar */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                            <div>
                                <label style={{ fontWeight: 700, fontSize: '0.85rem', color: '#334155', marginRight: 6 }}>
                                    <i className="fas fa-calendar-alt" style={{ color: '#10b981' }}></i> ĐỢT THANH TOÁN:
                                </label>
                                <select
                                    value={tcDotSelected}
                                    onChange={e => handleTcDotChange(Number(e.target.value))}
                                    style={{ padding: '7px 12px', borderRadius: 8, border: '1.5px solid #10b981', fontWeight: 600, color: '#065f46', background: '#fff' }}
                                >
                                    {dotThanhToanConfig.map(d => (
                                        <option key={d.dot} value={d.dot}>
                                            {d.label} {d.is_khoa ? '🔒 (Đã khóa)' : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label style={{ fontWeight: 700, fontSize: '0.85rem', color: '#334155', marginRight: 6 }}>
                                    <i className="fas fa-filter" style={{ color: '#6366f1' }}></i> LỚP:
                                </label>
                                <select
                                    value={tcLopSelected}
                                    onChange={e => handleTcLopChange(e.target.value)}
                                    style={{ padding: '7px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontWeight: 600 }}
                                >
                                    <option value="">Tất cả các lớp</option>
                                    {lopList.map(l => <option key={l} value={l}>{l}</option>)}
                                </select>
                            </div>

                            <input
                                type="text"
                                placeholder="🔍 Tìm tên học sinh..."
                                value={tcSearch}
                                onChange={e => setTcSearch(e.target.value)}
                                style={{ padding: '7px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.88rem', width: 200 }}
                            />
                        </div>

                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <button
                                className="btn btn-outline btn-sm"
                                onClick={syncPhaiThu}
                                disabled={tcLoading || tcIsKhoa}
                                title="Đồng bộ số tiền phải thu từ dữ liệu điểm danh thực tế"
                                style={{ background: '#f8fafc', fontWeight: 600 }}
                            >
                                <i className="fas fa-sync-alt"></i> Đồng bộ điểm danh
                            </button>

                            <button
                                className={`btn btn-sm ${tcIsKhoa ? 'btn-danger' : 'btn-warning'}`}
                                onClick={toggleKhoaDot}
                                disabled={tcLoading}
                                style={{ fontWeight: 700 }}
                            >
                                <i className={`fas ${tcIsKhoa ? 'fa-lock' : 'fa-lock-open'}`}></i> {tcIsKhoa ? 'ĐÃ KHÓA SỔ (Mở khóa)' : 'KHÓA SỔ ĐỢT NÀY'}
                            </button>
                        </div>
                    </div>

                    {/* Lock alert notice */}
                    {tcChuaChotError && (
                        <div style={{ background: '#fef2f2', border: '1.5px solid #fecaca', borderRadius: 10, padding: '14px 18px', marginBottom: 16, color: '#991b1b' }}>
                            <div style={{ fontWeight: 800, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                                <i className="fas fa-exclamation-triangle" style={{ color: '#dc2626' }}></i>
                                <span>CHƯA CHỐT ĐIỂM DANH ĐẦY ĐỦ — KHÔNG THỂ TÍNH TIỀN / THU TIỀN HỌC SINH</span>
                            </div>
                            <div style={{ fontSize: '0.85rem', whiteSpace: 'pre-line', lineHeight: 1.55, color: '#7f1d1d' }}>
                                {tcChuaChotError}
                            </div>
                            <div style={{ marginTop: 10 }}>
                                <Link to="/giam-sat-chot" className="btn btn-outline btn-sm" style={{ background: '#fff', borderColor: '#fca5a5', color: '#b91c1c', fontWeight: 700 }}>
                                    <i className="fas fa-tasks"></i> Đi tới Giám sát chốt điểm danh
                                </Link>
                            </div>
                        </div>
                    )}
                    {tcIsKhoa && (
                        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10, color: '#991b1b', fontSize: '0.9rem' }}>
                            <i className="fas fa-lock" style={{ fontSize: '1.1rem' }}></i>
                            <span><strong>Đợt thanh toán này đã bị khóa sổ kế toán.</strong> Điểm danh và biên lai đã được bảo vệ cố định.</span>
                        </div>
                    )}

                    {/* Summary KPI Cards */}
                    {tcSummary && (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 20 }}>
                            <div style={{ background: '#fff', padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                                <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Tổng học sinh</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#1e293b', marginTop: 4 }}>{tcSummary.tong_hs} HS</div>
                                <div style={{ fontSize: '0.75rem', color: '#059669', marginTop: 4 }}>
                                    Đã thu: <strong>{tcSummary.so_hs_da_thu}</strong> / Chưa thu: <strong>{tcSummary.so_hs_chua_thu}</strong>
                                </div>
                            </div>

                            <div style={{ background: '#fff', padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                                <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Tổng phải thu</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#2563eb', marginTop: 4 }}>{tcSummary.tong_phai_thu.toLocaleString('vi-VN')} đ</div>
                                <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 4 }}>Theo dữ liệu suất ăn thực tế</div>
                            </div>

                            <div style={{ background: '#fff', padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                                <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Đã thực thu</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#16a34a', marginTop: 4 }}>{tcSummary.tong_da_thu.toLocaleString('vi-VN')} đ</div>
                                <div style={{ fontSize: '0.75rem', color: '#16a34a', marginTop: 4 }}>
                                    {tcSummary.tong_phai_thu > 0 ? Math.round((tcSummary.tong_da_thu / tcSummary.tong_phai_thu) * 100) : 0}% kế hoạch
                                </div>
                            </div>

                            <div style={{ background: '#fff', padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                                <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Miễn giảm &amp; Còn lại</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#dc2626', marginTop: 4 }}>{tcSummary.tong_con_lai.toLocaleString('vi-VN')} đ</div>
                                <div style={{ fontSize: '0.75rem', color: '#b45309', marginTop: 4 }}>Miễn giảm: {tcSummary.tong_mien_giam.toLocaleString('vi-VN')} đ</div>
                            </div>
                        </div>
                    )}

                    {/* Table */}
                    <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
                            <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1.5px solid #e2e8f0', color: '#475569', fontWeight: 700 }}>
                                    <th style={{ padding: '10px 12px', textAlign: 'center', width: 45 }}>STT</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'left' }}>Học sinh</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'center', width: 70 }}>Lớp</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'center' }}>Bữa ăn</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Phải thu</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Đã thu</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Miễn giảm</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Còn nợ</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'center' }}>Trạng thái</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'center' }}>Biên lai / Phiếu thu</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'center', width: 140 }}>Thao tác</th>
                                </tr>
                            </thead>
                            <tbody>
                                {tcLoading ? (
                                    <tr>
                                        <td colSpan={11} style={{ textAlign: 'center', padding: 32, color: '#64748b' }}>
                                            <i className="fas fa-spinner fa-spin" style={{ fontSize: '1.5rem', color: '#10b981', marginBottom: 8 }}></i>
                                            <div>Đang tải sổ thu tiền bán trú...</div>
                                        </td>
                                    </tr>
                                ) : tcData.filter(h => !tcSearch || h.ho_ten.toLowerCase().includes(tcSearch.toLowerCase()) || h.lop.toLowerCase().includes(tcSearch.toLowerCase())).length === 0 ? (
                                    <tr>
                                        <td colSpan={11} style={{ textAlign: 'center', padding: 32, color: '#94a3b8' }}>
                                            Không có học sinh nào phù hợp bộ lọc.
                                        </td>
                                    </tr>
                                ) : (
                                    tcData.filter(h => !tcSearch || h.ho_ten.toLowerCase().includes(tcSearch.toLowerCase()) || h.lop.toLowerCase().includes(tcSearch.toLowerCase())).map((h, idx) => (
                                        <tr key={h.ma_hs_id} style={{ borderBottom: '1px solid #f1f5f9', background: idx % 2 === 0 ? '#fff' : '#fcfdfd' }}>
                                            <td style={{ textAlign: 'center', color: '#94a3b8', fontSize: '0.8rem' }}>{idx + 1}</td>
                                            <td style={{ fontWeight: 600, color: '#1e293b' }}>
                                                {h.ho_ten}
                                                {!h.dang_hoc && <span style={{ marginLeft: 6, fontSize: '0.7rem', color: '#dc2626', background: '#fee2e2', padding: '1px 5px', borderRadius: 4 }}>Rút bán trú</span>}
                                            </td>
                                            <td style={{ textAlign: 'center', fontWeight: 600 }}>{h.lop}</td>
                                            <td style={{ textAlign: 'center' }}>
                                                <span style={{ fontWeight: 600, color: '#047857' }}>{h.so_buoi_an}</span>
                                                <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}> / {h.tong_buoi_an}</span>
                                                {h.so_buoi_phep > 0 && <span style={{ marginLeft: 4, fontSize: '0.72rem', color: '#b45309' }}>(-{h.so_buoi_phep}p)</span>}
                                            </td>
                                            <td style={{ textAlign: 'right', fontWeight: 600 }}>{h.so_tien_phai_thu.toLocaleString('vi-VN')} đ</td>
                                            <td style={{ textAlign: 'right', fontWeight: 700, color: '#16a34a' }}>{h.so_tien_da_thu.toLocaleString('vi-VN')} đ</td>
                                            <td style={{ textAlign: 'right', color: '#b45309' }}>
                                                {h.so_tien_mien_giam > 0 ? `${h.so_tien_mien_giam.toLocaleString('vi-VN')} đ` : '-'}
                                            </td>
                                            <td style={{ textAlign: 'right', fontWeight: 700, color: h.con_lai > 0 ? '#dc2626' : '#16a34a' }}>
                                                {h.con_lai.toLocaleString('vi-VN')} đ
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                {h.trang_thai === 1 ? (
                                                    <span style={{ background: '#dcfce7', color: '#15803d', padding: '3px 8px', borderRadius: 6, fontWeight: 700, fontSize: '0.75rem' }}>✓ Đủ</span>
                                                ) : h.trang_thai === 2 ? (
                                                    <span style={{ background: '#fef3c7', color: '#b45309', padding: '3px 8px', borderRadius: 6, fontWeight: 700, fontSize: '0.75rem' }}>Một phần</span>
                                                ) : h.trang_thai === 3 ? (
                                                    <span style={{ background: '#e0e7ff', color: '#4338ca', padding: '3px 8px', borderRadius: 6, fontWeight: 700, fontSize: '0.75rem' }}>Miễn 100%</span>
                                                ) : (
                                                    <span style={{ background: '#fee2e2', color: '#b91c1c', padding: '3px 8px', borderRadius: 6, fontWeight: 700, fontSize: '0.75rem' }}>Chưa thu</span>
                                                )}
                                            </td>
                                            <td style={{ textAlign: 'center', fontSize: '0.78rem', color: '#64748b' }}>
                                                {h.so_phieu ? (
                                                    <div>
                                                        <div style={{ fontWeight: 600, color: '#334155' }}>{h.so_phieu}</div>
                                                        <div>{h.ngay_thu ? h.ngay_thu.split('-').reverse().join('/') : ''} ({h.hinh_thuc_thu === 'chuyen_khoan' ? 'CK' : 'TM'})</div>
                                                    </div>
                                                ) : '-'}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
                                                    <button
                                                        className="btn btn-sm btn-primary"
                                                        onClick={() => openThuTienModal(h)}
                                                        disabled={tcIsKhoa}
                                                        style={{ padding: '3px 8px', fontSize: '0.78rem' }}
                                                        title="Thu tiền học sinh"
                                                    >
                                                        <i className="fas fa-hand-holding-usd"></i> Thu
                                                    </button>
                                                    <button
                                                        className="btn btn-sm btn-outline"
                                                        onClick={() => openMienGiamModal(h)}
                                                        disabled={tcIsKhoa}
                                                        style={{ padding: '3px 8px', fontSize: '0.78rem' }}
                                                        title="Miễn giảm học sinh"
                                                    >
                                                        <i className="fas fa-percent"></i> Giảm
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ── MODAL XUẤT BÁO CÁO ĐIỂM DANH ĂN ── */}
            {showExportAnModal && (
                <div className="export-modal-overlay">
                    <div className="export-modal">
                        <div className="export-modal-header">
                            <div className="icon"><i className="fas fa-file-pdf"></i></div>
                            <div>
                                <h3>Xuất báo cáo điểm danh Ăn theo tháng</h3>
                                <p>Dữ liệu thực tế từ DB — số buổi bán trú tự động chính xác</p>
                            </div>
                        </div>
                        <div className="export-modal-body">
                            <div className="export-modal-group">
                                <div className="export-modal-section-title">THÁNG IN</div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <select className="export-modal-select" value={exportAnMonth} onChange={e => setExportAnMonth(Number(e.target.value))}>
                                        {[...Array(12)].map((_, i) => <option key={i + 1} value={i + 1}>Tháng {i + 1}</option>)}
                                    </select>
                                    <span style={{ color: '#64748b', fontWeight: 600 }}>/</span>
                                    <select className="export-modal-select" value={exportAnYear} onChange={e => setExportAnYear(Number(e.target.value))}>
                                        {[...Array(5)].map((_, i) => { const y = new Date().getFullYear() - 2 + i; return <option key={y} value={y}>{y}</option>; })}
                                    </select>
                                </div>
                                <p style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 8 }}>
                                    <i className="fas fa-info-circle" style={{ color: '#6366f1' }}></i> Số buổi bán trú tự động lấy từ lịch phân công thực tế — ngày nghỉ được loại tự động.
                                </p>
                            </div>
                            <div className="export-modal-group">
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                    <div className="export-modal-section-title" style={{ margin: 0 }}>
                                        <i className="fas fa-calendar-week" style={{ color: '#6366f1' }}></i> CHỌN TUẦN IN
                                    </div>
                                    <div style={{ display: 'flex', gap: 6 }}>
                                        <button style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: 4, border: '1px solid #6366f1', background: '#eef2ff', color: '#4f46e5', cursor: 'pointer', fontWeight: 600 }}
                                            onClick={() => setExportAnWeeksActive(weekLabelsAn.map((_, i) => i))}>Chọn tất cả</button>
                                        <button style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: 4, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', cursor: 'pointer' }}
                                            onClick={() => setExportAnWeeksActive([])}>Bỏ chọn</button>
                                    </div>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px' }}>
                                    {weekLabelsAn.map((lbl, wIndex) => {
                                        const active = exportAnWeeksActive.includes(wIndex);
                                        return (
                                            <label key={wIndex} style={{
                                                display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px',
                                                borderRadius: 7, cursor: 'pointer', userSelect: 'none',
                                                background: active ? '#eef2ff' : '#f8fafc',
                                                border: `1.5px solid ${active ? '#6366f1' : '#e2e8f0'}`,
                                                fontWeight: active ? 600 : 400, color: active ? '#4f46e5' : '#64748b',
                                            }}>
                                                <input type="checkbox" checked={active} style={{ accentColor: '#6366f1' }}
                                                    onChange={e => {
                                                        if (e.target.checked) setExportAnWeeksActive(prev => [...prev, wIndex]);
                                                        else setExportAnWeeksActive(prev => prev.filter(w => w !== wIndex));
                                                    }} />
                                                <span style={{ fontSize: '0.82rem' }}>
                                                    <span style={{ fontWeight: 700 }}>{lbl.split(':')[0]}</span>
                                                    <span style={{ fontWeight: 400, fontSize: '0.75rem', marginLeft: 4, color: active ? '#6366f1' : '#94a3b8' }}>{lbl.split(': ')[1]}</span>
                                                </span>
                                                {!active && <span style={{ marginLeft: 'auto', fontSize: '0.68rem', background: '#fee2e2', color: '#dc2626', padding: '1px 5px', borderRadius: 3, fontWeight: 600 }}>Nghỉ</span>}
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                            <div className="export-modal-group">
                                <div className="export-room-header">
                                    <div className="export-modal-section-title" style={{ margin: 0 }}>CHỌN PHÒNG</div>
                                    <div className="export-room-actions">
                                        <button onClick={() => setExportAnRooms(exportAnPhongList.map(p => p.ma_phong))}>Chọn tất cả</button>
                                        <div className="divider"></div>
                                        <button className="deselect" onClick={() => setExportAnRooms([])}>Bỏ chọn</button>
                                    </div>
                                </div>
                                <div className="export-room-grid">
                                    {exportAnPhongList.map(p => (
                                        <div key={p.ma_phong}
                                            className={`export-room-pill ${exportAnRooms.includes(p.ma_phong) ? 'selected' : ''}`}
                                            onClick={() => setExportAnRooms(prev => prev.includes(p.ma_phong) ? prev.filter(r => r !== p.ma_phong) : [...prev, p.ma_phong])}>
                                            {p.ma_phong}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                        <div className="export-modal-footer">
                            <button className="btn btn-outline" onClick={() => setShowExportAnModal(false)}>Hủy</button>
                            <button className="btn btn-success" onClick={exportBaoCaoAnExcel} disabled={exportingAn} style={{ background: '#10b981', borderColor: '#10b981' }}>
                                {exportingAn ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-file-excel"></i>} Xuất Excel
                            </button>
                            <button className="btn btn-primary" onClick={exportBaoCaoAnPDF} disabled={exportingAn} style={{ background: '#ef4444', borderColor: '#ef4444' }}>
                                {exportingAn ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-file-pdf"></i>} Xuất PDF
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* ── MODAL XUẤT BÁO CÁO ĐIỂM DANH NGỦ ── */}
            {showExportNguModal && (
                <div className="export-modal-overlay">
                    <div className="export-modal">
                        <div className="export-modal-header" style={{ background: 'linear-gradient(90deg, #6366f1, #8b5cf6)' }}>
                            <div className="icon"><i className="fas fa-bed"></i></div>
                            <div>
                                <h3>Xuất báo cáo điểm danh Ngủ theo tháng</h3>
                                <p>Dữ liệu thực tế từ DB — số buổi bán trú tự động chính xác</p>
                            </div>
                        </div>
                        <div className="export-modal-body">
                            <div className="export-modal-group">
                                <div className="export-modal-section-title">THÁNG IN</div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <select className="export-modal-select" value={exportNguMonth} onChange={e => setExportNguMonth(Number(e.target.value))}>
                                        {[...Array(12)].map((_, i) => <option key={i + 1} value={i + 1}>Tháng {i + 1}</option>)}
                                    </select>
                                    <span style={{ color: '#64748b', fontWeight: 600 }}>/</span>
                                    <select className="export-modal-select" value={exportNguYear} onChange={e => setExportNguYear(Number(e.target.value))}>
                                        {[...Array(5)].map((_, i) => { const y = new Date().getFullYear() - 2 + i; return <option key={y} value={y}>{y}</option>; })}
                                    </select>
                                </div>
                                <p style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 8 }}>
                                    <i className="fas fa-info-circle" style={{ color: '#8b5cf6' }}></i> Số buổi bán trú tự động lấy từ lịch phân công thực tế — ngày nghỉ được loại tự động.
                                </p>
                            </div>
                            <div className="export-modal-group">
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                    <div className="export-modal-section-title" style={{ margin: 0 }}>
                                        <i className="fas fa-calendar-week" style={{ color: '#8b5cf6' }}></i> CHỌN TUẦN IN
                                    </div>
                                    <div style={{ display: 'flex', gap: 6 }}>
                                        <button style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: 4, border: '1px solid #8b5cf6', background: '#f5f3ff', color: '#7c3aed', cursor: 'pointer', fontWeight: 600 }}
                                            onClick={() => setExportNguWeeksActive(weekLabelsNgu.map((_, i) => i))}>Chọn tất cả</button>
                                        <button style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: 4, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', cursor: 'pointer' }}
                                            onClick={() => setExportNguWeeksActive([])}>Bỏ chọn</button>
                                    </div>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px' }}>
                                    {weekLabelsNgu.map((lbl, wIndex) => {
                                        const active = exportNguWeeksActive.includes(wIndex);
                                        return (
                                            <label key={wIndex} style={{
                                                display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px',
                                                borderRadius: 7, cursor: 'pointer', userSelect: 'none',
                                                background: active ? '#f5f3ff' : '#f8fafc',
                                                border: `1.5px solid ${active ? '#8b5cf6' : '#e2e8f0'}`,
                                                fontWeight: active ? 600 : 400, color: active ? '#7c3aed' : '#64748b',
                                            }}>
                                                <input type="checkbox" checked={active} style={{ accentColor: '#8b5cf6' }}
                                                    onChange={e => {
                                                        if (e.target.checked) setExportNguWeeksActive(prev => [...prev, wIndex]);
                                                        else setExportNguWeeksActive(prev => prev.filter(w => w !== wIndex));
                                                    }} />
                                                <span style={{ fontSize: '0.82rem' }}>
                                                    <span style={{ fontWeight: 700 }}>{lbl.split(':')[0]}</span>
                                                    <span style={{ fontWeight: 400, fontSize: '0.75rem', marginLeft: 4, color: active ? '#8b5cf6' : '#94a3b8' }}>{lbl.split(': ')[1]}</span>
                                                </span>
                                                {!active && <span style={{ marginLeft: 'auto', fontSize: '0.68rem', background: '#fee2e2', color: '#dc2626', padding: '1px 5px', borderRadius: 3, fontWeight: 600 }}>Nghỉ</span>}
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                            <div className="export-modal-group">
                                <div className="export-room-header">
                                    <div className="export-modal-section-title" style={{ margin: 0 }}>CHỌN PHÒNG NGỦ</div>
                                    <div className="export-room-actions">
                                        <button onClick={() => setExportNguRooms(exportNguPhongList.map(p => p.ma_phong))}>Chọn tất cả</button>
                                        <div className="divider"></div>
                                        <button className="deselect" onClick={() => setExportNguRooms([])}>Bỏ chọn</button>
                                    </div>
                                </div>
                                <div className="export-room-grid">
                                    {exportNguPhongList.map(p => (
                                        <div key={p.ma_phong}
                                            className={`export-room-pill ${exportNguRooms.includes(p.ma_phong) ? 'selected' : ''}`}
                                            onClick={() => setExportNguRooms(prev => prev.includes(p.ma_phong) ? prev.filter(r => r !== p.ma_phong) : [...prev, p.ma_phong])}>
                                            {p.ma_phong}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                        <div className="export-modal-footer">
                            <button className="btn btn-outline" onClick={() => setShowExportNguModal(false)}>Hủy</button>
                            <button className="btn btn-success" onClick={exportBaoCaoNguExcel} disabled={exportingNgu} style={{ background: '#10b981', borderColor: '#10b981' }}>
                                {exportingNgu ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-file-excel"></i>} Xuất Excel
                            </button>
                            <button className="btn btn-primary" onClick={exportBaoCaoNguPDF} disabled={exportingNgu} style={{ background: '#ef4444', borderColor: '#ef4444' }}>
                                {exportingNgu ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-file-pdf"></i>} Xuất PDF
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL TỔNG HỢP THEO LỚP ── */}
            {showTongHopLopModal && (
                <div className="export-modal-overlay">
                    <div className="export-modal" style={{ maxWidth: 680, width: '95%', borderRadius: 16, overflow: 'hidden', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
                        <div className="export-modal-header" style={{ background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)', padding: '16px 22px', borderBottom: 'none' }}>
                            <div className="icon" style={{ background: 'rgba(255,255,255,0.2)', color: '#fff', width: 44, height: 44, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.25rem', backdropFilter: 'blur(4px)' }}>
                                <i className="fas fa-file-invoice-dollar"></i>
                            </div>
                            <div>
                                <h3 style={{ color: '#fff', fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>Tổng hợp chuyên cần &amp; thu tiền theo Lớp</h3>
                                <p style={{ color: 'rgba(255,255,255,0.9)', fontSize: '0.82rem', margin: '3px 0 0 0' }}>Xuất bảng tổng hợp ăn/ngủ thực tế, vắng, phép từng học sinh theo lớp</p>
                            </div>
                        </div>
                        <div className="export-modal-body" style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '80vh', overflowY: 'auto' }}>
                            {/* BỘ CHUYỂN ĐỔI CHẾ ĐỘ: CHU KỲ 4 TUẦN vs THEO THÁNG */}
                            <div style={{ display: 'flex', background: '#f1f5f9', padding: 4, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                                <button
                                    type="button"
                                    onClick={() => handleThLopCheDoChange('dot')}
                                    style={{
                                        flex: 1,
                                        padding: '9px 14px',
                                        borderRadius: 8,
                                        border: 'none',
                                        fontSize: '0.88rem',
                                        fontWeight: thLopCheDo === 'dot' ? 700 : 500,
                                        background: thLopCheDo === 'dot' ? '#10b981' : 'transparent',
                                        color: thLopCheDo === 'dot' ? '#fff' : '#475569',
                                        cursor: 'pointer',
                                        transition: 'all 0.2s ease',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 6,
                                        boxShadow: thLopCheDo === 'dot' ? '0 2px 6px rgba(16,185,129,0.3)' : 'none'
                                    }}
                                >
                                    <i className="fas fa-sync-alt"></i> Chu kỳ 4 tuần (Thanh toán 1 lần)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleThLopCheDoChange('thang')}
                                    style={{
                                        flex: 1,
                                        padding: '9px 14px',
                                        borderRadius: 8,
                                        border: 'none',
                                        fontSize: '0.88rem',
                                        fontWeight: thLopCheDo === 'thang' ? 700 : 500,
                                        background: thLopCheDo === 'thang' ? '#10b981' : 'transparent',
                                        color: thLopCheDo === 'thang' ? '#fff' : '#475569',
                                        cursor: 'pointer',
                                        transition: 'all 0.2s ease',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 6,
                                        boxShadow: thLopCheDo === 'thang' ? '0 2px 6px rgba(16,185,129,0.3)' : 'none'
                                    }}
                                >
                                    <i className="fas fa-calendar-alt"></i> Theo Tháng dương lịch
                                </button>
                            </div>

                            {/* CHỌN ĐỢT HOẶC CHỌN THÁNG + CHỌN LỚP */}
                            <div style={{ display: 'grid', gridTemplateColumns: '1.8fr 1fr', gap: 14, alignItems: 'flex-start' }}>
                                {thLopCheDo === 'dot' ? (
                                    <div>
                                        <div className="export-modal-section-title" style={{ marginBottom: 6, fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                                            <i className="fas fa-clock" style={{ color: '#10b981' }}></i> CHỌN ĐỢT THANH TOÁN
                                            <span style={{ fontSize: '0.7rem', color: '#059669', background: '#ecfdf5', padding: '1px 6px', borderRadius: 4, fontWeight: 600 }}>4 tuần/đợt</span>
                                        </div>
                                        <select
                                            value={thLopDotSelected}
                                            onChange={e => handleThLopDotChange(e.target.value)}
                                            style={{
                                                width: '100%',
                                                padding: '9px 12px',
                                                borderRadius: 8,
                                                border: '1.5px solid #10b981',
                                                fontFamily: 'inherit',
                                                fontSize: '0.9rem',
                                                fontWeight: 600,
                                                background: '#fff',
                                                color: '#065f46',
                                                outline: 'none',
                                                cursor: 'pointer',
                                                boxShadow: '0 1px 2px rgba(16,185,129,0.08)'
                                            }}
                                        >
                                            {dotThanhToanConfig.map(d => (
                                                <option key={d.dot} value={d.dot}>
                                                    {d.label} {d.is_khoa ? '🔒 (Đã khóa sổ)' : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                ) : (
                                    <div>
                                        <div className="export-modal-section-title" style={{ marginBottom: 6, fontSize: '0.78rem' }}>
                                            <i className="fas fa-calendar-alt" style={{ color: '#10b981' }}></i> CHỌN THÁNG DƯƠNG LỊCH
                                        </div>
                                        <input
                                            type="month"
                                            value={thLopMonth}
                                            onChange={e => handleThLopMonthChange(e.target.value)}
                                            style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontFamily: 'inherit', fontSize: '0.95rem', fontWeight: 600, outline: 'none' }}
                                        />
                                    </div>
                                )}

                                <div>
                                    <div className="export-modal-section-title" style={{ marginBottom: 6, fontSize: '0.78rem' }}>
                                        <i className="fas fa-chalkboard-teacher" style={{ color: '#10b981' }}></i> CHỌN LỚP
                                    </div>
                                    <select
                                        value={thLopSelected}
                                        onChange={e => setThLopSelected(e.target.value)}
                                        disabled={!thLopData || loadingThLop}
                                        style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontFamily: 'inherit', fontSize: '0.92rem', fontWeight: 600, background: !thLopData ? '#f8fafc' : '#fff', color: '#1e293b', outline: 'none', cursor: 'pointer' }}
                                    >
                                        <option value="">-- Tất cả các lớp --</option>
                                        {thLopData && [...new Set(thLopData.data.map(h => h.lop))].sort().map(l => <option key={l} value={l}>Lớp {l}</option>)}
                                    </select>
                                </div>
                            </div>

                            {/* THÔNG TIN CHU KỲ 4 TUẦN */}
                            {thLopCheDo === 'dot' && (
                                <div style={{ background: 'linear-gradient(135deg, #ecfdf5, #f0fdf4)', border: '1px solid #a7f3d0', borderRadius: 10, padding: '10px 14px', fontSize: '0.84rem', color: '#065f46', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 1px 2px rgba(16,185,129,0.05)' }}>
                                    <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#d1fae5', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                        <i className="fas fa-check" style={{ fontSize: '0.8rem', color: '#059669' }}></i>
                                    </div>
                                    <div style={{ lineHeight: 1.45 }}>
                                        <strong style={{ color: '#047857' }}>Đợt {thLopDotSelected}:</strong> Chu kỳ thanh toán 4 tuần từ <strong style={{ color: '#0f172a' }}>{formatDateDMY(thLopTuNgay)}</strong> đến <strong style={{ color: '#0f172a' }}>{formatDateDMY(thLopDenNgay)}</strong> <span style={{ color: '#64748b' }}>(thanh toán 1 lần trọn vẹn theo chu kỳ 4 tuần).</span>
                                    </div>
                                </div>
                            )}

                            {/* KHOẢNG NGÀY THỰC TẾ */}
                            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, padding: '12px 16px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                    <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.3px', display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <i className="fas fa-calendar-week" style={{ color: '#0ea5e9' }}></i> KHOẢNG NGÀY TÍNH TOÁN CỤ THỂ
                                    </div>
                                    <div style={{ display: 'flex', gap: 8 }}>
                                        <button
                                            type="button"
                                            onClick={handleAdd4Weeks}
                                            title="Tự động tính đến ngày thứ Sáu sau đúng 4 tuần"
                                            style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: 6, border: '1px solid #bae6fd', background: '#f0f9ff', color: '#0284c7', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4, transition: 'all 0.15s ease' }}
                                        >
                                            <i className="fas fa-plus-circle"></i> Tròn 4 tuần (20 ngày)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleApplyThLopPreset('month')}
                                            style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', cursor: 'pointer', fontWeight: 600, transition: 'all 0.15s ease' }}
                                        >
                                            Tròn tháng
                                        </button>
                                    </div>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 12, alignItems: 'center' }}>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: 4 }}>
                                            <i className="fas fa-play" style={{ fontSize: '0.65rem', color: '#0ea5e9', marginRight: 4 }}></i>Từ ngày:
                                        </label>
                                        <input
                                            type="date"
                                            value={thLopTuNgay}
                                            onChange={e => {
                                                setThLopTuNgay(e.target.value);
                                                fetchThLop(thLopMonth, undefined, e.target.value, thLopDenNgay);
                                            }}
                                            style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.92rem', fontWeight: 600, color: '#1e293b', background: '#fff', outline: 'none' }}
                                        />
                                    </div>
                                    <div style={{ paddingTop: 18, color: '#94a3b8', fontSize: '1.1rem', fontWeight: 'bold' }}>
                                        →
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', display: 'block', marginBottom: 4 }}>
                                            <i className="fas fa-flag-checkered" style={{ fontSize: '0.65rem', color: '#10b981', marginRight: 4 }}></i>Đến ngày:
                                        </label>
                                        <input
                                            type="date"
                                            value={thLopDenNgay}
                                            onChange={e => {
                                                setThLopDenNgay(e.target.value);
                                                fetchThLop(thLopMonth, undefined, thLopTuNgay, e.target.value);
                                            }}
                                            style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.92rem', fontWeight: 600, color: '#1e293b', background: '#fff', outline: 'none' }}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* THÔNG TIN TIỀN ĂN (LẤY TỪ THIẾT LẬP) */}
                            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, padding: '10px 16px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div style={{ fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <i className="fas fa-utensils" style={{ color: '#10b981' }}></i> Tiền ăn Học sinh (Từ Thiết lập)
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                                        <span style={{ fontSize: '1.25rem', fontWeight: 800, color: '#047857' }}>
                                            {(thLopDonGiaAn || 38000).toLocaleString('vi-VN')}
                                        </span>
                                        <span style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 600 }}>đ/ngày</span>
                                        <span style={{ fontSize: '0.72rem', background: '#ecfdf5', color: '#059669', padding: '2px 8px', borderRadius: 20, border: '1px solid #a7f3d0', fontWeight: 600 }}>
                                            <i className="fas fa-check-circle" style={{ marginRight: 3 }}></i> Cố định từ Thiết lập
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {thLopData?.chua_chot_error && (
                                <div style={{ background: '#fef2f2', border: '1.5px solid #fecaca', borderRadius: 12, padding: '12px 16px', color: '#991b1b' }}>
                                    <div style={{ fontWeight: 800, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                        <i className="fas fa-lock" style={{ color: '#dc2626' }}></i>
                                        <span>CHƯA CHỐT ĐIỂM DANH ĐẦY ĐỦ — CHƯA THỂ TÍNH TIỀN HỌC SINH</span>
                                    </div>
                                    <div style={{ fontSize: '0.82rem', whiteSpace: 'pre-line', lineHeight: 1.5, color: '#7f1d1d' }}>
                                        {thLopData.chua_chot_error}
                                    </div>
                                </div>
                            )}

                            {thLopData && !thLopData.chua_chot_error && (
                                <div style={{ background: 'linear-gradient(135deg, #f0fdf4, #ecfdf5)', border: '1px solid #bbf7d0', borderRadius: 12, padding: '12px 16px' }}>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, textAlign: 'center' }}>
                                        <div style={{ background: '#fff', padding: '8px 10px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                                            <div style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 600 }}>Số buổi ăn</div>
                                            <div style={{ color: '#0ea5e9', fontSize: '1.1rem', fontWeight: 800 }}>{thLopData.tong_buoi_an}</div>
                                        </div>
                                        <div style={{ background: '#fff', padding: '8px 10px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                                            <div style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 600 }}>Đơn giá ăn</div>
                                            <div style={{ color: '#059669', fontSize: '1.1rem', fontWeight: 800 }}>{(thLopDonGiaAn || 0).toLocaleString('vi-VN')}đ</div>
                                        </div>
                                        <div style={{ background: '#fff', padding: '8px 10px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                                            <div style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 600 }}>Tổng HS</div>
                                            <div style={{ color: '#0f172a', fontSize: '1.1rem', fontWeight: 800 }}>{thLopData.data?.length || 0}</div>
                                        </div>
                                        <div style={{ background: '#fff', padding: '8px 10px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                                            <div style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 600 }}>Tiền/HS (chu kỳ)</div>
                                            <div style={{ color: '#dc2626', fontSize: '1.1rem', fontWeight: 800 }}>{((thLopData.tong_buoi_an || 0) * (thLopDonGiaAn || 0)).toLocaleString('vi-VN')}đ</div>
                                        </div>
                                    </div>
                                    <div style={{ marginTop: 8, fontSize: '0.8rem', color: '#059669', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 500 }}>
                                        <i className="fas fa-check-circle" style={{ color: '#10b981' }}></i> Dữ liệu sẵn sàng — chuẩn bị xuất {thLopSelected ? `Lớp ${thLopSelected}` : `${[...new Set((thLopData.data || []).map(h => h.lop))].length} lớp`} (Mẫu thu tiền ăn bán trú)
                                    </div>
                                </div>
                            )}

                            <div style={{ fontSize: '0.78rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: 6 }}>
                                <i className="fas fa-info-circle" style={{ color: '#10b981' }}></i> Mẫu xuất bảng thống kê thu tiền ăn bán trú (STT, Lớp, Mã BT, Họ tên ABC, Tổng số buổi, Số ngày thực tế tính ăn, Phép, Thành tiền, Ghi chú).
                            </div>
                        </div>
                        <div className="export-modal-footer" style={{ padding: '14px 22px', background: '#f8fafc', borderTop: '1px solid #f1f5f9' }}>
                            <button className="btn btn-outline" onClick={() => setShowTongHopLopModal(false)} style={{ borderRadius: 8, height: 40, padding: '0 18px', fontWeight: 600 }}>Hủy</button>
                            <button className="btn btn-success" onClick={exportThLopExcel} disabled={!thLopData || Boolean(thLopData?.chua_chot_error) || loadingThLop} style={{ background: '#10b981', borderColor: '#10b981', borderRadius: 8, height: 40, padding: '0 20px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <i className="fas fa-file-excel"></i> Xuất Excel
                            </button>
                            <button className="btn btn-primary" onClick={() => { exportThLopPDF(); }} disabled={!thLopData || Boolean(thLopData?.chua_chot_error) || loadingThLop} style={{ background: '#ef4444', borderColor: '#ef4444', borderRadius: 8, height: 40, padding: '0 20px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <i className="fas fa-file-pdf"></i> Xuất PDF
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL CHỌN NGÀY ĐẶC BIỆT */}
            {showSpecialModal && (
                <div className="export-modal-overlay">
                    <div className="export-modal" style={{ maxWidth: 420 }}>
                        <div className="export-modal-header">
                            <div className="icon" style={{
                                background: specialLoai === 'an'
                                    ? 'linear-gradient(135deg,#f59e0b,#fbbf24)'
                                    : 'linear-gradient(135deg,#6c5ce7,#a29bfe)'
                            }}>
                                <i className={specialLoai === 'an' ? 'fas fa-utensils' : 'fas fa-bed'}></i>
                            </div>
                            <div>
                                <h3>In ngày đặc biệt – Điểm danh {specialLoai === 'an' ? 'Ăn' : 'Ngủ'}</h3>
                                <p>Chọn ngày để xuất danh sách học sinh ngày đặc biệt</p>
                            </div>
                        </div>
                        <div className="export-modal-body">
                            <div className="export-modal-group">
                                <div className="export-modal-section-title">
                                    <i className="fas fa-calendar-day" style={{ color: specialLoai === 'an' ? '#f59e0b' : '#6c5ce7' }}></i> CHỌN NGÀY
                                </div>
                                <input
                                    type="date"
                                    value={specialDate}
                                    onChange={e => setSpecialDate(e.target.value)}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #e2e8f0', fontFamily: 'inherit', fontSize: '1rem' }}
                                />
                                <div style={{ marginTop: 8, fontSize: '0.82rem', color: '#64748b' }}>
                                    <i className="fas fa-info-circle"></i> Hệ thống sẽ tự động lấy cấu hình ngày đặc biệt (lớp áp dụng, phòng tạm) và điểm danh thực tế của ngày này.
                                </div>
                            </div>
                        </div>
                        <div className="export-modal-footer">
                            <button className="btn btn-outline" onClick={() => setShowSpecialModal(false)}>Hủy</button>
                            <button
                                className="btn btn-primary"
                                onClick={exportSpecialDayPDF}
                                disabled={exportingSpecial || !specialDate}
                                style={{ background: specialLoai === 'an' ? '#f59e0b' : '#6c5ce7', borderColor: specialLoai === 'an' ? '#f59e0b' : '#6c5ce7' }}
                            >
                                {exportingSpecial ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-print"></i>}
                                {exportingSpecial ? ' Đang xuất...' : ' Xuất PDF'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL IN DANH SÁCH HS VẮNG / PHÉP THEO NGÀY ── */}
            {showHsVangModal && (
                <div className="export-modal-overlay">
                    <div className="export-modal" style={{ maxWidth: 880, width: '95%' }}>
                        <div className="export-modal-header" style={{ background: 'linear-gradient(90deg, #e11d48, #f43f5e)' }}>
                            <div className="icon"><i className="fas fa-user-times"></i></div>
                            <div>
                                <h3>In danh sách Học sinh vắng &amp; phép theo ngày</h3>
                                <p>Tra cứu và in danh sách học sinh vắng ăn, vắng ngủ chi tiết từng ngày</p>
                            </div>
                        </div>
                        <div className="export-modal-body">
                            {/* Bộ lọc */}
                            <div className="export-modal-group" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                                <div>
                                    <div className="export-modal-section-title"><i className="fas fa-calendar-day" style={{ color: '#e11d48' }}></i> CHỌN NGÀY</div>
                                    <input
                                        type="date"
                                        value={hsVangDate}
                                        onChange={e => {
                                            setHsVangDate(e.target.value);
                                            fetchHsVangData(e.target.value, hsVangLoai, hsVangLop);
                                        }}
                                        style={{ width: '100%', padding: '6px 8px', borderRadius: 8, border: '1.5px solid #e2e8f0', fontFamily: 'inherit', fontSize: '0.9rem' }}
                                    />
                                </div>
                                <div>
                                    <div className="export-modal-section-title"><i className="fas fa-clock" style={{ color: '#e11d48' }}></i> BUỔI / CA</div>
                                    <select
                                        value={hsVangLoai}
                                        onChange={e => {
                                            setHsVangLoai(e.target.value);
                                            fetchHsVangData(hsVangDate, e.target.value, hsVangLop);
                                        }}
                                        style={{ width: '100%', padding: '6px 8px', borderRadius: 8, border: '1.5px solid #e2e8f0', fontFamily: 'inherit', fontSize: '0.9rem' }}
                                    >
                                        <option value="all">Tất cả (Ăn &amp; Ngủ)</option>
                                        <option value="an">Ca Ăn trưa</option>
                                        <option value="ngu">Ca Ngủ trưa</option>
                                    </select>
                                </div>
                                <div>
                                    <div className="export-modal-section-title"><i className="fas fa-chalkboard" style={{ color: '#e11d48' }}></i> LỌC LỚP</div>
                                    <select
                                        value={hsVangLop}
                                        onChange={e => {
                                            setHsVangLop(e.target.value);
                                            fetchHsVangData(hsVangDate, hsVangLoai, e.target.value);
                                        }}
                                        style={{ width: '100%', padding: '6px 8px', borderRadius: 8, border: '1.5px solid #e2e8f0', fontFamily: 'inherit', fontSize: '0.9rem' }}
                                    >
                                        <option value="">-- Tất cả các lớp --</option>
                                        {lopList.map(l => <option key={l} value={l}>{l}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <div className="export-modal-section-title"><i className="fas fa-door-open" style={{ color: '#e11d48' }}></i> LỌC PHÒNG</div>
                                    <select
                                        value={hsVangPhong}
                                        onChange={e => setHsVangPhong(e.target.value)}
                                        style={{ width: '100%', padding: '6px 8px', borderRadius: 8, border: '1.5px solid #e2e8f0', fontFamily: 'inherit', fontSize: '0.9rem' }}
                                    >
                                        <option value="">-- Tất cả các phòng --</option>
                                        {phongVangList.map(p => <option key={p} value={p}>Phòng {p}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <div className="export-modal-section-title"><i className="fas fa-filter" style={{ color: '#e11d48' }}></i> TRẠNG THÁI</div>
                                    <select
                                        value={hsVangStatus}
                                        onChange={e => setHsVangStatus(e.target.value)}
                                        style={{ width: '100%', padding: '6px 8px', borderRadius: 8, border: '1.5px solid #e2e8f0', fontFamily: 'inherit', fontSize: '0.9rem' }}
                                    >
                                        <option value="all">Tất cả (Vắng &amp; Phép)</option>
                                        <option value="vang">Chỉ vắng không phép</option>
                                        <option value="phep">Chỉ nghỉ có phép</option>
                                    </select>
                                </div>
                            </div>

                            {hsVangData?.chua_chot_error && (
                                <div style={{ background: '#fef2f2', border: '1.5px solid #fecaca', borderRadius: 10, padding: '12px 16px', marginBottom: 12, color: '#991b1b' }}>
                                    <div style={{ fontWeight: 800, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                        <i className="fas fa-lock" style={{ color: '#dc2626' }}></i>
                                        <span>CHƯA CHỐT ĐIỂM DANH ĐẦY ĐỦ — KHÔNG THỂ IN DANH SÁCH HỌC SINH</span>
                                    </div>
                                    <div style={{ fontSize: '0.82rem', whiteSpace: 'pre-line', lineHeight: 1.5, color: '#7f1d1d' }}>
                                        {hsVangData.chua_chot_error}
                                    </div>
                                </div>
                            )}

                            {/* Vùng bảng xem trước (Tách Ăn và Ngủ riêng) */}
                            <div className="export-modal-group" style={{ margin: 0 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                    <span style={{ fontWeight: 600, fontSize: '0.92rem' }}>DANH SÁCH CHI TIẾT THEO CA</span>
                                    {loadingHsVang && <span style={{ color: '#e11d48', fontSize: '0.8rem', fontWeight: 500 }}><i className="fas fa-spinner fa-spin"></i> Đang tải dữ liệu...</span>}
                                </div>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                                    {/* 1. BẢNG CA ĂN TRƯA */}
                                    {(hsVangLoai === 'all' || hsVangLoai === 'an') && (
                                        <div style={{ border: '1px solid #fecdd3', borderRadius: 8, overflow: 'hidden', flexShrink: 0, background: '#fff' }}>
                                            <div style={{ background: '#fff1f2', padding: '7px 12px', fontWeight: 'bold', color: '#b91c1c', fontSize: '0.85rem', display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #fecdd3' }}>
                                                <span><i className="fas fa-utensils"></i> {hsVangLoai === 'all' ? 'I. ' : ''}CA ĂN TRƯA ({dsHsVangAn.length} học sinh)</span>
                                                <span style={{ fontSize: '0.8rem', fontWeight: 'normal' }}>Vắng: <strong>{hsVangStats.vangAn}</strong> | Phép: <strong>{hsVangStats.phepAn}</strong></span>
                                            </div>
                                            <div style={{ maxHeight: hsVangLoai === 'all' ? 220 : 380, overflowY: 'auto', overflowX: 'auto' }}>
                                                <table className="data-table" style={{ width: '100%', fontSize: '0.82rem', margin: 0 }}>
                                                    <thead style={{ position: 'sticky', top: 0, zIndex: 2, background: '#f8fafc' }}>
                                                        <tr style={{ background: '#f8fafc' }}>
                                                            <th style={{ width: 40, textAlign: 'center', padding: '8px 6px' }}>STT</th>
                                                            <th style={{ width: 60, textAlign: 'center', padding: '8px 6px' }}>Mã BT</th>
                                                            <th style={{ padding: '8px 10px' }}>Họ và tên</th>
                                                            <th style={{ width: 45, textAlign: 'center', padding: '8px 6px' }}>GT</th>
                                                            <th style={{ width: 60, textAlign: 'center', padding: '8px 6px' }}>Lớp</th>
                                                            <th style={{ width: 70, textAlign: 'center', padding: '8px 6px' }}>Phòng ăn</th>
                                                            <th style={{ width: 95, textAlign: 'center', padding: '8px 6px' }}>Trạng thái</th>
                                                            <th style={{ padding: '8px 10px' }}>Ghi chú</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {dsHsVangAn.length === 0 ? (
                                                            <tr>
                                                                <td colSpan={8} style={{ textAlign: 'center', padding: '16px 10px', color: '#64748b' }}>
                                                                    <i className="fas fa-check-circle" style={{ color: '#10b981', marginRight: 6 }}></i>
                                                                    Không có học sinh vắng hoặc nghỉ phép ca ăn.
                                                                </td>
                                                            </tr>
                                                        ) : (
                                                            dsHsVangAn.map((s, idx) => (
                                                                <tr key={'an-' + s.id}>
                                                                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>{idx + 1}</td>
                                                                    <td style={{ textAlign: 'center', fontWeight: 600, color: '#b91c1c', padding: '6px 4px' }}>{s.id}</td>
                                                                    <td style={{ fontWeight: 600, padding: '6px 8px' }}>{s.ho_ten}</td>
                                                                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>{s.gioi_tinh === 0 ? 'Nam' : 'Nữ'}</td>
                                                                    <td style={{ textAlign: 'center', fontWeight: 600, padding: '6px 4px' }}>{s.lop}</td>
                                                                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>{s.ma_phong_an_id || '-'}</td>
                                                                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>
                                                                        {s.diem_danh_an === 1 && <span className="status-badge" style={{ background: '#fee2e2', color: '#dc2626' }}>Vắng ăn</span>}
                                                                        {s.diem_danh_an === 2 && <span className="status-badge" style={{ background: '#fef3c7', color: '#d97706' }}>Phép ăn</span>}
                                                                    </td>
                                                                    <td style={{ fontSize: '0.8rem', color: '#64748b', padding: '6px 8px' }}>{s.ghi_chu || '-'}</td>
                                                                </tr>
                                                            ))
                                                        )}
                                                    </tbody>
                                                    {dsHsVangAn.length > 0 && (
                                                        <tfoot style={{ position: 'sticky', bottom: 0, zIndex: 2, background: '#f1f5f9' }}>
                                                            <tr style={{ background: '#f1f5f9', fontWeight: 'bold' }}>
                                                                <td colSpan={6} style={{ textAlign: 'right', padding: '7px 10px' }}>TỔNG CỘNG CA ĂN:</td>
                                                                <td style={{ textAlign: 'center', color: '#b91c1c', padding: '7px 4px' }}>{dsHsVangAn.length} HS</td>
                                                                <td style={{ fontSize: '0.78rem', color: '#64748b', padding: '7px 8px' }}>Vắng: {hsVangStats.vangAn} | Phép: {hsVangStats.phepAn}</td>
                                                            </tr>
                                                        </tfoot>
                                                    )}
                                                </table>
                                            </div>
                                        </div>
                                    )}

                                    {/* 2. BẢNG CA NGỦ TRƯA */}
                                    {(hsVangLoai === 'all' || hsVangLoai === 'ngu') && (
                                        <div style={{ border: '1px solid #bfdbfe', borderRadius: 8, overflow: 'hidden', flexShrink: 0, background: '#fff' }}>
                                            <div style={{ background: '#eff6ff', padding: '7px 12px', fontWeight: 'bold', color: '#1e40af', fontSize: '0.85rem', display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #bfdbfe' }}>
                                                <span><i className="fas fa-bed"></i> {hsVangLoai === 'all' ? 'II. ' : ''}CA NGỦ TRƯA ({dsHsVangNgu.length} học sinh)</span>
                                                <span style={{ fontSize: '0.8rem', fontWeight: 'normal' }}>Vắng: <strong>{hsVangStats.vangNgu}</strong> | Phép: <strong>{hsVangStats.phepNgu}</strong></span>
                                            </div>
                                            <div style={{ maxHeight: hsVangLoai === 'all' ? 220 : 380, overflowY: 'auto', overflowX: 'auto' }}>
                                                <table className="data-table" style={{ width: '100%', fontSize: '0.82rem', margin: 0 }}>
                                                    <thead style={{ position: 'sticky', top: 0, zIndex: 2, background: '#f8fafc' }}>
                                                        <tr style={{ background: '#f8fafc' }}>
                                                            <th style={{ width: 40, textAlign: 'center', padding: '8px 6px' }}>STT</th>
                                                            <th style={{ width: 60, textAlign: 'center', padding: '8px 6px' }}>Mã BT</th>
                                                            <th style={{ padding: '8px 10px' }}>Họ và tên</th>
                                                            <th style={{ width: 45, textAlign: 'center', padding: '8px 6px' }}>GT</th>
                                                            <th style={{ width: 60, textAlign: 'center', padding: '8px 6px' }}>Lớp</th>
                                                            <th style={{ width: 70, textAlign: 'center', padding: '8px 6px' }}>Phòng ngủ</th>
                                                            <th style={{ width: 95, textAlign: 'center', padding: '8px 6px' }}>Trạng thái</th>
                                                            <th style={{ padding: '8px 10px' }}>Ghi chú</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {dsHsVangNgu.length === 0 ? (
                                                            <tr>
                                                                <td colSpan={8} style={{ textAlign: 'center', padding: '16px 10px', color: '#64748b' }}>
                                                                    <i className="fas fa-check-circle" style={{ color: '#10b981', marginRight: 6 }}></i>
                                                                    Không có học sinh vắng hoặc nghỉ phép ca ngủ.
                                                                </td>
                                                            </tr>
                                                        ) : (
                                                            dsHsVangNgu.map((s, idx) => (
                                                                <tr key={'ngu-' + s.id}>
                                                                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>{idx + 1}</td>
                                                                    <td style={{ textAlign: 'center', fontWeight: 600, color: '#b91c1c', padding: '6px 4px' }}>{s.id}</td>
                                                                    <td style={{ fontWeight: 600, padding: '6px 8px' }}>{s.ho_ten}</td>
                                                                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>{s.gioi_tinh === 0 ? 'Nam' : 'Nữ'}</td>
                                                                    <td style={{ textAlign: 'center', fontWeight: 600, padding: '6px 4px' }}>{s.lop}</td>
                                                                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>{s.ma_phong_ngu_id || '-'}</td>
                                                                    <td style={{ textAlign: 'center', padding: '6px 4px' }}>
                                                                        {s.diem_danh_ngu === 1 && <span className="status-badge" style={{ background: '#fee2e2', color: '#dc2626' }}>Vắng ngủ</span>}
                                                                        {s.diem_danh_ngu === 2 && <span className="status-badge" style={{ background: '#fef3c7', color: '#d97706' }}>Phép ngủ</span>}
                                                                    </td>
                                                                    <td style={{ fontSize: '0.8rem', color: '#64748b', padding: '6px 8px' }}>{s.ghi_chu || '-'}</td>
                                                                </tr>
                                                            ))
                                                        )}
                                                    </tbody>
                                                    {dsHsVangNgu.length > 0 && (
                                                        <tfoot style={{ position: 'sticky', bottom: 0, zIndex: 2, background: '#f1f5f9' }}>
                                                            <tr style={{ background: '#f1f5f9', fontWeight: 'bold' }}>
                                                                <td colSpan={6} style={{ textAlign: 'right', padding: '7px 10px' }}>TỔNG CỘNG CA NGỦ:</td>
                                                                <td style={{ textAlign: 'center', color: '#1e40af', padding: '7px 4px' }}>{dsHsVangNgu.length} HS</td>
                                                                <td style={{ fontSize: '0.78rem', color: '#64748b', padding: '7px 8px' }}>Vắng: {hsVangStats.vangNgu} | Phép: {hsVangStats.phepNgu}</td>
                                                            </tr>
                                                        </tfoot>
                                                    )}
                                                </table>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Khối thống kê tóm tắt (ĐƯA XUỐNG DƯỚI CÙNG THEO YÊU CẦU) */}
                            <div className="export-modal-group" style={{ background: '#fff1f2', borderRadius: 10, padding: '9px 14px', border: '1px solid #fecdd3', marginTop: 12, marginBottom: 0 }}>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', fontSize: '0.88rem' }}>
                                    <div><span style={{ color: '#64748b' }}>Tổng số HS vắng / phép:</span> <strong style={{ color: '#e11d48', fontSize: '1.08rem', marginLeft: 4 }}>{hsVangStats.totalUnique}</strong> HS</div>
                                    <span style={{ color: '#cbd5e1' }}>|</span>
                                    <div><span style={{ color: '#64748b' }}>Vắng ăn:</span> <strong style={{ color: '#dc2626', marginLeft: 3 }}>{hsVangStats.vangAn}</strong></div>
                                    <div><span style={{ color: '#64748b' }}>Phép ăn:</span> <strong style={{ color: '#d97706', marginLeft: 3 }}>{hsVangStats.phepAn}</strong></div>
                                    <span style={{ color: '#cbd5e1' }}>|</span>
                                    <div><span style={{ color: '#64748b' }}>Vắng ngủ:</span> <strong style={{ color: '#dc2626', marginLeft: 3 }}>{hsVangStats.vangNgu}</strong></div>
                                    <div><span style={{ color: '#64748b' }}>Phép ngủ:</span> <strong style={{ color: '#d97706', marginLeft: 3 }}>{hsVangStats.phepNgu}</strong></div>
                                </div>
                            </div>
                        </div>
                        <div className="export-modal-footer">
                            <button className="btn btn-outline" onClick={() => setShowHsVangModal(false)}>Đóng</button>
                            <button
                                className="btn btn-success"
                                onClick={exportHsVangExcel}
                                disabled={((hsVangLoai === 'all' || hsVangLoai === 'an' ? dsHsVangAn.length : 0) + (hsVangLoai === 'all' || hsVangLoai === 'ngu' ? dsHsVangNgu.length : 0)) === 0}
                                style={{ background: '#10b981', borderColor: '#10b981' }}
                            >
                                <i className="fas fa-file-excel"></i> Xuất Excel
                            </button>
                            <button
                                className="btn btn-primary"
                                onClick={printHsVangPDF}
                                disabled={((hsVangLoai === 'all' || hsVangLoai === 'an' ? dsHsVangAn.length : 0) + (hsVangLoai === 'all' || hsVangLoai === 'ngu' ? dsHsVangNgu.length : 0)) === 0}
                                style={{ background: '#e11d48', borderColor: '#e11d48' }}
                            >
                                <i className="fas fa-print"></i> In danh sách (A4)
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL BÁO CÁO SUẤT ĂN BÊN CUNG CẤP ── */}
            {showSuatAnModal && (
                <div className="export-modal-overlay">
                    <div className="export-modal" style={{ maxWidth: 880, width: '95vw' }}>
                        <div className="export-modal-header" style={{ background: 'linear-gradient(90deg,#ea580c,#c2410c)' }}>
                            <div className="icon"><i className="fas fa-utensils"></i></div>
                            <div>
                                <h3>Tổng hợp Số lượng Suất ăn Bên Cung Cấp</h3>
                                <p>Báo cáo đối soát suất ăn hàng ngày theo tháng (Mẫu chuẩn có Quốc hiệu - Tiêu ngữ)</p>
                            </div>
                        </div>
                        <div className="export-modal-body" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
                            {/* Hàng chọn tháng & khoảng ngày đối soát */}
                            <div style={{ background: '#fff7ed', padding: '12px 14px', borderRadius: 8, border: '1px solid #fed7aa', marginBottom: 14 }}>
                                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <label style={{ fontWeight: 700, fontSize: '0.88rem', color: '#9a3412', whiteSpace: 'nowrap' }}>
                                            <i className="fas fa-calendar-alt"></i> Tháng Báo Cáo:
                                        </label>
                                        <select
                                            className="export-modal-select"
                                            style={{ padding: '6px 10px', borderRadius: 6, border: '1.5px solid #fdba74', fontWeight: 600 }}
                                            value={suatAnMonth}
                                            onChange={e => handleSuatAnMonthChange(Number(e.target.value), suatAnYear)}
                                        >
                                            {[...Array(12)].map((_, i) => <option key={i + 1} value={i + 1}>Tháng {i + 1}</option>)}
                                        </select>
                                        <span style={{ color: '#9a3412', fontWeight: 700 }}>/</span>
                                        <select
                                            className="export-modal-select"
                                            style={{ padding: '6px 10px', borderRadius: 6, border: '1.5px solid #fdba74', fontWeight: 600 }}
                                            value={suatAnYear}
                                            onChange={e => handleSuatAnMonthChange(suatAnMonth, Number(e.target.value))}
                                        >
                                            {[...Array(5)].map((_, i) => { const y = new Date().getFullYear() - 2 + i; return <option key={y} value={y}>{y}</option>; })}
                                        </select>
                                    </div>

                                    <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <span style={{ fontSize: '0.82rem', color: '#15803d', background: '#dcfce7', padding: '4px 10px', borderRadius: 20, fontWeight: 600, border: '1px solid #bbf7d0' }}>
                                            <i className="fas fa-lock" style={{ marginRight: 5 }}></i> Số liệu tự động lấy từ CSDL điểm danh (Cố định)
                                        </span>
                                    </div>
                                </div>

                                {/* Hàng chọn khoảng ngày đối soát thực tế */}
                                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', paddingTop: 8, borderTop: '1px dashed #fdba74' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#c2410c', whiteSpace: 'nowrap' }}>Từ ngày:</label>
                                        <input
                                            type="date"
                                            value={suatAnTuNgay}
                                            onChange={e => setSuatAnTuNgay(e.target.value)}
                                            onKeyDown={e => {
                                                if (e.key === 'Enter') fetchSuatAnData(suatAnMonth, suatAnYear, suatAnTuNgay, suatAnDenNgay);
                                            }}
                                            style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600 }}
                                        />
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#c2410c', whiteSpace: 'nowrap' }}>Đến ngày:</label>
                                        <input
                                            type="date"
                                            value={suatAnDenNgay}
                                            onChange={e => setSuatAnDenNgay(e.target.value)}
                                            onKeyDown={e => {
                                                if (e.key === 'Enter') fetchSuatAnData(suatAnMonth, suatAnYear, suatAnTuNgay, suatAnDenNgay);
                                            }}
                                            style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600 }}
                                        />
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => fetchSuatAnData(suatAnMonth, suatAnYear, suatAnTuNgay, suatAnDenNgay)}
                                        style={{ padding: '5px 12px', fontSize: '0.82rem', background: '#ea580c', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 700 }}
                                        title="Tải lại số liệu điểm danh theo khoảng ngày"
                                    >
                                        <i className="fas fa-sync-alt" style={{ marginRight: 5 }}></i> Lấy số liệu
                                    </button>

                                    <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
                                        <button
                                            type="button"
                                            onClick={handleResetSuatAnFullMonth}
                                            style={{ padding: '4px 10px', fontSize: '0.78rem', background: '#fff', border: '1px solid #cbd5e1', color: '#475569', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}
                                            title="Đặt lại khoảng thời gian về ngày 01 đến ngày cuối tháng"
                                        >
                                            <i className="fas fa-calendar-day" style={{ marginRight: 4 }}></i> Ngày 01 - cuối tháng
                                        </button>
                                    </div>
                                </div>

                                <div style={{ marginTop: 6, fontSize: '0.76rem', color: '#78350f', fontStyle: 'italic' }}>
                                    <i className="fas fa-info-circle" style={{ marginRight: 4 }}></i>
                                    Khoảng thời gian: từ <strong>{formatDateDMY(suatAnTuNgay)}</strong> đến <strong>{formatDateDMY(suatAnDenNgay)}</strong>.
                                </div>
                            </div>

                            {suatAnData?.chua_chot_error && (
                                <div style={{ background: '#fef2f2', border: '1.5px solid #fecaca', borderRadius: 10, padding: '12px 16px', marginBottom: 14, color: '#991b1b' }}>
                                    <div style={{ fontWeight: 800, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                        <i className="fas fa-lock" style={{ color: '#dc2626' }}></i>
                                        <span>CHƯA CHỐT ĐIỂM DANH ĐẦY ĐỦ — CHƯA THỂ THỐNG KÊ / ĐỐI SOÁT SUẤT ĂN THÁNG</span>
                                    </div>
                                    <div style={{ fontSize: '0.82rem', whiteSpace: 'pre-line', lineHeight: 1.5, color: '#7f1d1d' }}>
                                        {suatAnData.chua_chot_error}
                                    </div>
                                </div>
                            )}

                            {/* Thống kê tóm tắt nhanh */}
                            {suatAnData && (
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 14 }}>
                                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', textAlign: 'center' }}>
                                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Số ngày bán trú</div>
                                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0ea5e9' }}>{suatAnRows.length} ngày</div>
                                    </div>
                                    <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 8, padding: '8px 12px', textAlign: 'center' }}>
                                        <div style={{ fontSize: '0.75rem', color: '#c2410c' }}>Tổng suất ăn tháng</div>
                                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#ea580c' }}>
                                            {suatAnRows.reduce((s, r) => s + (Number(r.sl_suat_an) || 0), 0).toLocaleString('vi-VN')}
                                        </div>
                                    </div>
                                    <div style={{ background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 8, padding: '8px 12px', textAlign: 'center' }}>
                                        <div style={{ fontSize: '0.75rem', color: '#92400e' }}>Tổng lượt vắng (phép)</div>
                                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#d97706' }}>
                                            {suatAnRows.reduce((s, r) => s + (Number(r.hs_phep) || 0), 0).toLocaleString('vi-VN')}
                                        </div>
                                    </div>
                                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '8px 12px', textAlign: 'center' }}>
                                        <div style={{ fontSize: '0.75rem', color: '#166534' }}>TB suất ăn / ngày</div>
                                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#16a34a' }}>
                                            {suatAnRows.length > 0 ? Math.round(suatAnRows.reduce((s, r) => s + (Number(r.sl_suat_an) || 0), 0) / suatAnRows.length).toLocaleString('vi-VN') : 0}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Bảng xem trước & chỉnh sửa trực tiếp */}
                            <div style={{ marginBottom: 14 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e293b' }}>
                                        <i className="fas fa-table" style={{ color: '#ea580c', marginRight: 6 }}></i>
                                        BẢNG TỔNG HỢP SỐ LIỆU TỪ CSDL ĐIỂM DANH:
                                    </span>
                                    {suatAnLoading && <span style={{ fontSize: '0.82rem', color: '#ea580c' }}><i className="fas fa-spinner fa-spin"></i> Đang tải dữ liệu...</span>}
                                </div>

                                <div style={{ maxHeight: '280px', overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: 8 }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                                        <thead>
                                            <tr style={{ background: '#f1f5f9', borderBottom: '2px solid #cbd5e1', textAlign: 'center', fontWeight: 700, position: 'sticky', top: 0, zIndex: 2 }}>
                                                <th style={{ padding: '8px 4px', width: 50, borderRight: '1px solid #cbd5e1' }}>STT</th>
                                                <th style={{ padding: '8px 6px', width: 120, borderRight: '1px solid #cbd5e1' }}>NGÀY THÁNG</th>
                                                <th style={{ padding: '8px 6px', width: 130, borderRight: '1px solid #cbd5e1', color: '#ea580c' }}>SL SUẤT ĂN</th>
                                                <th style={{ padding: '8px 6px', width: 160, borderRight: '1px solid #cbd5e1', color: '#d97706' }}>HỌC SINH VẮNG (PHÉP)</th>
                                                <th style={{ padding: '8px 8px' }}>GHI CHÚ</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {suatAnRows.map((row, idx) => (
                                                <tr key={row.stt || idx} style={{ borderBottom: '1px solid #e2e8f0', background: idx % 2 === 0 ? '#fff' : '#fafafa' }}>
                                                    <td style={{ textAlign: 'center', padding: '8px 4px', borderRight: '1px solid #e2e8f0', fontWeight: 600, color: '#64748b' }}>
                                                        {row.stt}
                                                    </td>
                                                    <td style={{ textAlign: 'center', padding: '8px 6px', borderRight: '1px solid #e2e8f0', fontWeight: 600 }}>
                                                        {row.ngay_format || row.ngay}
                                                    </td>
                                                    <td style={{ textAlign: 'center', padding: '8px 6px', borderRight: '1px solid #e2e8f0', fontWeight: 700, color: '#ea580c', fontSize: '0.95rem' }}>
                                                        {Number(row.sl_suat_an) > 0 ? Number(row.sl_suat_an).toLocaleString('vi-VN') : (row.sl_suat_an === 0 ? '0' : '')}
                                                    </td>
                                                    <td style={{ textAlign: 'center', padding: '8px 6px', borderRight: '1px solid #e2e8f0', fontWeight: 600, color: '#d97706', fontSize: '0.95rem' }}>
                                                        {Number(row.hs_phep) > 0 ? Number(row.hs_phep).toLocaleString('vi-VN') : (row.hs_phep === 0 ? '0' : '0')}
                                                    </td>
                                                    <td style={{ padding: '4px 6px' }}>
                                                        <input
                                                            type="text"
                                                            value={row.ghi_chu || ''}
                                                            placeholder="Ghi chú..."
                                                            onChange={e => handleSuatAnRowChange(idx, 'ghi_chu', e.target.value)}
                                                            style={{ width: '100%', padding: '5px 8px', border: '1px solid #cbd5e1', borderRadius: 4, background: '#fff' }}
                                                        />
                                                    </td>
                                                </tr>
                                            ))}
                                            {suatAnRows.length === 0 && !suatAnLoading && (
                                                <tr>
                                                    <td colSpan={5} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                                                        Không có ngày bán trú nào trong khoảng thời gian ({formatDateDMY(suatAnTuNgay)} - {formatDateDMY(suatAnDenNgay)})
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                        {suatAnRows.length > 0 && (
                                            <tfoot>
                                                <tr style={{ background: '#f8fafc', fontWeight: 800, borderTop: '2px solid #cbd5e1' }}>
                                                    <td colSpan={2} style={{ textAlign: 'center', padding: '8px', borderRight: '1px solid #cbd5e1', textTransform: 'uppercase' }}>
                                                        TỔNG CỘNG
                                                    </td>
                                                    <td style={{ textAlign: 'center', padding: '8px', borderRight: '1px solid #cbd5e1', color: '#ea580c', fontSize: '1rem' }}>
                                                        {suatAnRows.reduce((s, r) => s + (Number(r.sl_suat_an) || 0), 0).toLocaleString('vi-VN')}
                                                    </td>
                                                    <td style={{ textAlign: 'center', padding: '8px', borderRight: '1px solid #cbd5e1', color: '#d97706', fontSize: '1rem' }}>
                                                        {suatAnRows.reduce((s, r) => s + (Number(r.hs_phep) || 0), 0).toLocaleString('vi-VN')}
                                                    </td>
                                                    <td></td>
                                                </tr>
                                            </tfoot>
                                        )}
                                    </table>
                                </div>
                            </div>

                            {/* Thông tin đơn vị & tiêu đề */}
                            <div style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 12px', border: '1px solid #e2e8f0', marginBottom: 10 }}>
                                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#475569', marginBottom: 8 }}>
                                    <i className="fas fa-university" style={{ marginRight: 6 }}></i>
                                    THÔNG TIN ĐƠN VỊ BAN HÀNH (Góc trái trên cùng báo cáo):
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 0.8fr', gap: 10 }}>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Cơ quan cấp trên:</label>
                                        <input
                                            type="text"
                                            value={suatAnSoGD}
                                            onChange={e => setSuatAnSoGD(e.target.value)}
                                            style={{ width: '100%', padding: '5px 8px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600, marginTop: 3 }}
                                        />
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Tên trường / Đơn vị:</label>
                                        <input
                                            type="text"
                                            value={suatAnTenTruong}
                                            onChange={e => setSuatAnTenTruong(e.target.value)}
                                            style={{ width: '100%', padding: '5px 8px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 700, marginTop: 3 }}
                                        />
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Bộ phận:</label>
                                        <input
                                            type="text"
                                            value={suatAnBoPhan}
                                            onChange={e => setSuatAnBoPhan(e.target.value)}
                                            style={{ width: '100%', padding: '5px 8px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600, marginTop: 3 }}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Thông tin chữ ký 3 bên */}
                            <div style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 12px', border: '1px solid #e2e8f0' }}>
                                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#475569', marginBottom: 8 }}>
                                    <i className="fas fa-signature" style={{ marginRight: 6 }}></i>
                                    THÔNG TIN CHỮ KÝ 3 BÊN (In trên báo cáo):
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Người lập bảng:</label>
                                        <input
                                            type="text"
                                            value={suatAnNguoiLap}
                                            onChange={e => setSuatAnNguoiLap(e.target.value)}
                                            style={{ width: '100%', padding: '5px 8px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600, marginTop: 3 }}
                                        />
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Đại diện công ty:</label>
                                        <input
                                            type="text"
                                            value={suatAnDaiDienCT}
                                            onChange={e => setSuatAnDaiDienCT(e.target.value)}
                                            style={{ width: '100%', padding: '5px 8px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600, marginTop: 3 }}
                                        />
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Chức danh ký duyệt:</label>
                                        <input
                                            type="text"
                                            value={suatAnChucVuKy}
                                            onChange={e => setSuatAnChucVuKy(e.target.value)}
                                            style={{ width: '100%', padding: '5px 8px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600, marginTop: 3 }}
                                        />
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Người ký duyệt ({suatAnChucVuKy || 'Phó Hiệu Trưởng'}):</label>
                                        <input
                                            type="text"
                                            value={suatAnGiamDoc}
                                            onChange={e => setSuatAnGiamDoc(e.target.value)}
                                            style={{ width: '100%', padding: '5px 8px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600, marginTop: 3 }}
                                        />
                                    </div>
                                </div>
                                <div style={{ marginTop: 8 }}>
                                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Địa danh / Ngày ký (dòng trên chức danh {suatAnChucVuKy || 'người ký duyệt'}):</label>
                                    <input
                                        type="text"
                                        placeholder="Mặc định: Thành phố Hồ Chí Minh, ngày ... tháng ... năm ..."
                                        value={suatAnNgayKy}
                                        onChange={e => setSuatAnNgayKy(e.target.value)}
                                        style={{ width: '100%', padding: '5px 8px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: '0.85rem', marginTop: 3 }}
                                    />
                                </div>
                            </div>
                        </div>
                        <div className="export-modal-footer">
                            <button className="btn btn-outline" onClick={() => setShowSuatAnModal(false)}>Đóng</button>
                            <button
                                className="btn btn-success"
                                onClick={exportSuatAnExcel}
                                disabled={suatAnRows.length === 0 || suatAnLoading}
                                style={{ background: '#10b981', borderColor: '#10b981' }}
                            >
                                <i className="fas fa-file-excel"></i> Xuất Excel
                            </button>
                            <button
                                className="btn btn-primary"
                                onClick={exportSuatAnPDF}
                                disabled={suatAnRows.length === 0 || suatAnLoading}
                                style={{ background: '#ea580c', borderColor: '#ea580c' }}
                            >
                                <i className="fas fa-print"></i> In / Xuất PDF (A4)
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL THU TIỀN BÁN TRÚ ── */}
            {showThuTienModal && selectedHsForTc && (
                <div className="export-modal-overlay">
                    <div className="export-modal" style={{ maxWidth: 460 }}>
                        <div className="export-modal-header" style={{ background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' }}>
                            <div className="icon" style={{ background: 'rgba(255,255,255,0.2)' }}><i className="fas fa-hand-holding-usd"></i></div>
                            <div>
                                <h3 style={{ color: '#fff' }}>Thu tiền bán trú</h3>
                                <p style={{ color: 'rgba(255,255,255,0.9)' }}>{selectedHsForTc.ho_ten} — Lớp {selectedHsForTc.lop}</p>
                            </div>
                        </div>
                        <div className="export-modal-body" style={{ padding: 20 }}>
                            <div style={{ background: '#f8fafc', padding: 12, borderRadius: 8, marginBottom: 14, fontSize: '0.88rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                                    <span>Tiền phải thu kỳ này:</span>
                                    <strong>{selectedHsForTc.so_tien_phai_thu.toLocaleString('vi-VN')} đ</strong>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                                    <span>Đã thu trước đó:</span>
                                    <strong style={{ color: '#16a34a' }}>{selectedHsForTc.so_tien_da_thu.toLocaleString('vi-VN')} đ</strong>
                                </div>
                                {selectedHsForTc.so_tien_mien_giam > 0 && (
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                                        <span>Miễn giảm:</span>
                                        <strong style={{ color: '#b45309' }}>{selectedHsForTc.so_tien_mien_giam.toLocaleString('vi-VN')} đ</strong>
                                    </div>
                                )}
                                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: 4, marginTop: 4 }}>
                                    <span>Còn lại:</span>
                                    <strong style={{ color: '#dc2626' }}>{selectedHsForTc.con_lai.toLocaleString('vi-VN')} đ</strong>
                                </div>
                            </div>

                            <div style={{ marginBottom: 14 }}>
                                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: 6 }}>Số tiền thực thu (VNĐ):</label>
                                <input
                                    type="number"
                                    value={tcAmountInput}
                                    onChange={e => setTcAmountInput(e.target.value)}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '1rem', fontWeight: 700 }}
                                />
                                <div style={{ marginTop: 4, display: 'flex', gap: 6 }}>
                                    <button
                                        type="button"
                                        className="btn btn-outline btn-sm"
                                        style={{ fontSize: '0.75rem', padding: '2px 8px' }}
                                        onClick={() => setTcAmountInput(selectedHsForTc.con_lai > 0 ? selectedHsForTc.con_lai : selectedHsForTc.so_tien_phai_thu)}
                                    >
                                        Thu đủ còn lại ({selectedHsForTc.con_lai.toLocaleString('vi-VN')} đ)
                                    </button>
                                </div>
                            </div>

                            <div style={{ marginBottom: 14 }}>
                                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: 6 }}>Hình thức thanh toán:</label>
                                <select
                                    value={tcMethodInput}
                                    onChange={e => setTcMethodInput(e.target.value)}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.9rem' }}
                                >
                                    <option value="tien_mat">💵 Tiền mặt</option>
                                    <option value="chuyen_khoan">🏦 Chuyển khoản ngân hàng</option>
                                </select>
                            </div>

                            <div style={{ marginBottom: 14 }}>
                                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: 6 }}>Ghi chú phiếu thu:</label>
                                <input
                                    type="text"
                                    placeholder="Ví dụ: Phụ huynh chuyển khoản VCB..."
                                    value={tcNoteInput}
                                    onChange={e => setTcNoteInput(e.target.value)}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.88rem' }}
                                />
                            </div>
                        </div>
                        <div className="export-modal-footer" style={{ padding: '12px 20px', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                            <button className="btn btn-outline" onClick={() => setShowThuTienModal(false)}>Hủy bỏ</button>
                            <button className="btn btn-success" onClick={submitThuTien} style={{ fontWeight: 700 }}>
                                <i className="fas fa-check"></i> Lưu phiếu thu
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL MIỄN GIẢM TIỀN BÁN TRÚ ── */}
            {showMienGiamModal && selectedHsForTc && (
                <div className="export-modal-overlay">
                    <div className="export-modal" style={{ maxWidth: 460 }}>
                        <div className="export-modal-header" style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)' }}>
                            <div className="icon" style={{ background: 'rgba(255,255,255,0.2)' }}><i className="fas fa-percent"></i></div>
                            <div>
                                <h3 style={{ color: '#fff' }}>Miễn giảm tiền bán trú</h3>
                                <p style={{ color: 'rgba(255,255,255,0.9)' }}>{selectedHsForTc.ho_ten} — Lớp {selectedHsForTc.lop}</p>
                            </div>
                        </div>
                        <div className="export-modal-body" style={{ padding: 20 }}>
                            <div style={{ marginBottom: 14 }}>
                                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: 6 }}>Số tiền miễn giảm (VNĐ):</label>
                                <input
                                    type="number"
                                    value={tcMienGiamInput}
                                    onChange={e => setTcMienGiamInput(e.target.value)}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '1rem', fontWeight: 700 }}
                                />
                                <div style={{ marginTop: 4, display: 'flex', gap: 6 }}>
                                    <button
                                        type="button"
                                        className="btn btn-outline btn-sm"
                                        style={{ fontSize: '0.75rem', padding: '2px 8px' }}
                                        onClick={() => setTcMienGiamInput(selectedHsForTc.so_tien_phai_thu)}
                                    >
                                        Miễn giảm 100% ({selectedHsForTc.so_tien_phai_thu.toLocaleString('vi-VN')} đ)
                                    </button>
                                </div>
                            </div>

                            <div style={{ marginBottom: 14 }}>
                                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: 6 }}>Lý do miễn giảm:</label>
                                <input
                                    type="text"
                                    placeholder="Ví dụ: Con giáo viên / Hộ nghèo / Hoàn cảnh khó khăn..."
                                    value={tcLyDoMienGiamInput}
                                    onChange={e => setTcLyDoMienGiamInput(e.target.value)}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.88rem' }}
                                />
                            </div>
                        </div>
                        <div className="export-modal-footer" style={{ padding: '12px 20px', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                            <button className="btn btn-outline" onClick={() => setShowMienGiamModal(false)}>Hủy bỏ</button>
                            <button className="btn btn-warning" onClick={submitMienGiam} style={{ fontWeight: 700 }}>
                                <i className="fas fa-check"></i> Lưu miễn giảm
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* ── MODAL CHỐT KỲ TRỰC GIÁO VIÊN ── */}
            {showChotKyModal && selectedKy && (
                <div className="export-modal-overlay">
                    <div className="export-modal" style={{ maxWidth: 520 }}>
                        <div className="export-modal-header" style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #4338ca 100%)' }}>
                            <div className="icon" style={{ background: 'rgba(255,255,255,0.2)' }}><i className="fas fa-lock"></i></div>
                            <div>
                                <h3 style={{ color: '#fff' }}>Chốt {selectedKy.ten_ky}</h3>
                                <p style={{ color: 'rgba(255,255,255,0.9)' }}>Bắt đầu từ ngày {formatDateDMY(selectedKy.tu_ngay)}</p>
                            </div>
                        </div>
                        <div className="export-modal-body" style={{ padding: 20 }}>
                            {/* Khối khoảng ngày áp dụng */}
                            <div style={{ marginBottom: 16 }}>
                                <label style={{ display: 'block', fontWeight: 700, fontSize: '0.9rem', marginBottom: 6, color: '#334155' }}>
                                    <i className="fas fa-calendar-day" style={{ color: '#4f46e5', marginRight: 6 }}></i>
                                    Thời gian áp dụng chốt kỳ:
                                </label>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 8, background: '#f8fafc', padding: '10px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1' }}>
                                    <div>
                                        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: 2 }}>TỪ NGÀY:</div>
                                        <input
                                            type="date"
                                            value={chotTuNgay}
                                            max={chotDenNgay}
                                            onChange={e => {
                                                const val = e.target.value;
                                                setChotTuNgay(val);
                                                fetchPreviewChot(chotDenNgay, val);
                                            }}
                                            style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.9rem', fontWeight: 700 }}
                                        />
                                        <div style={{ fontSize: '0.78rem', color: '#4f46e5', fontWeight: 700, marginTop: 2 }}>{formatDateDMY(chotTuNgay)}</div>
                                    </div>
                                    <div style={{ color: '#4f46e5', fontSize: '1.1rem', fontWeight: 'bold' }}>
                                        <i className="fas fa-arrow-right"></i>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: 2 }}>ĐẾN NGÀY:</div>
                                        <input
                                            type="date"
                                            value={chotDenNgay}
                                            min={chotTuNgay}
                                            onChange={e => {
                                                const val = e.target.value;
                                                setChotDenNgay(val);
                                                fetchPreviewChot(val, chotTuNgay);
                                            }}
                                            style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.9rem', fontWeight: 700 }}
                                        />
                                        <div style={{ fontSize: '0.78rem', color: '#4f46e5', fontWeight: 700, marginTop: 2 }}>{formatDateDMY(chotDenNgay)}</div>
                                    </div>
                                </div>
                                {chotTuNgay && chotDenNgay && chotTuNgay > chotDenNgay && (
                                    <div style={{ color: '#dc2626', fontSize: '0.8rem', fontWeight: 600, marginTop: 4 }}>
                                        <i className="fas fa-exclamation-circle"></i> Từ ngày không được sau Đến ngày!
                                    </div>
                                )}
                            </div>

                            {/* Preview Box */}
                            <div style={{ background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: 10, padding: 14, marginBottom: 16 }}>
                                <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#1e293b', marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <span><i className="fas fa-eye" style={{ color: '#0ea5e9', marginRight: 6 }}></i> Xem trước số liệu chốt kỳ:</span>
                                    {loadingPreviewChot && <span style={{ fontSize: '0.8rem', color: '#4f46e5' }}><i className="fas fa-spinner fa-spin"></i> Đang tính...</span>}
                                </div>
                                {previewChotData ? (
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: '0.85rem' }}>
                                        <div>Khoảng ngày: <strong>{formatDateDMY(previewChotData.tu_ngay)} → {formatDateDMY(previewChotData.den_ngay)}</strong></div>
                                        <div>Tổng số GV: <strong>{previewChotData.tong_so_gv} GV</strong></div>
                                        <div>Ca ăn: <strong>{previewChotData.tong_ca_an} ca</strong></div>
                                        <div>Ca ngủ: <strong>{previewChotData.tong_ca_ngu} ca</strong></div>
                                        <div style={{ gridColumn: '1 / -1', borderTop: '1px solid #cbd5e1', paddingTop: 8, marginTop: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <span style={{ fontWeight: 700, color: '#334155' }}>Tổng tiền phát sinh kỳ:</span>
                                            <strong style={{ fontSize: '1.1rem', color: '#d97706' }}>{(previewChotData.tong_tien || 0).toLocaleString('vi-VN')} đ</strong>
                                        </div>
                                    </div>
                                ) : (
                                    <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>Không có số liệu cho ngày kết thúc này</div>
                                )}
                            </div>

                            <div style={{ marginBottom: 14 }}>
                                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: 6, color: '#334155' }}>
                                    Ghi chú chốt kỳ (tùy chọn):
                                </label>
                                <textarea
                                    rows={2}
                                    value={chotGhiChu}
                                    onChange={e => setChotGhiChu(e.target.value)}
                                    placeholder="Ví dụ: Chốt 4 tuần đầu năm học..."
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.88rem', fontFamily: 'inherit' }}
                                />
                            </div>

                            <div style={{ marginBottom: 14 }}>
                                <label style={{ display: 'block', fontWeight: 700, fontSize: '0.88rem', marginBottom: 6, color: '#1e293b' }}>
                                    Vui lòng nhập chính xác cụm từ <span style={{ color: '#4f46e5', background: '#e0e7ff', padding: '2px 8px', borderRadius: 4, fontWeight: 800 }}>Tôi chốt</span> để mở khóa: *
                                </label>
                                <input
                                    type="text"
                                    required
                                    placeholder='Nhập đúng "Tôi chốt"'
                                    value={confirmChotKyText}
                                    onChange={e => setConfirmChotKyText(e.target.value)}
                                    style={{
                                        width: '100%',
                                        padding: '9px 12px',
                                        borderRadius: 8,
                                        border: `2px solid ${confirmChotKyText.trim().toLowerCase() === 'tôi chốt' ? '#16a34a' : confirmChotKyText ? '#ef4444' : '#cbd5e1'}`,
                                        fontSize: '0.95rem'
                                    }}
                                />
                                {confirmChotKyText && confirmChotKyText.trim().toLowerCase() !== 'tôi chốt' && (
                                    <div style={{ fontSize: '0.8rem', color: '#dc2626', marginTop: 4 }}>
                                        <i className="fas fa-times-circle"></i> Chưa đúng cụm từ "Tôi chốt"
                                    </div>
                                )}
                                {confirmChotKyText.trim().toLowerCase() === 'tôi chốt' && (
                                    <div style={{ fontSize: '0.8rem', color: '#16a34a', marginTop: 4, fontWeight: 600 }}>
                                        <i className="fas fa-check-circle"></i> Đã xác nhận chính xác!
                                    </div>
                                )}
                            </div>

                            <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '10px 12px', fontSize: '0.82rem', color: '#1e40af', lineHeight: 1.5 }}>
                                <i className="fas fa-info-circle" style={{ marginRight: 6 }}></i>
                                <strong>Quy trình tiếp theo:</strong> Sau khi chốt, kỳ mới (Kỳ {kyList.length + 1}) sẽ được tự động tạo và kích hoạt bắt đầu từ ngày <strong>{formatDateDMY(addDaysFrontend(chotDenNgay, 1))}</strong>. Kỳ cũ được lưu trữ để tra cứu, xuất file và thanh toán bất kỳ lúc nào.
                            </div>
                        </div>
                        <div className="export-modal-footer" style={{ padding: '12px 20px', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                            <button type="button" className="btn btn-outline" onClick={() => setShowChotKyModal(false)} disabled={submittingChotKy}>Hủy bỏ</button>
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={submitChotKy}
                                disabled={submittingChotKy || !previewChotData || confirmChotKyText.trim().toLowerCase() !== 'tôi chốt'}
                                style={{
                                    background: confirmChotKyText.trim().toLowerCase() === 'tôi chốt' ? '#4f46e5' : '#cbd5e1',
                                    fontWeight: 700,
                                    cursor: confirmChotKyText.trim().toLowerCase() === 'tôi chốt' ? 'pointer' : 'not-allowed'
                                }}
                            >
                                {submittingChotKy ? <><i className="fas fa-spinner fa-spin"></i> Đang chốt...</> : <><i className="fas fa-check"></i> Xác nhận chốt kỳ</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {canExportGV && showTongHopModal && (
                <BaoCaoTongHopBanTruModal
                    isOpen={showTongHopModal}
                    onClose={() => setShowTongHopModal(false)}
                    gvData={gvData}
                    tuNgay={tuNgayGV}
                    denNgay={denNgayGV}
                    namHoc={selectedKy?.nam_hoc || '2026-2027'}
                    quanLyName={quanLyName || 'Vũ Quốc Phong'}
                    keToanName={keToanName || 'Trần Thị Hồng Cẩm'}
                />
            )}
        </>
    );
}
