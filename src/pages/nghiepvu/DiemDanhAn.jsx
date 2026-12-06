import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import api from '../../services/api';
import { cachedFetch } from '../../utils/cache';
import { useAuth } from '../../hooks/useAuth';
import { useAlert } from '../../hooks/useAlert.jsx';
import { formatDateFileTag, formatLopList, sortStudentsForRoom, splitStudentsByTeachers, isHTARoom, getHTAGroupNumber, HTA_DS_CONFIG } from '../../utils/stringUtils';
import { matchStudentSearch } from '../../utils/qrUtils';
import { resolveSchoolInfo } from '../../utils/schoolInfo';
import BaoPhepModal from '../../components/BaoPhepModal';
import QRScannerModal from '../../components/QRScannerModal';
import BaoCaoTrucModal from '../../components/BaoCaoTrucModal';
import '../../styles/admin.css';
import './DiemDanh.css';

const STATUS_MAP = { 0: 'comat', 1: 'vang', 2: 'phep' };
const INV_STATUS_MAP = { 'comat': 0, 'vang': 1, 'phep': 2, 'chua_diem_danh': null };
const STATUS = {
    comat: { label: 'Có mặt', bg: '#f0fdf4', border: '#bbf7d0', dot: '#22c55e' },
    vang: { label: 'Vắng', bg: '#fef2f2', border: '#fecaca', dot: '#ef4444' },
    phep: { label: 'Có phép', bg: '#fffbeb', border: '#fde68a', dot: '#f59e0b' },
    chua_diem_danh: { label: 'Chưa quét', bg: '#f8fafc', border: '#e2e8f0', dot: '#94a3b8' },
};

// Đồng hồ hiển thị thời gian thực biệt lập, không kích hoạt re-render toàn trang
function LiveClock() {
    const [timeStr, setTimeStr] = useState(() => new Date().toLocaleTimeString('vi-VN'));
    useEffect(() => {
        const t = setInterval(() => setTimeStr(new Date().toLocaleTimeString('vi-VN')), 1000);
        return () => clearInterval(t);
    }, []);
    return <>{timeStr}</>;
}

// ── Helpers export ────────────────────────────────────────────
const p2 = n => String(n).padStart(2, '0');
const addDL = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const getWeekDays = (baseDate, inclT6) => {
    const d = new Date(baseDate + 'T00:00:00');
    const mon = addDL(d, d.getDay() === 0 ? -6 : 1 - d.getDay());
    return [0, 1, 2, 3, 4].map(i => addDL(mon, i)).filter(x => x.getDay() !== 5 || inclT6);
};
const DOWS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
// Chuyển YYYY-MM-DD → DD/MM/YYYY
const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const shiftDate = (baseIso, days) => {
    if (!baseIso) return '';
    const d = new Date(baseIso + 'T00:00:00');
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};


export default function DiemDanhAn() {
    const { user, systemStatus } = useAuth();
    const navigate = useNavigate();
    const isAdmin = Boolean(user?.role === 'admin' || user?.is_admin || user?.is_superuser);
    const isDutyStaff = Boolean(user?.role === 'giao_vien' || user?.role === 'hoc_vu');
    const isGiaoVien = isDutyStaff;

    // Lấy ngày hôm nay theo giờ máy (máy đặt đúng múi giờ Việt Nam)
    const todayVN = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const { showAlert, AlertUI } = useAlert();
    const [searchParams, setSearchParams] = useSearchParams();
    const urlDate = searchParams.get('ngay') || searchParams.get('date');
    const urlPhong = searchParams.get('phong');
    const urlGop = isGiaoVien && (searchParams.get('gop') === '1' || urlPhong === 'ALL');

    const [date, setDate] = useState(() => urlDate || todayVN());
    const [isGopMode, setIsGopMode] = useState(urlGop);
    const [filterSubPhong, setFilterSubPhong] = useState('ALL');
    const [showMultiChotModal, setShowMultiChotModal] = useState(false);
    const [showBaoCaoModal, setShowBaoCaoModal] = useState(false);

    // Chuyển sang chế độ gộp tất cả phòng trực
    const handleSelectGop = () => {
        setIsGopMode(true);
        setSelectedPhong(null);
        setFilterSubPhong('ALL');
        setSaved(false);
        setOverrides({}); // Xóa overrides phòng cũ để tránh lẫn lộn dữ liệu
        setSearchParams(prev => {
            const next = new URLSearchParams(prev);
            next.set('gop', '1');
            next.delete('phong');
            return next;
        }, { replace: true });
    };

    // Chuyển sang phòng đơn lẻ
    const handleSelectRoom = (p) => {
        setSelectedPhong(p);
        setIsGopMode(false);
        setSaved(false);
        setOverrides({}); // Xóa overrides phòng cũ để tránh lẫn lộn dữ liệu
        if (p?.ma_phong && /^SANH_[123]$/i.test(p.ma_phong)) {
            try { localStorage.setItem('bantru_preferred_sanh_sub', p.ma_phong.toUpperCase()); } catch { /* ignore */ }
        }
        setSearchParams(prev => {
            const next = new URLSearchParams(prev);
            next.set('phong', p.ma_phong);
            next.delete('gop');
            return next;
        }, { replace: true });
    };

    // Đổi ngày có đồng bộ URL (chặn ngày chưa đến)
    const handleDateChange = (newDate) => {
        if (!newDate) return;
        if (newDate > todayVN()) {
            showAlert('Chỉ thao tác với ngày hiện tại và ngày quá khứ. Không thể chọn ngày chưa đến trong tương lai.', 'warning');
            return;
        }
        setDate(newDate);
        setSearchParams(prev => {
            const next = new URLSearchParams(prev);
            next.set('ngay', newDate);
            return next;
        }, { replace: true });
    };

    // Live clock cho ca trực (cập nhật 15s/lần cho shiftTiming để tránh giật lag UI)
    const [currentTime, setCurrentTime] = useState(new Date());
    useEffect(() => {
        const timer = setInterval(() => setCurrentTime(new Date()), 15000);
        return () => clearInterval(timer);
    }, []);

    const [khungGioDiemDanh, setKhungGioDiemDanh] = useState({
        start: '10:55',
        end: '11:30',
        start_mins: 655,
        end_mins: 690,
    });

    // Khung giờ trực ca ăn (động theo cấu hình hệ thống)
    const shiftTiming = useMemo(() => {
        const mins = currentTime.getHours() * 60 + currentTime.getMinutes();
        const start = khungGioDiemDanh.start_mins ?? 655;
        const end = khungGioDiemDanh.end_mins ?? 690;
        let state = 'sap_den';
        let remainingMins = 0;
        if (mins >= start && mins < end) {
            state = 'dang_dien_ra';
            remainingMins = end - mins;
        } else if (mins >= end) {
            state = 'da_qua_gio';
        }
        return {
            state,
            remainingMins,
            start,
            end,
            startLabel: khungGioDiemDanh.start || '10:55',
            endLabel: khungGioDiemDanh.end || '11:30'
        };
    }, [currentTime, khungGioDiemDanh]);

    const isDateToday = useMemo(() => {
        return date === todayVN();
    }, [date]);

    const [phongList, setPhongList] = useState([]);
    const [hsList, setHsList] = useState([]);
    const [diemDanhDb, setDiemDanhDb] = useState({});
    const [roomSnapshotDb, setRoomSnapshotDb] = useState({}); // { [hsId]: ma_phong }
    const [selectedPhong, setSelectedPhong] = useState(null);
    const [overrides, setOverrides] = useState({});
    const [saved, setSaved] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [hasSchedule, setHasSchedule] = useState(null); // null = đang tải
    const [cauhinhNgay, setCauhinhNgay] = useState(null); // cấu hình ngày đặc biệt
    const [extraHsList, setExtraHsList] = useState([]); // HS thêm tay (hs_them_vao) với phòng override

    // QR & Data Resilience States
    const [showQRModal, setShowQRModal] = useState(false);
    const [showChotConfirmModal, setShowChotConfirmModal] = useState(false);
    const [chotting, setChotting] = useState(false);
    const [draftRestoredMsg, setDraftRestoredMsg] = useState(null);
    const [lastLocalSaveTime, setLastLocalSaveTime] = useState(null);
    const [lastSyncedTime, setLastSyncedTime] = useState(null);
    const [assignedRoomCodes, setAssignedRoomCodes] = useState(null);
    const [myAssignments, setMyAssignments] = useState(null);
    const [phongStatuses, setPhongStatuses] = useState([]);
    const [baoCaoRecords, setBaoCaoRecords] = useState([]);
    const [khungGioBaoCao, setKhungGioBaoCao] = useState(null);

    const [showActions, setShowActions] = useState(false);
    const [showBaoPhepModal, setShowBaoPhepModal] = useState(false);

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (!e.target.closest('.dd-export-btn-group')) {
                setShowActions(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Derived: phòng tạm cho buổi ăn (từ cấu hình ngày đặc biệt)
    const phongTamAn = cauhinhNgay?.phong_tam_an || null;

    // Monthly Export States
    const [showMonthExportModal, setShowMonthExportModal] = useState(false);
    const [exportMonth, setExportMonth] = useState(new Date().getMonth() + 1);
    const [exportYear, setExportYear] = useState(new Date().getFullYear());
    const [exportWeeksActive, setExportWeeksActive] = useState([0, 1, 2, 3]); // which of the 4 weeks to include
    const [exportWeeksT6, setExportWeeksT6] = useState([]);
    const [exportRooms, setExportRooms] = useState([]);

    const [nguoiPhuTrach, setNguoiPhuTrach] = useState('Người phụ trách');
    const [namHocCauHinh, setNamHocCauHinh] = useState('2026-2027');
    const initialTodayHsRef = useRef([]);
    const dateRef = useRef(date);
    useEffect(() => { dateRef.current = date; }, [date]);

    // Load phòng & học sinh
    useEffect(() => {
        Promise.all([
            api.get('/api/phong/an').then(r => r.data?.phong || []),
            cachedFetch('cache_hocsinh_an', () => api.get('/api/hocsinh/an').then(r => r.data?.hocsinh || [])),
            cachedFetch('cache_cauhinh', () => api.get('/api/cauhinh/').then(r => r.data?.he_thong || null), 60 * 60 * 1000),
        ]).then(([phong, { data: hs }, { data: cauhinh }]) => {
            if (phong) setPhongList(phong);
            if (hs) {
                initialTodayHsRef.current = hs;
                // Chỉ set hsList nếu ngày người dùng đang xem là ngày hôm nay
                if (dateRef.current === todayVN()) {
                    setHsList(hs);
                }
            }
            if (cauhinh) {
                setNguoiPhuTrach(cauhinh.nguoi_phu_trach || 'Người phụ trách');
                setNamHocCauHinh(cauhinh.nam_hoc || '2026-2027');
                if (cauhinh.gio_bat_dau_an && cauhinh.gio_ket_thuc_an) {
                    const toM = (s, fb) => { const [h, m] = String(s || '').split(':').map(Number); return (!isNaN(h) && !isNaN(m)) ? h * 60 + m : fb; };
                    setKhungGioDiemDanh({
                        start: cauhinh.gio_bat_dau_an,
                        end: cauhinh.gio_ket_thuc_an,
                        start_mins: toM(cauhinh.gio_bat_dau_an, 655),
                        end_mins: toM(cauhinh.gio_ket_thuc_an, 690),
                    });
                }
            }
        }).catch(console.error);
    }, []);

    // Abort controller ref để hủy request cũ khi có request mới (tránh race condition)
    const fetchAbortRef = useRef(null);

    const fetchDiemDanh = useCallback(async (d, silent = false) => {
        // Hủy request cũ nếu đang chạy
        if (fetchAbortRef.current) fetchAbortRef.current.abort();
        const controller = new AbortController();
        fetchAbortRef.current = controller;

        if (!silent) {
            setLoading(true);
            setOverrides({});
            setSaved(false);
        }
        try {
            const res = await api.get(`/api/diemdanh/?ngay=${d}&loai=an`, { signal: controller.signal });
            if (res.data?.ok) {
                const map = {};
                const roomSnap = {};
                res.data.records.forEach(r => {
                    if (r.diem_danh_an !== null) map[r.ma_hs_id] = r.diem_danh_an;
                    if (r.ma_phong_an_id) roomSnap[r.ma_hs_id] = r.ma_phong_an_id;
                });
                setDiemDanhDb(map);
                setRoomSnapshotDb(roomSnap);
                setHasSchedule(res.data.has_schedule === true);
                // Lấy cấu hình ngày đặc biệt từ response (có hs_them_vao)
                const cfg = res.data.cauhinh_ngay || null;
                setCauhinhNgay(cfg);
                // Tạo danh sách HS thêm tay với phòng override
                if (cfg?.hs_them_vao && cfg.hs_them_vao.length > 0) {
                    setExtraHsList(cfg.hs_them_vao); // [{id, phong_an, phong_ngu, ho_ten, lop, ...}]
                } else {
                    setExtraHsList([]);
                }
                if (res.data.phong_statuses) setPhongStatuses(res.data.phong_statuses);
                if (res.data.assigned_rooms !== undefined) setAssignedRoomCodes(res.data.assigned_rooms);
                if (res.data.my_assignments !== undefined) setMyAssignments(res.data.my_assignments);
                if (res.data.bao_cao_records) setBaoCaoRecords(res.data.bao_cao_records);
                if (res.data.khung_gio_bao_cao) setKhungGioBaoCao(res.data.khung_gio_bao_cao);
                if (res.data.khung_gio_diem_danh) setKhungGioDiemDanh(res.data.khung_gio_diem_danh);

                // Nếu xem ngày trong quá khứ hoặc tương lai, nạp danh sách HS theo lịch sử phân phòng của ngày đó
                if (d !== todayVN()) {
                    api.get(`/api/hocsinh/an?ngay=${d}`, { signal: controller.signal })
                        .then(r => {
                            if (r.data?.hocsinh && dateRef.current === d) {
                                setHsList(r.data.hocsinh);
                            }
                        })
                        .catch(() => {});
                } else if (initialTodayHsRef.current.length > 0) {
                    setHsList(initialTodayHsRef.current);
                }
            }
        } catch (err) {
            if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') console.error(err);
        } finally {
            setLoading(false);
        }
    }, []);

    // Helper: kiểm tra HS có được phép tham gia ngày đặc biệt không
    const isHsAllowed = useCallback((hs) => {
        if (!cauhinhNgay) return true;
        const lopList = cauhinhNgay.lop_ap_dung;
        const hsLoaiTru = cauhinhNgay.hs_loai_tru;
        const hsThemVao = cauhinhNgay.hs_them_vao;
        if (hsThemVao && hsThemVao.some(x => x.id === hs.id)) return true;
        if (lopList && lopList.length > 0 && !lopList.includes(hs.lop)) return false;
        if (hsLoaiTru && hsLoaiTru.length > 0 && hsLoaiTru.includes(hs.id)) return false;
        return true;
    }, [cauhinhNgay]);

    // Pre-group và sort học sinh theo phòng 1 lần duy nhất cho ngày đang xem để tránh filter & sort 30-50 lần mỗi render
    const studentsByRoomMap = useMemo(() => {
        const map = {};
        const overridedElsewhere = new Set(
            extraHsList.filter(x => x.phong_an).map(x => x.id)
        );

        hsList.forEach(hs => {
            if (hs.ngay_vao && date < hs.ngay_vao) return;
            if (hs.ngay_rut && date >= hs.ngay_rut) return;
            if (!hs.dang_hoc && (!hs.ngay_rut || date >= hs.ngay_rut)) return;
            if (!isHsAllowed(hs)) return;
            if (overridedElsewhere.has(hs.id)) return;

            const effectivePhong = cauhinhNgay?.lop_phong_an?.[hs.lop]
                || phongTamAn
                || roomSnapshotDb[hs.id]
                || hs.phong_an;

            if (effectivePhong) {
                if (!map[effectivePhong]) map[effectivePhong] = [];
                map[effectivePhong].push(hs);
            }
        });

        extraHsList.forEach(x => {
            const baseHs = hsList.find(h => h.id === x.id);
            if (!baseHs) return;
            if (baseHs.ngay_vao && date < baseHs.ngay_vao) return;
            if (baseHs.ngay_rut && date >= baseHs.ngay_rut) return;
            if (!baseHs.dang_hoc && (!baseHs.ngay_rut || date >= baseHs.ngay_rut)) return;

            const effectivePhong = x.phong_an
                || cauhinhNgay?.lop_phong_an?.[baseHs.lop]
                || phongTamAn
                || roomSnapshotDb[baseHs.id]
                || baseHs.phong_an;

            if (effectivePhong) {
                if (!map[effectivePhong]) map[effectivePhong] = [];
                if (!map[effectivePhong].some(s => s.id === x.id)) {
                    map[effectivePhong].push({ ...baseHs, ...x, phong_an: effectivePhong });
                }
            }
        });

        const sortedMap = {};
        phongList.forEach(p => { sortedMap[p.ma_phong] = []; });
        Object.keys(map).forEach(r => {
            sortedMap[r] = sortStudentsForRoom(map[r], r);
        });
        // Tách danh sách ảo SANH_1, SANH_2, SANH_3 phục vụ giao diện điểm danh của GV
        const sanhAll = sortedMap['SANH'] || [];
        sortedMap['SANH_1'] = sanhAll.filter(s => getHTAGroupNumber(s.lop) === 1);
        sortedMap['SANH_2'] = sanhAll.filter(s => getHTAGroupNumber(s.lop) === 2);
        sortedMap['SANH_3'] = sanhAll.filter(s => getHTAGroupNumber(s.lop) === 3);
        return sortedMap;
    }, [hsList, extraHsList, phongTamAn, cauhinhNgay, isHsAllowed, date, roomSnapshotDb, phongList]);

    const getStudentsForRoom = useCallback((ma_phong, targetDate = date) => {
        if (targetDate === date && studentsByRoomMap[ma_phong] !== undefined) {
            return studentsByRoomMap[ma_phong];
        }
        const sanhMatch = String(ma_phong || '').match(/^SANH_([123])$/i);
        const queryPhong = sanhMatch ? 'SANH' : ma_phong;
        const sanhGroup = sanhMatch ? parseInt(sanhMatch[1], 10) : null;

        const overridedElsewhere = new Set(
            extraHsList.filter(x => x.phong_an && x.phong_an !== queryPhong).map(x => x.id)
        );
        const base = hsList.filter(hs => {
            if (hs.ngay_vao && targetDate < hs.ngay_vao) return false;
            if (hs.ngay_rut && targetDate >= hs.ngay_rut) return false;
            if (!hs.dang_hoc && (!hs.ngay_rut || targetDate >= hs.ngay_rut)) return false;
            if (!isHsAllowed(hs)) return false;
            if (overridedElsewhere.has(hs.id)) return false;

            const groupPhong = cauhinhNgay?.lop_phong_an?.[hs.lop];
            const effectivePhong = groupPhong || phongTamAn || roomSnapshotDb[hs.id] || hs.phong_an;
            if (effectivePhong !== queryPhong) return false;
            if (sanhGroup && getHTAGroupNumber(hs.lop) !== sanhGroup) return false;
            return true;
        });

        const extraFiltered = extraHsList.filter(x => {
            const baseHs = hsList.find(h => h.id === x.id);
            if (!baseHs) return false;
            if (baseHs.ngay_vao && targetDate < baseHs.ngay_vao) return false;
            if (baseHs.ngay_rut && targetDate >= baseHs.ngay_rut) return false;
            if (!baseHs.dang_hoc && (!baseHs.ngay_rut || targetDate >= baseHs.ngay_rut)) return false;
            const effectivePhong = x.phong_an || cauhinhNgay?.lop_phong_an?.[baseHs.lop] || phongTamAn || roomSnapshotDb[baseHs.id] || baseHs.phong_an;
            if (effectivePhong !== queryPhong) return false;
            if (sanhGroup && getHTAGroupNumber(baseHs.lop) !== sanhGroup) return false;
            return true;
        }).filter(x => !base.find(s => s.id === x.id))
            .map(x => {
                const baseHs = hsList.find(h => h.id === x.id);
                return { ...(baseHs || {}), ...x, phong_an: ma_phong };
            });
        return sortStudentsForRoom([...base, ...extraFiltered], queryPhong);
    }, [studentsByRoomMap, hsList, extraHsList, phongTamAn, cauhinhNgay, isHsAllowed, date, roomSnapshotDb]);

    // Nhiệm vụ của GV (0: Điểm danh, 1: Hỗ trợ / Giám sát & VSATTP)
    const currentDuty = useMemo(() => {
        if (!isGiaoVien || !myAssignments) return 0;
        if (myAssignments.length > 0 && myAssignments.every(a => Number(a.nhiem_vu) !== 0)) {
            return 1;
        }
        if (isGopMode) {
            const hasAttendanceDuty = myAssignments.some(a => Number(a.nhiem_vu) === 0);
            return hasAttendanceDuty ? 0 : 1;
        }
        if (!selectedPhong) return 0;
        const pc = myAssignments.find(a => a.ma_phong_id === selectedPhong.ma_phong || (selectedPhong.base_phong && a.ma_phong_id === selectedPhong.base_phong));
        return pc ? Number(pc.nhiem_vu) : 0;
    }, [isGiaoVien, myAssignments, selectedPhong, isGopMode]);

    const isGiamSatOnly = isGiaoVien && currentDuty !== 0;

    const visiblePhongList = useMemo(() => {
        let list = phongList;
        if (cauhinhNgay) {
            const overrideCodes = extraHsList.filter(x => x.phong_an).map(x => x.phong_an);
            const groupCodes = cauhinhNgay.lop_phong_an ? Object.values(cauhinhNgay.lop_phong_an) : [];
            const allCodes = [...new Set([phongTamAn, ...overrideCodes, ...groupCodes])].filter(Boolean);

            if (allCodes.length > 0) {
                const result = allCodes.map(code => phongList.find(p => p.ma_phong === code)).filter(Boolean);
                if (result.length > 0) list = result;
            } else {
                const filtered = phongList.filter(p => getStudentsForRoom(p.ma_phong).length > 0);
                list = filtered.length > 0 ? filtered : phongList;
            }
        }
        // Đối với Giáo viên & Học vụ: Khóa chỉ hiển thị phòng được phân công trực
        // Riêng phòng SANH tách thành SANH_1, SANH_2, SANH_3 ngay trên giao diện GV điểm danh (Admin hoặc GV Hỗ trợ giữ nguyên SANH)
        if (isGiaoVien) {
            if (!Array.isArray(assignedRoomCodes)) return [];
            const filtered = list.filter(p => assignedRoomCodes.includes(p.ma_phong));
            if (isGiamSatOnly) return filtered;
            const expanded = [];
            filtered.forEach(p => {
                if (p.ma_phong === 'SANH') {
                    HTA_DS_CONFIG.forEach(cfg => {
                        expanded.push({
                            ...p,
                            ma_phong: `SANH_${cfg.ds}`,
                            base_phong: 'SANH',
                            ds_group: cfg.ds,
                            ds_classes: cfg.classes.join(', '),
                        });
                    });
                } else {
                    expanded.push(p);
                }
            });
            return expanded;
        }
        return list;
    }, [phongList, phongTamAn, cauhinhNgay, extraHsList, getStudentsForRoom, isGiaoVien, assignedRoomCodes, isGiamSatOnly]);

    useEffect(() => {
        fetchDiemDanh(date);
    }, [date, fetchDiemDanh]);

    // Danh sách mã các phòng được phân công cho GV (chỉ dành cho GV)
    const myDutyRooms = useMemo(() => {
        if (isGiaoVien && Array.isArray(assignedRoomCodes) && assignedRoomCodes.length > 0) {
            return assignedRoomCodes;
        }
        return [];
    }, [isGiaoVien, assignedRoomCodes]);

    // Kiểm tra Giáo viên có lịch phân công trực trong ngày này hay không
    const hasTeacherDuty = useMemo(() => {
        if (!isGiaoVien) return true;
        if (isGopMode) {
            return Boolean(myDutyRooms && myDutyRooms.length > 0);
        }
        if (selectedPhong) {
            const basePhong = selectedPhong.base_phong || (String(selectedPhong.ma_phong).startsWith('SANH_') ? 'SANH' : selectedPhong.ma_phong);
            return Boolean(myDutyRooms && (myDutyRooms.includes(selectedPhong.ma_phong) || myDutyRooms.includes(basePhong)));
        }
        return false;
    }, [isGiaoVien, isGopMode, myDutyRooms, selectedPhong]);

    // Kiểm tra khung giờ điểm danh
    const isAllowedTime = useCallback(() => {
        if (isAdmin) return true;
        const mins = currentTime.getHours() * 60 + currentTime.getMinutes();
        if (user?.role === 'giao_vien' || user?.role === 'hoc_vu') {
            return isDateToday && mins >= shiftTiming.start && mins < shiftTiming.end;
        }
        return true;
    }, [isAdmin, user, currentTime, isDateToday, shiftTiming.start, shiftTiming.end]);

    // Quyền thao tác:
    // Admin: có toàn quyền thao tác và cập nhật điểm danh bất cứ lúc nào (ngày hiện tại và ngày quá khứ).
    // Giáo viên & Học vụ: CHỈ ĐƯỢC THAO TÁC khi có lịch phân công trực Điểm danh (không phải Hỗ trợ) VÀ đúng ngày hôm nay VÀ trong khung giờ ca trực.
    const canTeacherOperate = useMemo(() => {
        if (date > todayVN()) return false;
        if (isAdmin) return true;
        if (isGiamSatOnly) return false;
        if (!hasTeacherDuty) return false;
        return isDateToday && shiftTiming.state === 'dang_dien_ra';
    }, [isAdmin, isGiamSatOnly, hasTeacherDuty, isDateToday, shiftTiming.state, date]);

    // Toàn bộ học sinh thuộc tất cả các phòng phụ trách (chỉ dành cho GV khi có phân công Điểm danh)
    const allAssignedStudents = useMemo(() => {
        if (!isGiaoVien || isGiamSatOnly || myDutyRooms.length === 0) return [];
        const list = [];
        myDutyRooms.forEach(maPhong => {
            if (maPhong === 'SANH') {
                [1, 2, 3].forEach(dsNum => {
                    const subCode = `SANH_${dsNum}`;
                    const roomHs = getStudentsForRoom(subCode);
                    roomHs.forEach(hs => {
                        list.push({
                            ...hs,
                            phong_hien_thi: subCode,
                            ma_phong_target: subCode,
                        });
                    });
                });
            } else {
                const roomHs = getStudentsForRoom(maPhong);
                roomHs.forEach(hs => {
                    list.push({
                        ...hs,
                        phong_hien_thi: maPhong,
                        ma_phong_target: maPhong,
                    });
                });
            }
        });
        return sortStudentsForRoom(list, 'ALL');
    }, [isGiaoVien, isGiamSatOnly, myDutyRooms, getStudentsForRoom]);

    // Tự động chọn phòng hoặc chế độ gộp
    useEffect(() => {
        // ADMIN: Giữ nguyên như cũ hoàn toàn!
        if (!isGiaoVien) {
            setIsGopMode(false);
            if (urlPhong && visiblePhongList.some(p => p.ma_phong === urlPhong)) {
                setSelectedPhong(visiblePhongList.find(p => p.ma_phong === urlPhong));
            } else if (visiblePhongList.length > 0) {
                const isCurrentValid = selectedPhong && visiblePhongList.some(p => p.ma_phong === selectedPhong.ma_phong);
                if (!isCurrentValid) setSelectedPhong(visiblePhongList[0]);
            } else {
                setSelectedPhong(null);
            }
            return;
        }

        // DÀNH RIÊNG CHO GIÁO VIÊN & HỌC VỤ:
        // Đợi nạp xong phân công phòng
        if (assignedRoomCodes === null) {
            return;
        }

        // Không có phân công phòng trong ca này
        if (visiblePhongList.length === 0) {
            setSelectedPhong(null);
            setIsGopMode(false);
            return;
        }

        // Helper xác định phân nhánh SANH_1 / SANH_2 / SANH_3 mặc định cho GV trực Sảnh
        const pickDefaultSanhRoom = () => {
            try {
                const savedSub = localStorage.getItem('bantru_preferred_sanh_sub');
                if (savedSub && visiblePhongList.some(p => p.ma_phong === savedSub)) {
                    return visiblePhongList.find(p => p.ma_phong === savedSub);
                }
            } catch { /* ignore */ }
            const nameLower = String(user?.fullname || user?.username || '').toLowerCase();
            let targetCode = 'SANH_1';
            if (nameLower.includes('cẩm hạnh') || nameLower.includes('cam hanh')) targetCode = 'SANH_2';
            else if (nameLower.includes('thanh nhật') || nameLower.includes('thanh nhat')) targetCode = 'SANH_3';
            else if (nameLower.includes('công thành') || nameLower.includes('cong thanh')) targetCode = 'SANH_1';
            return visiblePhongList.find(p => p.ma_phong === targetCode) || visiblePhongList[0];
        };

        if (urlPhong && urlPhong !== 'ALL') {
            if (visiblePhongList.some(p => p.ma_phong === urlPhong)) {
                setSelectedPhong(visiblePhongList.find(p => p.ma_phong === urlPhong));
                setIsGopMode(false);
                return;
            }
            if (urlPhong.toUpperCase() === 'SANH' && visiblePhongList.some(p => p.base_phong === 'SANH')) {
                setSelectedPhong(pickDefaultSanhRoom());
                setIsGopMode(false);
                return;
            }
        }

        // Chỉ vào chế độ gộp nếu GV thực sự được phân công từ 2 phòng CSDL khác nhau trở lên (VD: P6, P7, P8)
        // Nếu GV chỉ trực phòng SANH (được tách thành SANH_1, SANH_2, SANH_3 trên giao diện), chọn thẳng 1 danh sách để điểm danh!
        const hasMultipleBaseRooms = Array.isArray(assignedRoomCodes) && assignedRoomCodes.length >= 2 && !assignedRoomCodes.includes('SANH');

        if (urlGop && hasMultipleBaseRooms) {
            setIsGopMode(true);
            setSelectedPhong(null);
            return;
        }

        if (hasMultipleBaseRooms && !urlPhong) {
            setIsGopMode(true);
            setSelectedPhong(null);
        } else if (visiblePhongList.some(p => p.base_phong === 'SANH')) {
            const isCurrentValid = selectedPhong && visiblePhongList.some(p => p.ma_phong === selectedPhong.ma_phong);
            if (!isCurrentValid) setSelectedPhong(pickDefaultSanhRoom());
            setIsGopMode(false);
        } else if (visiblePhongList.length === 1) {
            setSelectedPhong(visiblePhongList[0]);
            setIsGopMode(false);
        } else if (visiblePhongList.length > 0) {
            const isCurrentValid = selectedPhong && visiblePhongList.some(p => p.ma_phong === selectedPhong.ma_phong);
            if (!isCurrentValid) setSelectedPhong(visiblePhongList[0]);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visiblePhongList, urlPhong, urlGop, isGiaoVien, assignedRoomCodes]);

    // Tự động phục hồi bản nháp (LocalStorage + Server Draft) khi đổi phòng hoặc chế độ gộp
    useEffect(() => {
        if (!isGopMode) {
            if (!selectedPhong) return;
            const pStat = phongStatuses.find(ps => ps.ma_phong_id === selectedPhong.ma_phong);
            const isRoomAlreadyChot = pStat?.trang_thai_chot === 'da_chot' || Boolean(pStat?.da_diem_danh);
            const localKey = `bantru_draft_${date}_an_${selectedPhong.ma_phong}`;

            // Nếu phòng đã chốt hoàn tất, xóa bỏ nháp cũ nếu còn sót và không đè dữ liệu thật
            if (isRoomAlreadyChot) {
                try { localStorage.removeItem(localKey); } catch { /* ignore */ }
                return;
            }

            let localItems = [];
            try {
                const cached = localStorage.getItem(localKey);
                if (cached) localItems = JSON.parse(cached);
            } catch (e) {
                console.warn('Local storage draft read error:', e);
            }

            api.get(`/api/diemdanh/draft/?ngay=${date}&loai_truc=0&ma_phong_id=${selectedPhong.ma_phong}`)
                .then(r => {
                    if (r.data?.phong_status?.trang_thai_chot === 'da_chot' || r.data?.draft?.is_chot) {
                        try { localStorage.removeItem(localKey); } catch { /* ignore */ }
                        return;
                    }
                    const serverItems = r.data?.draft?.danh_sach_hs || [];
                    const merged = {};
                    serverItems.forEach(s => { merged[s.id] = s; });
                    localItems.forEach(s => { merged[s.id] = s; });
                    const list = Object.values(merged);
                    if (list.length > 0) {
                        const newOverrides = {};
                        list.forEach(s => {
                            if (s.status === 0) newOverrides[s.id] = 'comat';
                            else if (s.status === 1) newOverrides[s.id] = 'vang';
                            else if (s.status === 2) newOverrides[s.id] = 'phep';
                        });
                        setOverrides(prev => ({ ...prev, ...newOverrides }));
                        const validScannedCount = list.filter(x => x.status !== undefined && x.status !== null).length;
                        if (validScannedCount > 0) {
                            setDraftRestoredMsg(`Đã bảo toàn dữ liệu nháp (${validScannedCount} học sinh đã ghi nhận)`);
                            setTimeout(() => setDraftRestoredMsg(null), 3500);
                        }
                    }
                })
                .catch(() => { });
            return;
        }

        // Chế độ gộp: Nạp nháp từ các phòng phụ trách CHƯA CHỐT
        if (!myDutyRooms || myDutyRooms.length === 0) return;
        const unchotRooms = myDutyRooms.filter(code => {
            const pStat = phongStatuses.find(ps => ps.ma_phong_id === code);
            const isChot = pStat?.trang_thai_chot === 'da_chot' || Boolean(pStat?.da_diem_danh);
            if (isChot) {
                try { localStorage.removeItem(`bantru_draft_${date}_an_${code}`); } catch { /* ignore */ }
                return false;
            }
            return true;
        });
        if (unchotRooms.length === 0) return;

        let totalRestored = 0;
        const allDraftOverrides = {};

        Promise.all(unchotRooms.map(async (code) => {
            let localItems = [];
            try {
                const cached = localStorage.getItem(`bantru_draft_${date}_an_${code}`);
                if (cached) localItems = JSON.parse(cached);
            } catch { /* ignore */ }

            try {
                const r = await api.get(`/api/diemdanh/draft/?ngay=${date}&loai_truc=0&ma_phong_id=${code}`);
                if (r.data?.phong_status?.trang_thai_chot === 'da_chot' || r.data?.draft?.is_chot) {
                    try { localStorage.removeItem(`bantru_draft_${date}_an_${code}`); } catch { /* ignore */ }
                    return;
                }
                const serverItems = r.data?.draft?.danh_sach_hs || [];
                const merged = {};
                serverItems.forEach(s => { merged[s.id] = s; });
                localItems.forEach(s => { merged[s.id] = s; });
                const list = Object.values(merged);
                list.forEach(s => {
                    if (s.status === 0) {
                        allDraftOverrides[s.id] = 'comat';
                        totalRestored++;
                    } else if (s.status === 1) {
                        allDraftOverrides[s.id] = 'vang';
                        totalRestored++;
                    } else if (s.status === 2) {
                        allDraftOverrides[s.id] = 'phep';
                        totalRestored++;
                    }
                });
            } catch { /* ignore */ }
        })).then(() => {
            if (Object.keys(allDraftOverrides).length > 0) {
                setOverrides(prev => ({ ...prev, ...allDraftOverrides }));
                setDraftRestoredMsg(`Đã bảo toàn dữ liệu nháp của các phòng (${totalRestored} học sinh đã ghi nhận)`);
                setTimeout(() => setDraftRestoredMsg(null), 3500);
            }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isGopMode, selectedPhong, date, myDutyRooms]);

    // Phòng đơn lẻ đang được chọn (từ thanh lọc phòng gộp hoặc từ sidebar)
    const activeSingleRoom = useMemo(() => {
        if (!isGopMode && selectedPhong) return selectedPhong.ma_phong;
        if (isGopMode && filterSubPhong && filterSubPhong !== 'ALL') return filterSubPhong;
        return null;
    }, [isGopMode, selectedPhong, filterSubPhong]);

    // Bảng tra nhanh trạng thái chốt O(1) theo mã phòng
    const roomChotMap = useMemo(() => {
        const map = {};
        phongStatuses.forEach(ps => {
            map[ps.ma_phong_id] = ps.trang_thai_chot === 'da_chot' || Boolean(ps.da_diem_danh);
        });
        return map;
    }, [phongStatuses]);

    // Trạng thái chốt phòng hiện tại (cho phòng đang chọn, hoặc phòng đơn trong chế độ gộp)
    const currentPhongStatus = useMemo(() => {
        const targetRoom = activeSingleRoom || selectedPhong?.ma_phong;
        if (!targetRoom) return null;
        return phongStatuses.find(ps => ps.ma_phong_id === targetRoom);
    }, [phongStatuses, selectedPhong, activeSingleRoom]);

    const isDaChot = currentPhongStatus?.trang_thai_chot === 'da_chot' || Boolean(currentPhongStatus?.da_diem_danh);

    // Danh sách học sinh trong phòng hoặc chế độ gộp (GV Hỗ trợ giám sát không hiện danh sách HS)
    const students = useMemo(() => {
        if (isGiamSatOnly) return [];
        if (isGopMode) {
            let baseList = allAssignedStudents;
            if (filterSubPhong && filterSubPhong !== 'ALL') {
                baseList = baseList.filter(s => (s.phong_hien_thi || s.phong_an) === filterSubPhong);
            }
            return baseList.map(s => {
                const effectivePhong = s.phong_hien_thi || s.phong_an || s.ma_phong_target;
                let st = overrides[s.id];
                if (st === undefined) {
                    if (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null) {
                        st = STATUS_MAP[diemDanhDb[s.id]];
                    } else {
                        const isRoomChot = Boolean(roomChotMap[effectivePhong]);
                        st = isRoomChot ? 'vang' : 'chua_diem_danh';
                    }
                }
                return {
                    ...s,
                    phong_hien_thi: effectivePhong,
                    trang_thai: st,
                };
            });
        }

        if (!selectedPhong) return [];
        return getStudentsForRoom(selectedPhong.ma_phong)
            .map(s => {
                let st = overrides[s.id];
                if (st === undefined) {
                    if (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null) {
                        st = STATUS_MAP[diemDanhDb[s.id]];
                    } else {
                        st = isDaChot ? 'vang' : 'chua_diem_danh';
                    }
                }
                return {
                    ...s,
                    phong_hien_thi: selectedPhong.ma_phong,
                    trang_thai: st,
                };
            });
    }, [isGiamSatOnly, isGopMode, filterSubPhong, allAssignedStudents, selectedPhong, overrides, diemDanhDb, roomChotMap, isDaChot, getStudentsForRoom]);

    const scannedIds = useMemo(() => new Set(students.filter(s => s.trang_thai === 'comat').map(s => s.id)), [students]);

    // Thống kê nhanh sĩ số
    const roomCounts = useMemo(() => {
        let comat = 0, vang = 0, phep = 0, chua = 0;
        students.forEach(s => {
            if (s.trang_thai === 'comat') comat++;
            else if (s.trang_thai === 'vang') vang++;
            else if (s.trang_thai === 'phep') phep++;
            else chua++;
        });
        return { comat, vang, phep, chua };
    }, [students]);

    // Thống kê chi tiết theo từng phòng cho Modal chốt liên phòng
    const multiRoomSummary = useMemo(() => {
        const rooms = (isGiaoVien && myDutyRooms.length > 0) ? myDutyRooms : (isGopMode ? myDutyRooms : []);
        if (rooms.length === 0) return [];
        return rooms.map(maPhong => {
            const roomHs = allAssignedStudents.filter(s => (s.phong_hien_thi || s.phong_an) === maPhong);
            let comat = 0, vang = 0, phep = 0, chua = 0;
            roomHs.forEach(s => {
                const curSt = overrides[s.id] ?? (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null ? STATUS_MAP[diemDanhDb[s.id]] : 'chua_diem_danh');
                if (curSt === 'comat') comat++;
                else if (curSt === 'vang') vang++;
                else if (curSt === 'phep') phep++;
                else chua++;
            });
            const pStatus = phongStatuses.find(ps => ps.ma_phong_id === maPhong);
            const isChot = pStatus?.trang_thai_chot === 'da_chot' || Boolean(pStatus?.da_diem_danh);
            return {
                ma_phong: maPhong,
                total: roomHs.length,
                comat,
                vang,
                phep,
                chua,
                isChot,
                pStatus
            };
        });
    }, [isGopMode, isGiaoVien, myDutyRooms, allAssignedStudents, overrides, diemDanhDb, phongStatuses]);

    // ── AUTOSAVE (TỰ ĐỘNG LƯU BẢN NHÁP CHO GIÁO VIÊN) ──
    // Mỗi khi giáo viên chọn/đổi trạng thái (bằng tay, quét QR, hoặc chọn tất cả):
    // 1. Lưu ngay tức thì vào LocalStorage để không bao giờ bị mất nếu lỡ reload/thoát app
    // 2. Debounce 1.2 giây tự động đồng bộ lên server draft
    useEffect(() => {
        if (!overrides || Object.keys(overrides).length === 0) return;
        if (!canTeacherOperate && isGiaoVien) return;

        const allSource = allAssignedStudents.length > 0 ? allAssignedStudents : students;
        if (allSource.length === 0) return;

        const roomsToSave = isGopMode ? myDutyRooms : (selectedPhong ? [selectedPhong.ma_phong] : []);
        if (roomsToSave.length === 0) return;

        // Lưu tức thì vào LocalStorage
        roomsToSave.forEach(roomCode => {
            const roomStudents = allSource.filter(s => (s.phong_hien_thi || s.phong_an || s.ma_phong_target) === roomCode);
            if (roomStudents.length === 0) return;

            const draftList = roomStudents.map(s => {
                const st = overrides[s.id] ?? (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null ? STATUS_MAP[diemDanhDb[s.id]] : null);
                if (st === 'comat') return { id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 0, scanned_at: new Date().toISOString(), phuong_thuc: 'thu_cong' };
                if (st === 'vang') return { id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 1, scanned_at: new Date().toISOString(), phuong_thuc: 'thu_cong' };
                if (st === 'phep') return { id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 2, scanned_at: new Date().toISOString(), phuong_thuc: 'thu_cong' };
                return null;
            }).filter(Boolean);

            if (draftList.length > 0) {
                try {
                    localStorage.setItem(`bantru_draft_${date}_an_${roomCode}`, JSON.stringify(draftList));
                } catch (e) {
                    console.warn('LocalStorage save error:', e);
                }
            }
        });
        setLastLocalSaveTime(new Date());

        // Debounce 1.5 giây: tự động lưu trực tiếp dữ liệu điểm danh vào CSDL và đồng bộ bản nháp
        const timer = setTimeout(async () => {
            const recordsToSave = [];
            const updatedDb = {};
            const savedHsIds = [];

            roomsToSave.forEach(roomCode => {
                const roomStudents = allSource.filter(s => (s.phong_hien_thi || s.phong_an || s.ma_phong_target) === roomCode);
                const draftList = [];

                roomStudents.forEach(s => {
                    const curSt = overrides[s.id] ?? (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null ? STATUS_MAP[diemDanhDb[s.id]] : null);
                    if (curSt && curSt !== 'chua_diem_danh' && INV_STATUS_MAP[curSt] !== null && INV_STATUS_MAP[curSt] !== undefined) {
                        recordsToSave.push({
                            ma_hs: s.id,
                            ngay: date,
                            status: INV_STATUS_MAP[curSt],
                            ma_phong: roomCode,
                        });
                        updatedDb[s.id] = INV_STATUS_MAP[curSt];
                        if (overrides[s.id] !== undefined) {
                            savedHsIds.push(s.id);
                        }
                    }
                    if (curSt === 'comat') draftList.push({ id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 0, scanned_at: new Date().toISOString(), phuong_thuc: 'thu_cong' });
                    else if (curSt === 'vang') draftList.push({ id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 1, scanned_at: new Date().toISOString(), phuong_thuc: 'thu_cong' });
                    else if (curSt === 'phep') draftList.push({ id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 2, scanned_at: new Date().toISOString(), phuong_thuc: 'thu_cong' });
                });

                if (draftList.length > 0) {
                    api.post('/api/diemdanh/draft-sync/', {
                        ngay: date,
                        loai_truc: 0,
                        ma_phong_id: roomCode,
                        danh_sach_hs: draftList
                    }).catch(err => {
                        console.warn('Draft sync to server error:', err);
                    });
                }
            });

            if (recordsToSave.length > 0) {
                try {
                    await api.post('/api/diemdanh/save/', { loai: 'an', records: recordsToSave });
                    setDiemDanhDb(prev => ({ ...prev, ...updatedDb }));
                    setOverrides(prev => {
                        const next = { ...prev };
                        savedHsIds.forEach(id => { delete next[id]; });
                        return next;
                    });

                    setLastSyncedTime(new Date());
                } catch (err) {
                    console.warn('Auto save to DB error:', err);
                }
            }
        }, 1500);

        return () => clearTimeout(timer);
    }, [overrides, date, isGopMode, myDutyRooms, selectedPhong, allAssignedStudents, students, canTeacherOperate, isGiaoVien, diemDanhDb]);

    // Xác nhận học sinh từ camera quét mã QR (Zero data loss, hỗ trợ liên phòng)
    const handleConfirmStudent = (student) => {
        if (!canTeacherOperate) {
            if (date > todayVN()) showAlert('Không thể điểm danh cho ngày chưa đến trong tương lai.', 'warning');
            return;
        }
        const studentRoom = student.phong_hien_thi || student.phong_an || student.ma_phong_target || selectedPhong?.ma_phong;

        setOverrides(prev => ({ ...prev, [student.id]: 'comat' }));

        // Lưu tức thì vào LocalStorage & Đồng bộ nền lên server draft của đúng phòng đó
        if (studentRoom) {
            const localKey = `bantru_draft_${date}_an_${studentRoom}`;
            const allSource = allAssignedStudents.length > 0 ? allAssignedStudents : students;
            const targetRoomStudents = allSource.filter(s => (s.phong_hien_thi || s.phong_an || s.ma_phong_target) === studentRoom);

            const draftList = targetRoomStudents.map(s => {
                const st = (s.id === student.id)
                    ? 'comat'
                    : (overrides[s.id] ?? (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null ? STATUS_MAP[diemDanhDb[s.id]] : 'chua_diem_danh'));
                if (st === 'comat') {
                    return { id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 0, scanned_at: new Date().toISOString(), phuong_thuc: 'qr' };
                }
                if (st === 'vang') {
                    return { id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 1, scanned_at: new Date().toISOString(), phuong_thuc: 'manual' };
                }
                if (st === 'phep') {
                    return { id: s.id, ho_ten: s.ho_ten, lop: s.lop, status: 2, scanned_at: new Date().toISOString(), phuong_thuc: 'manual' };
                }
                return null;
            }).filter(Boolean);

            try {
                localStorage.setItem(localKey, JSON.stringify(draftList));
                setLastLocalSaveTime(new Date());
            } catch (err) {
                console.warn('LocalStorage save error:', err);
            }

            api.post('/api/diemdanh/draft-sync/', {
                ngay: date,
                loai_truc: 0,
                ma_phong_id: studentRoom,
                danh_sach_hs: draftList
            }).then(r => {
                if (r.data?.ok) setLastSyncedTime(new Date());
            }).catch(err => {
                console.warn('Draft sync to server error:', err);
            });
        }
    };

    // Chốt dữ liệu phòng đơn lẻ lên Tổng
    const handleChotPhong = async () => {
        if (date > todayVN()) {
            showAlert('Không thể chốt sổ điểm danh cho ngày chưa đến trong tương lai.', 'warning');
            return;
        }
        const targetRoom = activeSingleRoom || selectedPhong?.ma_phong;
        if (!targetRoom) return;

        // Lấy đúng danh sách học sinh của phòng đang chọn
        let targetStudents = (allAssignedStudents.length > 0 ? allAssignedStudents : students).filter(
            s => (s.phong_hien_thi || s.phong_an || s.ma_phong_target) === targetRoom
        );
        if (targetStudents.length === 0 && !isGopMode && students.length > 0) {
            targetStudents = students;
        }
        if (targetStudents.length === 0) return;

        const updatedOverrides = {};
        const danhSachHs = targetStudents.map(s => {
            const curSt = overrides[s.id] ?? (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null ? STATUS_MAP[diemDanhDb[s.id]] : 'chua_diem_danh');
            const isUnchecked = curSt === 'chua_diem_danh' || !curSt;
            if (isUnchecked) {
                updatedOverrides[s.id] = 'vang';
            }
            const finalSt = isUnchecked ? 1 : (INV_STATUS_MAP[curSt] ?? 1);
            return {
                id: s.id,
                ho_ten: s.ho_ten,
                lop: s.lop,
                status: finalSt,
                phuong_thuc: 'thu_cong'
            };
        });

        if (Object.keys(updatedOverrides).length > 0) {
            setOverrides(prev => ({ ...prev, ...updatedOverrides }));
        }

        setChotting(true);
        try {
            const pStat = phongStatuses.find(ps => ps.ma_phong_id === targetRoom);
            const isTargetRoomChot = pStat?.trang_thai_chot === 'da_chot' || Boolean(pStat?.da_diem_danh);

            const res = await api.post('/api/diemdanh/chot-phong/', {
                ngay: date,
                loai_truc: 0,
                ma_phong_id: targetRoom,
                danh_sach_hs: danhSachHs,
                ghi_chu: isTargetRoomChot ? 'Cập nhật bổ sung' : 'Chốt điểm danh phòng thành công'
            });

            if (res.data?.ok) {
                showAlert(res.data.message || `Đã chốt danh sách phòng ${targetRoom} thành công!`, 'success');
                setShowChotConfirmModal(false);
                try {
                    localStorage.removeItem(`bantru_draft_${date}_an_${targetRoom}`);
                } catch { /* ignore */ }
                setOverrides(prev => {
                    const next = { ...prev };
                    targetStudents.forEach(s => { delete next[s.id]; });
                    return next;
                });
                await fetchDiemDanh(date, true);
            }
        } catch (err) {
            showAlert(err.response?.data?.error || 'Lỗi khi chốt điểm danh lên Tổng', 'danger');
        } finally {
            setChotting(false);
        }
    };



    // Chốt tất cả các phòng phụ trách của GV lên Tổng (cả 3 phòng)
    const handleChotAllRooms = async () => {
        if (date > todayVN()) {
            showAlert('Không thể chốt sổ điểm danh cho ngày chưa đến trong tương lai.', 'warning');
            return;
        }
        const roomsToChot = (isGiaoVien && myDutyRooms.length > 0) ? myDutyRooms : (isGopMode ? myDutyRooms : (selectedPhong ? [selectedPhong.ma_phong] : []));
        if (roomsToChot.length === 0) return;
        setChotting(true);
        try {
            let successCount = 0;
            const updatedOverrides = {};

            for (const maPhong of roomsToChot) {
                const roomStudents = (allAssignedStudents.length > 0 ? allAssignedStudents : students).filter(s => (s.phong_hien_thi || s.phong_an) === maPhong);
                if (roomStudents.length === 0) continue;

                const danhSachHs = roomStudents.map(s => {
                    const curSt = overrides[s.id] ?? (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null ? STATUS_MAP[diemDanhDb[s.id]] : 'chua_diem_danh');
                    const isUnchecked = curSt === 'chua_diem_danh' || !curSt;
                    if (isUnchecked) {
                        updatedOverrides[s.id] = 'vang';
                    }
                    const finalSt = isUnchecked ? 1 : (INV_STATUS_MAP[curSt] ?? 1);
                    return {
                        id: s.id,
                        ho_ten: s.ho_ten,
                        lop: s.lop,
                        status: finalSt,
                        phuong_thuc: 'thu_cong'
                    };
                });

                const pStat = phongStatuses.find(ps => ps.ma_phong_id === maPhong);
                const isRoomChot = pStat?.trang_thai_chot === 'da_chot' || Boolean(pStat?.da_diem_danh);

                const res = await api.post('/api/diemdanh/chot-phong/', {
                    ngay: date,
                    loai_truc: 0,
                    ma_phong_id: maPhong,
                    danh_sach_hs: danhSachHs,
                    ghi_chu: isRoomChot ? 'Cập nhật bổ sung' : 'Chốt điểm danh liên phòng thành công'
                });
                if (res.data?.ok) {
                    successCount++;
                    try {
                        localStorage.removeItem(`bantru_draft_${date}_an_${maPhong}`);
                    } catch { /* ignore */ }
                }
            }

            if (Object.keys(updatedOverrides).length > 0) {
                setOverrides(prev => ({ ...prev, ...updatedOverrides }));
            }

            showAlert(`Đã chốt sổ thành công cho cả ${successCount}/${roomsToChot.length} phòng phụ trách gửi lên Tổng!`, 'success');
            setShowMultiChotModal(false);
            setOverrides({});
            await fetchDiemDanh(date, true);
        } catch (err) {
            showAlert(err.response?.data?.error || 'Lỗi khi chốt điểm danh lên Tổng', 'danger');
        } finally {
            setChotting(false);
        }
    };

    const otherRoomMatches = useMemo(() => {
        if (!searchTerm || !searchTerm.trim()) return [];
        const term = searchTerm.trim();
        const cleanDigits = term.replace(/^(?:MSBT|HS|THE|CARD|MA|ID)[:\s_-]*/i, '').trim();
        const isNum = /^\d+$/.test(cleanDigits);
        if (!isNum && term.length < 2) return [];

        const list = hsList.filter(s => {
            const ph = s.phong_an;
            if (!ph || (selectedPhong && ph === selectedPhong.ma_phong)) return false;
            return matchStudentSearch(s, term);
        });

        if (isNum) {
            const numQ = parseInt(cleanDigits, 10);
            list.sort((a, b) => {
                const aId = Number(a.raw_id ?? a.id);
                const bId = Number(b.raw_id ?? b.id);
                const aExact = aId === numQ ? -1 : 1;
                const bExact = bId === numQ ? -1 : 1;
                return aExact - bExact;
            });
        }

        return list.slice(0, 5);
    }, [searchTerm, hsList, selectedPhong]);

    // Danh sách học sinh trong phòng sau khi lọc tìm kiếm (hỗ trợ tìm theo tên hoặc mã HS 1, 2, 10, 180...)
    const filteredStudents = useMemo(() => {
        if (!searchTerm || !searchTerm.trim()) return students;
        const res = students.filter(s => matchStudentSearch(s, searchTerm));
        const clean = searchTerm.trim().replace(/^(?:MSBT|HS|THE|CARD|MA|ID)[:\s_-]*/i, '').trim();
        if (/^\d+$/.test(clean)) {
            const numQ = parseInt(clean, 10);
            res.sort((a, b) => {
                const aId = Number(a.raw_id ?? a.id);
                const bId = Number(b.raw_id ?? b.id);
                const aExact = aId === numQ ? -1 : 1;
                const bExact = bId === numQ ? -1 : 1;
                return aExact - bExact;
            });
        }
        return res;
    }, [students, searchTerm]);

    // Nhấn Enter khi tìm kiếm để đánh dấu có mặt nhanh hoặc cảnh báo nhầm phòng
    const handleSearchKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (filteredStudents.length === 1) {
                const s = filteredStudents[0];
                if (!canTeacherOperate) {
                    if (isGiaoVien) {
                        if (!hasTeacherDuty) showAlert(`Thầy/Cô không có lịch phân công trực trong ngày ${fmtDate(date)}.`, 'warning');
                        else if (!isDateToday) showAlert(`Theo quy định, hệ thống chỉ mở điểm danh vào đúng khung giờ ăn từ ${shiftTiming.startLabel} đến ${shiftTiming.endLabel} ngày ${fmtDate(date)}.`, 'warning');
                        else if (shiftTiming.state === 'sap_den') showAlert(`Chưa đến giờ điểm danh ca ăn (${shiftTiming.startLabel} – ${shiftTiming.endLabel}). Hệ thống sẽ mở lúc ${shiftTiming.startLabel}.`, 'warning');
                        else if (shiftTiming.state === 'da_qua_gio') showAlert(`Đã hết khung giờ điểm danh ca ăn (${shiftTiming.startLabel} – ${shiftTiming.endLabel}). Hệ thống đã tự động khóa sổ.`, 'warning');
                    }
                    return;
                }
                changeStatus(s.id, 'comat');
                setSearchTerm('');
            } else if (filteredStudents.length === 0 && otherRoomMatches.length > 0) {
                const m = otherRoomMatches[0];
                const r = m.phong_an ? (m.phong_an.toLowerCase().startsWith('phòng') ? m.phong_an : `Phòng Ăn ${m.phong_an}`) : 'phòng khác';
                showAlert(`Học sinh ${m.ho_ten} (${m.lop}) thuộc ${r}`, 'info');
            }
        }
    };

    const roomStats = useMemo(() => {
        let markedCount = 0;
        const markedRooms = new Set();
        visiblePhongList.forEach(p => {
            const pStatus = phongStatuses.find(ps => ps.ma_phong_id === p.ma_phong);
            const isChot = pStatus?.trang_thai_chot === 'da_chot' || Boolean(pStatus?.da_diem_danh);
            const isAutoChot = Boolean(
                isChot && (
                    pStatus?.is_auto_chot ||
                    pStatus?.ma_gv_chot_id == null ||
                    pStatus?.ten_nguoi_chot === 'Hệ thống' ||
                    pStatus?.ghi_chu_chot?.toLowerCase().includes('hệ thống')
                )
            );
            const isGvChot = Boolean(isChot && !isAutoChot);

            const hsTrongPhong = getStudentsForRoom(p.ma_phong);
            const isAllStudentsMarked = hsTrongPhong.length > 0 && hsTrongPhong.every(hs => (overrides[hs.id] !== undefined || diemDanhDb[hs.id] != null));

            // Chỉ tính là đã điểm/chốt hoàn tất nếu do GV chốt sổ hoặc GV đã tích điểm danh đầy đủ các em trong phiên trực
            if (isGvChot || (!isAutoChot && isAllStudentsMarked)) {
                markedCount++;
                markedRooms.add(p.ma_phong);
            }
        });
        return { markedCount, unmarkedCount: visiblePhongList.length - markedCount, markedRooms };
    }, [visiblePhongList, diemDanhDb, overrides, getStudentsForRoom, phongStatuses]);

    const changeStatus = (id, st) => {
        if (!canTeacherOperate) {
            if (date > todayVN()) {
                showAlert('Không thể điểm danh cho ngày chưa đến trong tương lai. Hệ thống chỉ cho phép thao tác với ngày hiện tại và ngày quá khứ.', 'warning');
                return;
            }
            if (isGiaoVien) {
                if (!hasTeacherDuty) showAlert(`Thầy/Cô không có lịch phân công trực trong ngày ${fmtDate(date)}.`, 'warning');
                else if (!isDateToday) showAlert(`Theo quy định, hệ thống chỉ mở điểm danh vào đúng khung giờ ăn từ ${shiftTiming.startLabel} đến ${shiftTiming.endLabel} ngày ${fmtDate(date)}.`, 'warning');
                else if (shiftTiming.state === 'sap_den') showAlert(`Chưa đến giờ điểm danh ca ăn (${shiftTiming.startLabel} – ${shiftTiming.endLabel}). Hệ thống sẽ mở lúc ${shiftTiming.startLabel}.`, 'warning');
                else if (shiftTiming.state === 'da_qua_gio') showAlert(`Đã hết khung giờ điểm danh ca ăn (${shiftTiming.startLabel} – ${shiftTiming.endLabel}). Hệ thống đã tự động khóa sổ.`, 'warning');
            }
            return;
        }
        const curSt = overrides[id] ?? (diemDanhDb[id] !== undefined && diemDanhDb[id] !== null ? STATUS_MAP[diemDanhDb[id]] : 'chua_diem_danh');
        if (!isAdmin && curSt === 'phep') {
            showAlert('Học sinh đã được Admin duyệt phép. Chỉ Admin mới có thể sửa đổi trạng thái.', 'info');
            return;
        }
        if (!isAdmin && st === 'phep') {
            showAlert('Chỉ Admin mới có quyền ghi Phép khi điểm danh.', 'warning');
            return;
        }
        setOverrides(p => ({ ...p, [id]: st }));
        setSaved(false);
    };
    const setAll = (st) => {
        if (!canTeacherOperate) {
            if (date > todayVN()) {
                showAlert('Không thể điểm danh cho ngày chưa đến trong tương lai.', 'warning');
            }
            return;
        }
        const o = {};
        // Khi chọn gộp: áp dụng cho tất cả HS trong cả 3 phòng
        // Khi chọn từng phòng: CHỈ áp dụng cho học sinh của phòng đang chọn
        const targetList = isGopMode ? allAssignedStudents : students;

        targetList.forEach(s => {
            // Khi đánh dấu tất cả có mặt, giữ nguyên học sinh đã báo phép
            if (st === 'comat' && s.trang_thai === 'phep') {
                o[s.id] = 'phep';
            } else {
                o[s.id] = st;
            }
        });
        setOverrides(prev => ({ ...prev, ...o }));
        setSaved(false);
    };

    const handleSave = async () => {
        if (!canTeacherOperate) {
            if (date > todayVN()) {
                return showAlert('Không thể lưu điểm danh cho ngày chưa đến trong tương lai. Hệ thống chỉ cho phép thao tác với ngày hiện tại và ngày quá khứ.', 'warning');
            }
            if (isGiaoVien) {
                if (!hasTeacherDuty) return showAlert(`Thầy/Cô không có lịch phân công trực trong ngày ${fmtDate(date)}.`, 'warning');
                if (!isDateToday) return showAlert(`Theo quy định, hệ thống chỉ mở điểm danh vào đúng khung giờ ăn từ ${shiftTiming.startLabel} đến ${shiftTiming.endLabel} ngày ${fmtDate(date)}.`, 'warning');
                if (shiftTiming.state === 'sap_den') return showAlert(`Chưa đến giờ điểm danh ca ăn (${shiftTiming.startLabel} – ${shiftTiming.endLabel}). Hệ thống sẽ mở lúc ${shiftTiming.startLabel}.`, 'warning');
                if (shiftTiming.state === 'da_qua_gio') return showAlert(`Đã hết khung giờ điểm danh ca ăn (${shiftTiming.startLabel} – ${shiftTiming.endLabel}). Hệ thống đã tự động khóa sổ.`, 'warning');
            }
            return;
        }
        if (!isAllowedTime()) {
            return showAlert(`Ngoài khung giờ điểm danh quy định (${shiftTiming.startLabel} – ${shiftTiming.endLabel})!`, 'warning');
        }

        // TÁCH BẠCH RÕ RÀNG:
        // - Khi đang chọn tất cả các phòng (chế độ gộp filterSubPhong === 'ALL'): Lưu cả các phòng phụ trách
        // - Khi chọn từng phòng (activeSingleRoom): CHỈ LƯU TỪNG PHÒNG ĐANG CHỌN
        const isSavingAll = !activeSingleRoom;
        const targetStudents = activeSingleRoom
            ? (allAssignedStudents.length > 0 ? allAssignedStudents : students).filter(s => (s.phong_hien_thi || s.phong_an || s.ma_phong_target) === activeSingleRoom)
            : (allAssignedStudents.length > 0 ? allAssignedStudents : students);

        if (targetStudents.length === 0) return;

        // CHỈ LƯU TẠM NHỮNG HỌC SINH ĐÃ ĐƯỢC TÍCH / CHỌN TRẠNG THÁI (Có mặt, Vắng, Phép)
        // CÒN HỌC SINH CHƯA ĐIỂM DANH THÌ ĐỂ TRỐNG (KHÔNG GỬI VẮNG, TRÁNH TRÙNG VỚI HS VẮNG THẬT)
        const records = [];
        for (const s of targetStudents) {
            const effectivePhong = s.phong_hien_thi || s.phong_an || s.ma_phong_target || activeSingleRoom || selectedPhong?.ma_phong;
            const curSt = overrides[s.id] ?? (diemDanhDb[s.id] !== undefined && diemDanhDb[s.id] !== null ? STATUS_MAP[diemDanhDb[s.id]] : null);
            if (curSt && curSt !== 'chua_diem_danh' && INV_STATUS_MAP[curSt] !== null && INV_STATUS_MAP[curSt] !== undefined) {
                records.push({
                    ma_hs: s.id,
                    ngay: date,
                    status: INV_STATUS_MAP[curSt],
                    ma_phong: effectivePhong,
                });
            }
        }

        if (records.length === 0) {
            return showAlert('Chưa có học sinh nào được tích chọn trạng thái để lưu tạm.', 'info');
        }

        setSaving(true);
        try {
            await api.post('/api/diemdanh/save/', { loai: 'an', records });

            setDiemDanhDb(prev => {
                const next = { ...prev };
                records.forEach(r => { next[r.ma_hs] = r.status; });
                return next;
            });
            // Xóa overrides của các học sinh vừa được nộp (học sinh các phòng khác chưa nộp vẫn giữ nguyên)
            setOverrides(prev => {
                const next = { ...prev };
                records.forEach(r => { delete next[r.ma_hs]; });
                return next;
            });
            setSaved(true);
            setTimeout(() => setSaved(false), 3000);

            await fetchDiemDanh(date, true);
            const roomMsg = isSavingAll ? `cho cả ${myDutyRooms.length} phòng phụ trách` : `phòng ${activeSingleRoom}`;
            showAlert(`Đã lưu tạm thành công điểm danh ${roomMsg} (${records.length} học sinh đã tích)! Các học sinh chưa chọn vẫn được giữ để trống.`, 'success');
        } catch (err) {
            showAlert(err.response?.data?.error || 'Lỗi khi lưu điểm danh');
        } finally { setSaving(false); }
    };

    // ── Hàm chia danh sách HS theo số GV điểm danh (HT.A: chia theo DS1, DS2, DS3; phòng khác chia đều) ──
    const splitByTeachers = (students, numTeachers, maPhong = '') => {
        return splitStudentsByTeachers(students, numTeachers, maPhong);
    };

    // ── In danh sách ĂN 1 ngày đặc biệt – theo phòng & chia tờ theo GV ────────
    const exportOneDayPDF = async () => {
        // Lấy toàn bộ HS được phép trong ngày này
        const allowed = hsList.filter(hs => isHsAllowed(hs));
        const extraIds = new Set(allowed.map(h => h.id));
        const extra = extraHsList.filter(x => !extraIds.has(x.id));
        const dsList = [...allowed, ...extra].sort((a, b) => a.id - b.id);

        if (dsList.length === 0) return showAlert('Không có học sinh nào trong ngày này!', 'warning');

        // Fetch điểm danh của ngày hiện tại (kiểm tra ràng buộc chốt điểm danh)
        let ddMap = {};
        try {
            const r = await api.get(`/api/diemdanh/range/?tu=${date}&den=${date}&loai=an`);
            if (r.data?.ok) ddMap = r.data.map;
        } catch (err) {
            return showAlert(err.response?.data?.error || 'Chưa chốt điểm danh đầy đủ! Không thể in danh sách học sinh.', 'warning');
        }

        const getSymHTML = (hsId) => {
            const val = ddMap[hsId]?.[date]?.an;
            if (val === 0) return '<span class="mk-c">✓</span>';
            if (val === 1) return '<span class="mk-v">✗</span>';
            if (val === 2) return '<span class="mk-p">P</span>';
            return '';
        };

        // Tính effectivePhong cho mỗi HS
        const getEffectivePhong = (s) => {
            const extraEntry = extraHsList.find(x => x.id === s.id);
            const groupPhong = cauhinhNgay?.lop_phong_an?.[s.lop];
            return extraEntry?.phong_an || groupPhong || phongTamAn || s.phong_an || '';
        };

        // Nhóm HS theo effectivePhong
        const byPhong = {};
        dsList.forEach(s => {
            const ph = getEffectivePhong(s);
            if (!byPhong[ph]) byPhong[ph] = [];
            byPhong[ph].push(s);
        });

        const today = new Date();
        const todayStr = `TP Hồ Chí Minh, ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}`;

        const css = `
* { margin:0; padding:0; box-sizing:border-box; }
body { font-family:'Times New Roman',Times,serif; font-size:11pt; color:#000; }
.mk-c { color:#16a34a; font-weight:bold; }
.mk-v { color:#dc2626; font-weight:bold; }
.mk-p { color:#d97706; font-weight:bold; }
.room-block { page-break-before: always; }
.room-block:first-of-type { page-break-before: auto; }
.hdr-inner { width:100%; border-collapse:collapse; margin-bottom:4px; }
.hdr-inner td { border:none; padding:2px 4px; vertical-align:middle; }
.hdr-school { width:22%; text-align:center; font-size:10pt; line-height:1.4; }
.hdr-title { text-align:center; }
.hdr-title h1 { font-size:14pt; font-weight:bold; text-transform:uppercase; margin:0; }
.hdr-title h2 { font-size:11pt; font-weight:bold; margin-top:2px; }
.hdr-dummy { width:22%; }
.dt { width:100%; border-collapse:collapse; }
.dt th { border:0.8px solid #333; padding:4px 2px; text-align:center; background:#ececec; font-weight:bold; font-size:9pt; }
.dt td { border:0.8px solid #555; padding:4px 2px; vertical-align:middle; font-size:11pt; }
.col-stt{width:6mm;text-align:center;}
.col-msbt{width:10mm;text-align:center;font-weight:bold;}
.col-gt{width:7mm;text-align:center;}
.col-lop{width:12mm;text-align:center;}
.col-phong{width:11mm;text-align:center;}
.col-dd{width:10mm;text-align:center;}
.col-ghichu{width:14mm;}
.ft-wrap{width:100%;margin-top:10px;font-size:9pt;display:flex;justify-content:space-between;page-break-inside:avoid;}
.ft-left{flex:1;line-height:1.7;}
.ft-right{flex:1;text-align:center;}
.sig-title{font-weight:bold;margin-top:4px;}
.sig-space{height:44px;}
.sig-name{font-weight:bold;font-style:italic;}
.stat-box{margin-top:4px;margin-bottom:6px;padding:4px 10px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:4px;font-size:9.5pt;display:inline-flex;gap:16px;}
@page{size:A4 portrait;margin:1cm 0.8cm 1.2cm 0.8cm;}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}*{color:#000!important;}.dt th{background:#ececec!important;}}`;

        // Sinh HTML cho tất cả các phòng
        const phongCodes = Object.keys(byPhong).sort();
        const htmlPages = phongCodes.flatMap(ma_phong => {
            const roomStudents = sortStudentsForRoom(byPhong[ma_phong], ma_phong);
            const phongInfo = phongList.find(p => p.ma_phong === ma_phong);
            const numTeachers = phongInfo?.sl_diem_danh || 1;
            const roomTotal = roomStudents.length;
            const roomComat = roomStudents.filter(s => ddMap[s.id]?.[date]?.an === 0).length;
            const roomVang = roomStudents.filter(s => ddMap[s.id]?.[date]?.an === 1).length;
            const roomPhep = roomStudents.filter(s => ddMap[s.id]?.[date]?.an === 2).length;
            const total10 = roomStudents.filter(s => s.lop?.startsWith('10')).length;
            const total11 = roomStudents.filter(s => s.lop?.startsWith('11')).length;
            const total12 = roomStudents.filter(s => s.lop?.startsWith('12')).length;
            const roomClasses = [...new Set(roomStudents.map(s => s.lop).filter(Boolean))].sort();
            const roomLopList = roomClasses.length > 0 ? roomClasses.join(', ') : 'Không rõ';

            const isHTA = isHTARoom(ma_phong);
            const chunks = splitByTeachers(roomStudents, numTeachers, ma_phong);
            const totalPages = chunks.length;
            let off = 0;
            const offsets = chunks.map(chunk => { const o = off; off += chunk.length; return o; });

            return chunks.map((chunk, pageIdx) => {
                chunk = sortStudentsForRoom(chunk, ma_phong);
                const pageLabel = totalPages > 1 ? ` (Tờ ${pageIdx + 1}/${totalPages})` : '';
                const chunkClasses = [...new Set(chunk.map(s => s.lop).filter(Boolean))].sort();
                const displayLopList = isHTA && chunkClasses.length > 0 ? chunkClasses.join(', ') : roomLopList;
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

                const siSpAn = resolveSchoolInfo(systemStatus, date);
                return `<div class="room-block">
<table class="hdr-inner"><tr>
  <td class="hdr-school">${siSpAn.tenTruongHtml2Lines}</td>
  <td class="hdr-title">
    <h1>ĐIỂM DANH ĂN TRƯA</h1>
    <h2>NĂM HỌC ${namHocCauHinh} &nbsp;|&nbsp; ĐẶC BIỆT${pageLabel}</h2>
    <div style="font-size:10pt;margin-top:2px;">Ngày: <strong>${fmtDate(date)}</strong> &nbsp;|&nbsp; Lớp: <strong>${displayLopList}</strong> &nbsp;|&nbsp; Phòng ăn: <strong>${ma_phong}</strong></div>
  </td>
  <td class="hdr-dummy"></td>
</tr></table>
<div class="stat-box">Phòng ${ma_phong}: <strong>${roomTotal} HS</strong> &nbsp;|&nbsp; Có mặt: <strong style="color:#16a34a">${roomComat}</strong> &nbsp;|&nbsp; Vắng: <strong style="color:#dc2626">${roomVang}</strong> &nbsp;|&nbsp; Phép: <strong style="color:#d97706">${roomPhep}</strong></div>
<table class="dt"><thead>
  <tr>
    <th class="col-stt">STT</th>
    <th class="col-msbt" style="color:#c00;">Mã<br>số BT</th>
    <th style="width:35%;">HỌC SINH</th>
    <th class="col-gt">GT</th>
    <th class="col-lop">Lớp</th>
    <th class="col-phong">P.ĂN</th>
    <th class="col-dd">Đ.DANH</th>
    <th class="col-ghichu">Ghi chú</th>
  </tr>
</thead><tbody>${dataRows}</tbody></table>
<div style="margin-top: 10px; margin-bottom: 12px; font-size: 9.5pt; line-height: 1.45; text-align: left;">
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
    <div style="font-weight: bold; font-size: 10.5pt; text-transform: uppercase;">${siSpAn.chucVuKyUpper}</div>
    <div style="font-style: italic; font-size: 9pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 50px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 10.5pt;">${siSpAn.isNewPeriod ? siSpAn.nguoiKy : (nguoiPhuTrach || siSpAn.nguoiKy)}</div>
  </div>
</div>
</div>`;
            });
        }).join('');

        const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Bang_Diem_Danh_An_Trua_Ngay_Dac_Biet_${formatDateFileTag(date)}</title><style>${css}</style></head><body>
${htmlPages}
<script>window.onload=function(){setTimeout(window.print,400);}</script>
</body></html>`;

        const w = window.open('', '_blank');
        if (!w) { showAlert('Trình duyệt chặn popup! Vui lòng cho phép mở popup.', 'warning'); return; }
        w.document.write(html);
        w.document.close();
    };

    // ── Helper: tính tất cả các tuần có ngày làm việc trong tháng (5 tuần nếu cần) ───────
    const computeWeekMondayStrs = (month, year) => {
        let firstMon = new Date(year, month - 1, 1);
        const day = firstMon.getDay() || 7;
        firstMon.setDate(firstMon.getDate() - day + 1); // T2 đầu tiên trước/đúng ngày 1

        const lastDay = new Date(year, month, 0); // ngày cuối cùng của tháng
        const result = [];
        let cur = new Date(firstMon);
        while (cur <= lastDay) {
            result.push(cur.getFullYear() + '-' + p2(cur.getMonth() + 1) + '-' + p2(cur.getDate()));
            cur = new Date(cur);
            cur.setDate(cur.getDate() + 7);
        }
        return result;
    };

    // Label hiển thị cho mỗi tuần: "Tuần N: dd/MM – dd/MM"
    const weekLabelsForModal = useMemo(() => {
        return computeWeekMondayStrs(exportMonth, exportYear).map((monStr, i) => {
            const mon = new Date(monStr + 'T00:00:00');
            const fri = addDL(mon, 4);
            return `Tuần ${i + 1}: ${p2(mon.getDate())}/${p2(mon.getMonth() + 1)} – ${p2(fri.getDate())}/${p2(fri.getMonth() + 1)}`;
        });
    }, [exportMonth, exportYear]);

    // Reset tất cả tuần active khi tháng/năm thay đổi
    useEffect(() => {
        setExportWeeksActive(weekLabelsForModal.map((_, i) => i));
        setExportWeeksT6([]);
    }, [weekLabelsForModal]);

    // Auto-detect tháng + tuần hiện tại khi mở modal
    useEffect(() => {
        if (!showMonthExportModal) return;
        const d = new Date(date + 'T00:00:00');
        const m = d.getMonth() + 1;
        const y = d.getFullYear();
        setExportMonth(m);
        setExportYear(y);
        // Tính tuần chứa ngày hiện tại và chỉ active tuần đó (user có thể toggle thêm)
        const allMons = computeWeekMondayStrs(m, y);
        const dow = d.getDay() || 7;
        const mon = new Date(d); mon.setDate(d.getDate() - dow + 1);
        const monStr = mon.getFullYear() + '-' + p2(mon.getMonth() + 1) + '-' + p2(mon.getDate());
        const idx = allMons.indexOf(monStr);
        setExportWeeksActive(idx >= 0 ? [idx] : [0]);
        setExportWeeksT6([]);
        const targetMon = (idx >= 0 ? allMons[idx] : allMons[0]) || monStr;
        const roomsWithStudents = phongList
            .filter(p => getStudentsForRoom(p.ma_phong, targetMon).length > 0)
            .map(p => p.ma_phong);
        setExportRooms(roomsWithStudents.length > 0 ? roomsWithStudents : phongList.map(p => p.ma_phong));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showMonthExportModal, date, phongList]);

    // ── XUẤT EXCEL THEO THÁNG ──────────────────────────────────────────
    const exportMonthlyExcel = async () => {
        if (exportRooms.length === 0) return showAlert('Vui lòng chọn ít nhất 1 phòng để xuất Excel!', 'warning');
        if (exportWeeksActive.length === 0) return showAlert('Vui lòng chọn ít nhất 1 tuần để xuất!', 'warning');

        const allWeekMons = computeWeekMondayStrs(exportMonth, exportYear);
        const activeWeekIndices = allWeekMons.map((_, i) => i).filter(i => exportWeeksActive.includes(i));

        let allDays = [];
        activeWeekIndices.forEach(wIndex => {
            const inclT6 = exportWeeksT6.includes(wIndex);
            const wd = getWeekDays(allWeekMons[wIndex], inclT6);
            allDays = allDays.concat(wd);
        });

        const numDays = allDays.length;
        const NC = 6 + numDays + 4;
        const toISO = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
        const tuStr = toISO(allDays[0]);
        const denStr = toISO(allDays[allDays.length - 1]);

        // Fetch dữ liệu điểm danh thực tế (kiểm tra ràng buộc chốt điểm danh của tháng & các ngày liên quan)
        let ddMap = {};
        try {
            const rRes = await api.get(`/api/diemdanh/range/?tu=${tuStr}&den=${denStr}&loai=an&thang=${exportMonth}&nam=${exportYear}`);
            if (rRes.data?.ok) ddMap = rRes.data.map;
        } catch (err) {
            return showAlert(err.response?.data?.error || 'Chưa chốt điểm danh đầy đủ! Không thể xuất danh sách học sinh.', 'warning');
        }

        const getSym = (hsId, day) => {
            const val = ddMap[hsId]?.[toISO(day)]?.an;
            if (val === 0) return '✓';
            if (val === 1) return '✗';
            if (val === 2) return 'P';
            return '';
        };

        const startDateStr = `${p2(allDays[0].getDate())}/${allDays[0].getMonth() + 1}`;
        const endDateStr = `${p2(allDays[allDays.length - 1].getDate())}/${allDays[allDays.length - 1].getMonth() + 1}/${exportYear}`;
        const t6Dates = allDays.filter(d => d.getDay() === 5).map(d => `${d.getDate()}/${d.getMonth() + 1}`);
        const t6Str = t6Dates.length > 0 ? `có học bù ${t6Dates.length} ngày thứ 6 (${t6Dates.join(' và ')})` : 'không học bù thứ 6';

        const wb = XLSX.utils.book_new();

        exportRooms.forEach(ma_phong => {
            const roomStudents = getStudentsForRoom(ma_phong, tuStr);
            if (!roomStudents || roomStudents.length === 0) return;
            let aoa = [];
            let merges = [];

            const siExAn = resolveSchoolInfo(systemStatus, { nam: exportYear, thang: exportMonth });
            aoa.push([siExAn.isNewPeriod ? 'Trường THCS và THPT' : 'Phân hiệu THPT', '', 'ĐIỂM DANH ĂN TRƯA', ...Array(NC - 3).fill('')]);
            aoa.push(['Lê Thị Hồng Gấm', '', `NĂM HỌC ${namHocCauHinh}`, ...Array(NC - 3).fill('')]);

            const r2 = ['Thời gian bắt đầu ăn 11g00 đến 11g35', '', 'Thời gian nghỉ trưa: 11g45 13g00', '', `THÁNG ${exportMonth}/${exportYear} (${startDateStr} - ${endDateStr})`, '', '', t6Str, '', '', `${numDays} buổi ăn`, ...Array(NC - 11).fill('')];
            aoa.push(r2);

            aoa.push(['Lưu ý: HS di chuyển đến đúng vị trí/phòng ăn đã phân công; giữ gìn vệ sinh khu vực ăn và chấp hành điều động của thầy cô.', ...Array(NC - 1).fill('')]);
            aoa.push(Array(NC).fill(''));

            const h1 = ['STT', 'STT\nDS BT', 'HỌ VÀ TÊN', 'GT', 'LỚP', 'Phòng\nĂn'];
            const h2 = ['', '', '', '', '', ''];

            allDays.forEach(d => {
                h1.push(d.getDate() === allDays[0].getDate() ? `${d.getDate()}/${d.getMonth() + 1}` : `${d.getDate()}`);
                h2.push(d.getDay() === 0 ? 'CN' : (d.getDay() + 1).toString());
            });

            h1.push('TS\nBuổi ăn', 'SB\nVắng', 'Vắng\ncó P', 'Buổi ăn\nthực tế');
            h2.push('', '', '', '');

            aoa.push(h1);
            aoa.push(h2);

            merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }, { s: { r: 0, c: 2 }, e: { r: 0, c: 5 } });
            merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: 1 } }, { s: { r: 1, c: 2 }, e: { r: 1, c: 5 } });
            merges.push({ s: { r: 3, c: 0 }, e: { r: 3, c: NC - 1 } });
            for (let c = 0; c < 6; c++) merges.push({ s: { r: 5, c: c }, e: { r: 6, c: c } });
            for (let c = NC - 4; c < NC; c++) merges.push({ s: { r: 5, c: c }, e: { r: 6, c: c } });

            roomStudents.forEach((s, i) => {
                const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                const dayCells = allDays.map(d => getSym(s.id, d));
                const sbVang = dayCells.filter(v => v === '✗').length;
                const sbPhep = dayCells.filter(v => v === 'P').length;
                const thucTe = dayCells.filter(v => v === '✓').length;
                const hasAttendance = dayCells.some(v => v !== '');
                aoa.push([i + 1, i + 1, s.ho_ten, gt, s.lop, ma_phong, ...dayCells, numDays, sbVang || '', sbPhep || '', hasAttendance ? thucTe : '']);
            });

            const ws = XLSX.utils.aoa_to_sheet(aoa);

            const cols = [{ wch: 5 }, { wch: 5 }, { wch: 26 }, { wch: 5 }, { wch: 7 }, { wch: 7 }];
            for (let i = 0; i < numDays; i++) cols.push({ wch: 4 });
            cols.push({ wch: 6 }, { wch: 6 }, { wch: 8 }, { wch: 12 });
            ws['!cols'] = cols;
            ws['!merges'] = merges;

            XLSX.utils.book_append_sheet(wb, ws, `Phong_${ma_phong}`.substring(0, 31));
        });

        XLSX.writeFile(wb, `Bang_Diem_Danh_An_Trua_Thang_${p2(exportMonth)}-${exportYear}.xlsx`);
        setShowMonthExportModal(false);
    };

    // ── XUẤT PDF THEO THÁNG ──────────────────────────────────────────
    const exportMonthlyPDF = async () => {
        if (exportRooms.length === 0) return showAlert('Vui lòng chọn ít nhất 1 phòng để xuất PDF!', 'warning');

        if (exportWeeksActive.length === 0) return showAlert('Vui lòng chọn ít nhất 1 tuần để xuất!', 'warning');

        const allWeekMons = computeWeekMondayStrs(exportMonth, exportYear);
        const activeWeekIndices = allWeekMons.map((_, i) => i).filter(i => exportWeeksActive.includes(i));

        const weeksData = activeWeekIndices.map(wIndex => {
            const inclT6 = exportWeeksT6.includes(wIndex);
            const wd = getWeekDays(allWeekMons[wIndex], inclT6);
            const mon = wd[0];
            const fri = wd[wd.length - 1];
            const label = `Tuần ${wIndex + 1}: ${p2(mon.getDate())}/${p2(mon.getMonth() + 1)}–${p2(fri.getDate())}/${p2(fri.getMonth() + 1)}`;
            return { days: wd, label };
        });

        const totalDays = weeksData.reduce((s, w) => s + w.days.length, 0);
        const toISO = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
        const allDaysList = weeksData.flatMap(w => w.days);

        // Fetch dữ liệu điểm danh thực tế (kiểm tra ràng buộc chốt điểm danh của tháng & các ngày liên quan)
        let ddMap = {};
        try {
            const rRes = await api.get(`/api/diemdanh/range/?tu=${toISO(allDaysList[0])}&den=${toISO(allDaysList[allDaysList.length - 1])}&loai=an&thang=${exportMonth}&nam=${exportYear}`);
            if (rRes.data?.ok) ddMap = rRes.data.map;
        } catch (err) {
            return showAlert(err.response?.data?.error || 'Chưa chốt điểm danh đầy đủ! Không thể in/xuất danh sách học sinh.', 'warning');
        }

        const getSymHTML = (hsId, day) => {
            const val = ddMap[hsId]?.[toISO(day)]?.an;
            if (val === 0) return '<span class="mk-c">✓</span>';
            if (val === 1) return '<span class="mk-v">✗</span>';
            if (val === 2) return '<span class="mk-p">P</span>';
            return '';
        };
        const getSymVal = (hsId, day) => ddMap[hsId]?.[toISO(day)]?.an;

        const today = new Date();
        const todayStr = `TP Hồ Chí Minh, ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}`;
        const luuY = `Lưu ý: HS di chuyển đến đúng vị trí/phòng ăn đã phân công; giữ gìn vệ sinh khu vực ăn và chấp hành điều động của thầy cô.`;

        const weekTH1 = weeksData.map(w =>
            `<th colspan="${w.days.length}" style="white-space:nowrap;border-left:1.5px solid #333;">${w.label}</th>`
        ).join('');

        const weekTH2 = weeksData.map(w =>
            w.days.map((d, di) =>
                `<th class="col-day-an"${di === 0 ? ' style="border-left:1.5px solid #333;"' : ''}>${d.getDate()}/${p2(d.getMonth() + 1)}<br><small>${DOWS[d.getDay()]}</small></th>`
            ).join('')
        ).join('');

        const tuStr = allDaysList.length ? toISO(allDaysList[0]) : null;
        const htmlPages = exportRooms.flatMap(ma_phong => {
            const roomStudents = getStudentsForRoom(ma_phong, tuStr);
            if (!roomStudents || roomStudents.length === 0) return [];
            const phongInfo = phongList.find(p => p.ma_phong === ma_phong);
            const numTeachers = phongInfo?.sl_diem_danh || 1;
            const total10 = roomStudents.filter(s => s.lop?.startsWith('10')).length;
            const total11 = roomStudents.filter(s => s.lop?.startsWith('11')).length;
            const total12 = roomStudents.filter(s => s.lop?.startsWith('12')).length;

            const chunks = splitByTeachers(roomStudents, numTeachers, ma_phong);
            const totalPages = chunks.length;
            const offsets = [];
            let off = 0;
            chunks.forEach(chunk => {
                offsets.push(off);
                off += chunk.length;
            });

            return chunks.map((chunk, pageIdx) => {
                chunk = sortStudentsForRoom(chunk, ma_phong);
                const pageLabel = totalPages > 1 ? ` (Tờ ${pageIdx + 1}/${totalPages})` : '';
                const globalOffset = offsets[pageIdx];

                const dataRows = chunk.map((s, i) => {
                    const gt = s.gioi_tinh === 0 ? 'Nam' : 'Nữ';
                    const dayCells = weeksData.map((_w) =>
                        _w.days.map((d, di) =>
                            `<td class="col-day-an"${di === 0 ? ' style="border-left:1.5px solid #555;"' : ''}>${getSymHTML(s.id, d)}</td>`
                        ).join('')
                    ).join('');
                    const allVals = weeksData.flatMap(w => w.days.map(d => getSymVal(s.id, d)));
                    const sbVang = allVals.filter(v => v === 1).length;
                    const sbPhep = allVals.filter(v => v === 2).length;
                    const thucTe = allVals.filter(v => v === 0 || v === 1).length;
                    const hasAttendance = allVals.some(v => v !== undefined && v !== null);
                    return `<tr>
          <td class="col-stt-an">${globalOffset + i + 1}</td>
          <td class="col-msbt-an">${s.id}</td>
          <td class="col-ten-an">${s.ho_ten}</td>
          <td class="col-gt-an">${gt}</td>
          <td class="col-lop-an">${s.lop}</td>
          <td class="col-phong-an">${s.phong_an || ma_phong}</td>
          ${dayCells}
          <td class="col-sum-an">${totalDays}</td>
          <td class="col-sum-an">${sbVang || ''}</td>
          <td class="col-sum-an">${sbPhep || ''}</td>
          <td class="col-sum-an">${hasAttendance ? thucTe : ''}</td>
          <td class="col-ghichu-an"></td>
        </tr>`;
                }).join('');

                // Hàng Tổng cộng
                const totalDayCells = weeksData.map(w =>
                    w.days.map((d, di) => {
                        let vangDay = 0, phepDay = 0;
                        chunk.forEach(s => {
                            const val = getSymVal(s.id, d);
                            if (val === 1) vangDay++;
                            if (val === 2) phepDay++;
                        });
                        const parts = [];
                        if (vangDay > 0) parts.push(`<span class="mk-v">${vangDay}V</span>`);
                        if (phepDay > 0) parts.push(`<span class="mk-p">${phepDay}P</span>`);
                        return `<td class="col-day-an" style="font-size:7pt;${di === 0 ? 'border-left:1.5px solid #555;' : ''}">${parts.join('<br>') || ''}</td>`;
                    }).join('')
                ).join('');

                let sumVang = 0, sumPhep = 0, sumThucTe = 0;
                chunk.forEach(s => {
                    const allV = weeksData.flatMap(w => w.days.map(d => getSymVal(s.id, d)));
                    sumVang += allV.filter(v => v === 1).length;
                    sumPhep += allV.filter(v => v === 2).length;
                    sumThucTe += allV.filter(v => v === 0 || v === 1).length;
                });

                const totalRow = `<tr style="background:#f5f5f5; font-weight:bold;">
          <td colspan="6" style="text-align:center; font-weight:800; font-size:9pt;">TỔNG CỘNG (${chunk.length} HS)</td>
          ${totalDayCells}
          <td class="col-sum-an" style="font-weight:800;">${chunk.length * totalDays}</td>
          <td class="col-sum-an" style="font-weight:800; color:#dc2626;">${sumVang || ''}</td>
          <td class="col-sum-an" style="font-weight:800; color:#d97706;">${sumPhep || ''}</td>
          <td class="col-sum-an" style="font-weight:800;">${sumThucTe || ''}</td>
          <td class="col-ghichu-an"></td>
        </tr>`;

                const siPrAn = resolveSchoolInfo(systemStatus, { nam: exportYear, thang: exportMonth });
                return `<div class="room-block">
<table class="hdr-inner-an"><tr>
  <td class="hdr-school-an">${siPrAn.tenTruongHtml2Lines}</td>
  <td class="hdr-title-an">
    <h1>ĐIỂM DANH ĂN TRƯA</h1>
    <h2>NĂM HỌC ${namHocCauHinh}${pageLabel}</h2>
    <div class="nh-an">Thời gian: 11g00–11g45 &nbsp;|&nbsp; Tháng ${exportMonth}/${exportYear} &nbsp;|&nbsp; Phòng ăn: ${ma_phong}</div>
  </td>
  <td class="hdr-dummy-an"></td>
</tr></table>
<div class="ly-row-an-div">${luuY}</div>
<table class="dt-an">
  <thead>
    <tr>
      <th rowspan="2" class="col-stt-an">ST<br>T</th>
      <th rowspan="2" class="col-msbt-an" style="color:#c00;">Mã<br>số<br>BT</th>
      <th rowspan="2" class="col-ten-an">HỌC SINH</th>
      <th rowspan="2" class="col-gt-an">GT</th>
      <th rowspan="2" class="col-lop-an">LớP</th>
      <th rowspan="2" class="col-phong-an">P.<br>ĂN</th>
      ${weekTH1}
      <th rowspan="2" class="col-sum-an">TS<br>Buổi ăn</th>
      <th rowspan="2" class="col-sum-an">SB<br>Vắng ăn</th>
      <th rowspan="2" class="col-sum-an">SB Vắng<br>ăn có P</th>
      <th rowspan="2" class="col-sum-an">Buổi ăn<br>thực tế</th>
      <th rowspan="2" class="col-ghichu-an">Ghi<br>chú</th>
    </tr>
    <tr>${weekTH2}</tr>
  </thead>
  <tbody>${dataRows}${totalRow}</tbody>
</table>
<div style="margin-top: 10px; margin-bottom: 12px; font-size: 9.5pt; line-height: 1.45; text-align: left;">
  <div>* Danh sách có TC: <strong>${roomStudents.length} HS</strong>${totalPages > 1 ? ` &nbsp;|&nbsp; Tờ này: <strong>${chunk.length} HS</strong>` : ''}</div>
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
    <div style="font-weight: bold; font-size: 10.5pt; text-transform: uppercase;">${siPrAn.chucVuKyUpper}</div>
    <div style="font-style: italic; font-size: 9pt; margin-top: 2px;">(Ký và ghi rõ họ tên)</div>
    <div style="height: 50px;"></div>
    <div style="font-weight: bold; font-style: italic; font-size: 10.5pt;">${siPrAn.isNewPeriod ? siPrAn.nguoiKy : (nguoiPhuTrach || siPrAn.nguoiKy)}</div>
  </div>
</div>
</div>`;
            });
        });

        const css = `
* { margin:0; padding:0; box-sizing:border-box; }
body { font-family:'Times New Roman',Times,serif; font-size:10pt; color:#000; background:#fff; }
.mk-c { color:#16a34a; font-weight:bold; }
.mk-v { color:#dc2626; font-weight:bold; }
.mk-p { color:#d97706; font-weight:bold; }
.room-block { page-break-before: always; }
.room-block:first-of-type { page-break-before: auto; }
.ly-row-an-div { padding:2px 4px; font-size:9.5pt; line-height:1.2; margin-bottom:2px; }
.dt-an { width:100%; border-collapse:collapse; }
.hdr-inner-an { width:100%; border-collapse:collapse; margin-bottom:4px; }
.hdr-inner-an td { border:none; padding:2px 4px; vertical-align:middle; }
.hdr-school-an { width:22%; text-align:center; font-size:10pt; line-height:1.35; }
.hdr-title-an { text-align:center; }
.hdr-title-an h1 { font-size:15pt; font-weight:bold; text-transform:uppercase; margin:0; line-height:1.2; text-align:center; }
.hdr-title-an h2 { font-size:11pt; font-weight:bold; margin-top:2px; line-height:1.2; text-align:center; }
.hdr-title-an .nh-an { font-size:10pt; margin-top:3px; text-align:center; }
.hdr-dummy-an { width:22%; }
.dt-an th { border:0.8px solid #333; padding:2px 1px; text-align:center;
            background:#ececec; font-weight:bold; vertical-align:middle;
            font-size:8.5pt; line-height:1.1; color:#000; word-break:keep-all; }
.dt-an td { border:0.8px solid #555; padding:3px 1px; vertical-align:middle; color:#000; font-size:10pt; }
.col-stt-an    { width:4mm;  text-align:center; }
.col-msbt-an   { width:8mm;  text-align:center; font-weight:bold; }
.col-ten-an    { width:40mm; }
.col-gt-an     { width:7mm;  text-align:center; }
.col-lop-an    { width:10mm; text-align:center; }
.col-phong-an  { width:9mm;  text-align:center; }
.col-day-an    { width:6mm;  text-align:center; height:20px; white-space:nowrap; }
.col-sum-an    { width:13mm; text-align:center; font-weight:bold; background:#f0fff0; }
.col-ghichu-an { width:11mm; }
.ft-wrap-an { width:100%; margin-top:8px; font-size:8.5pt; display:flex; justify-content:space-between; page-break-inside:avoid; break-inside:avoid; }
.ft-left-an  { flex:1; }
.ft-right-an { flex:1; text-align:center; }
.sig-space-an { height:38px; }
.dt-an thead { display: table-row-group; }
@media print {
    body { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    * { color:#000 !important; }
    .dt-an th { background:#ececec !important; }
    .col-sum-an { background:#f0fff0 !important; }
    .dt-an thead { display: table-row-group !important; }
}`;

        const htmlPagesStr = Array.isArray(htmlPages) ? htmlPages.filter(Boolean).join('') : String(htmlPages || '');
        if (!htmlPagesStr || htmlPagesStr.trim() === '') {
            return showAlert('Không có học sinh nào trong các phòng đã chọn để in!', 'warning');
        }
        const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Bang_Diem_Danh_An_Trua_Thang_${p2(exportMonth)}-${exportYear}</title><style>${css}</style></head><body>
${htmlPagesStr}
<script>window.onload=function(){setTimeout(window.print,400);}</script>
</body></html>`;

        const w = window.open('', '_blank');
        if (!w) {
            showAlert('Trình duyệt chặn popup! Vui lòng cho phép mở popup (cửa sổ bật lên).', 'warning');
            return;
        }
        w.document.write(html);
        w.document.close();
        setShowMonthExportModal(false);
    };

    return (
        <div className="dd-page-container">
            <div className="page-header" style={{ marginBottom: 10 }}>
                <div className="page-header-left">
                    <div className="breadcrumb">
                        <Link to="/">Dashboard</Link>
                        <span className="breadcrumb-sep"><i className="fas fa-chevron-right"></i></span>
                        <span>Điểm danh ăn</span>
                    </div>
                    <h2><i className="fas fa-utensils" style={{ color: 'var(--primary)', marginRight: 8 }}></i>Điểm danh Ăn</h2>
                    {cauhinhNgay && (() => {
                        const lopArr = cauhinhNgay.lop_ap_dung;
                        const ptAn = cauhinhNgay.phong_tam_an;
                        const hasInfo = (lopArr && lopArr.length > 0) || ptAn;
                        return hasInfo ? (
                            <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                                {lopArr && lopArr.length > 0 && (
                                    <div style={{
                                        display: 'inline-flex', alignItems: 'flex-start', gap: 6,
                                        background: '#f3f0ff', border: '1.5px solid #a29bfe', borderRadius: 8,
                                        padding: '5px 12px', fontSize: '0.82rem', color: '#5b21b6', fontWeight: 600,
                                        maxWidth: '100%', flexWrap: 'wrap'
                                    }}>
                                        <i className="fas fa-filter" style={{ marginTop: 2, color: 'var(--primary)' }}></i>
                                        <span>
                                            <span style={{ opacity: 0.75, fontWeight: 500 }}>Ngày đặc biệt – chỉ </span>
                                            <strong>{lopArr.length} lớp</strong>
                                            <span style={{ marginLeft: 6, fontWeight: 400, fontSize: '0.78rem', color: '#7c3aed' }}>
                                                ({formatLopList(lopArr)})
                                            </span>
                                        </span>
                                    </div>
                                )}
                                {ptAn && (
                                    <div style={{
                                        display: 'inline-flex', alignItems: 'center', gap: 6,
                                        background: '#e0f2fe', border: '1.5px solid #7dd3fc', borderRadius: 8,
                                        padding: '5px 12px', fontSize: '0.82rem', color: '#0369a1', fontWeight: 600
                                    }}>
                                        <i className="fas fa-compress-arrows-alt"></i>
                                        Gộp phòng ăn: <strong>{ptAn}</strong>
                                    </div>
                                )}
                            </div>
                        ) : null;
                    })()}
                </div>

                {!isGiaoVien && (
                    <div className="page-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {!isAllowedTime() && (
                            <span style={{ fontSize: '0.78rem', color: '#b45309', background: '#fef3c7', border: '1px solid #fde68a', padding: '5px 8px', borderRadius: 8, display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 500, whiteSpace: 'nowrap' }}>
                                <i className="fas fa-clock" style={{ color: '#d97706' }}></i> Khung giờ: <strong>11h00 – 14h00</strong>
                            </span>
                        )}
                        {isAdmin && (
                            <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => setShowBaoPhepModal(true)}
                                style={{
                                    color: '#d97706', borderColor: '#fde68a', background: '#fffbeb',
                                    fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5,
                                    whiteSpace: 'nowrap', padding: '6px 14px', borderRadius: 8
                                }}
                            >
                                <i className="fas fa-calendar-check" style={{ color: '#f59e0b' }}></i> Báo phép
                            </button>
                        )}
                        <div className="dd-export-btn-group">
                            <button className="btn btn-outline btn-sm" onClick={() => setShowActions(!showActions)} style={{ whiteSpace: 'nowrap', padding: '6px 14px', borderRadius: 8 }}>
                                <i className="fas fa-print"></i> In / Xuất dữ liệu <i className="fas fa-caret-down" style={{ marginLeft: 4 }}></i>
                            </button>
                            <div className={`dd-export-menu ${showActions ? 'open' : ''}`} style={{ minWidth: 200, right: 0, left: 'auto' }}>
                                <button className="dd-export-item" onClick={() => { exportOneDayPDF(); setShowActions(false); }}>
                                    <i className="fas fa-file-invoice" style={{ color: '#0ea5e9', width: 20, textAlign: 'center' }}></i> {cauhinhNgay ? 'In ngày đặc biệt' : 'In danh sách ngày (PDF)'}
                                </button>
                                <button className="dd-export-item" onClick={() => { setShowMonthExportModal(true); setShowActions(false); }}>
                                    <i className="fas fa-file-pdf" style={{ color: '#e53e3e', width: 20, textAlign: 'center' }}></i> Xuất DS (Tháng)
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            <div className="dd-layout">
                <aside className="dd-room-panel">
                    <div className="dd-room-panel-header"><i className="fas fa-utensils"></i> Phòng ăn</div>
                    <div className="dd-date-picker">
                        <label><i className="fas fa-calendar-day" style={{ color: 'var(--primary)', marginRight: 4 }}></i> Chọn ngày điểm danh</label>
                        <div className="dd-date-input-wrapper" title="Bấm để chọn ngày trên lịch" onClick={(e) => { const inp = e.currentTarget.querySelector('input[type="date"]'); if (inp && typeof inp.showPicker === 'function') { try { inp.showPicker(); } catch { /* unsupported */ } } }}>
                            <span className="dd-date-display">{fmtDate(date)}</span>
                            <i className="far fa-calendar-alt dd-date-icon"></i>
                            <input
                                type="date"
                                value={date}
                                max={todayVN()}
                                onChange={e => handleDateChange(e.target.value)}
                                className="dd-date-native-input"
                            />
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8 }}>
                            <button
                                type="button"
                                style={{
                                    flex: '0 0 32px', height: 28, borderRadius: 6,
                                    border: '1px solid #cbd5e1', background: '#fff',
                                    color: '#475569', cursor: 'pointer', display: 'flex',
                                    alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem'
                                }}
                                title="Ngày trước"
                                onClick={() => handleDateChange(shiftDate(date, -1))}
                            >
                                <i className="fas fa-chevron-left"></i>
                            </button>
                            <button
                                type="button"
                                style={{
                                    flex: 1, height: 28, borderRadius: 6,
                                    border: '1px solid #cbd5e1', background: '#fff',
                                    color: '#009CFF', cursor: 'pointer', fontSize: '0.78rem',
                                    fontWeight: 700
                                }}
                                onClick={() => handleDateChange(todayVN())}
                            >
                                Hôm nay
                            </button>
                            <button
                                type="button"
                                style={{
                                    flex: '0 0 32px', height: 28, borderRadius: 6,
                                    border: '1px solid #cbd5e1', background: '#fff',
                                    color: date >= todayVN() ? '#cbd5e1' : '#475569',
                                    cursor: date >= todayVN() ? 'not-allowed' : 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem',
                                    opacity: date >= todayVN() ? 0.35 : 1
                                }}
                                title={date >= todayVN() ? 'Không thể thao tác với ngày chưa đến' : 'Ngày sau'}
                                disabled={date >= todayVN()}
                                onClick={() => handleDateChange(shiftDate(date, 1))}
                            >
                                <i className="fas fa-chevron-right"></i>
                            </button>
                        </div>
                    </div>
                    {hasSchedule && (
                        <>
                            {!isGiamSatOnly && (
                                <div className="dd-room-stats">
                                    <span>Đã điểm: <span className="marked">{roomStats.markedCount}</span></span>
                                    <span>Chưa điểm: <span className="unmarked">{roomStats.unmarkedCount}</span></span>
                                </div>
                            )}
                            <ul className="dd-room-list">
                                {/* Mục Tất cả phòng phụ trách chỉ hiển thị cho Giáo viên khi được phân công từ 2 phòng trở lên */}
                                {isGiaoVien && !isGiamSatOnly && myDutyRooms && myDutyRooms.length >= 2 && (
                                    <li
                                        className={`dd-group-room-card ${isGopMode ? 'active' : ''}`}
                                        onClick={handleSelectGop}
                                        title={`Điểm danh gộp tất cả ${myDutyRooms.length} phòng: ${myDutyRooms.join(', ')}`}
                                    >
                                        <div className="dd-group-header-left">
                                            <div className="dd-group-icon">
                                                <i className="fas fa-layer-group"></i>
                                            </div>
                                            <div className="dd-group-title">TẤT CẢ PHÒNG TRỰC</div>
                                        </div>
                                        <div className="dd-group-sub">
                                            <span className="dd-group-sub-text">Gộp: {myDutyRooms.join(', ')}</span>
                                            <span className="dd-group-badge">{allAssignedStudents.length} HS</span>
                                        </div>
                                    </li>
                                )}

                                {visiblePhongList.map(p => {
                                    const count = getStudentsForRoom(p.ma_phong).length;
                                    const pStatus = phongStatuses.find(ps => ps.ma_phong_id === p.ma_phong);
                                    const isPartialChot = Boolean(pStatus?.is_partial_chot);
                                    const isChot = pStatus?.trang_thai_chot === 'da_chot' || Boolean(pStatus?.da_diem_danh);
                                    const isAutoChot = Boolean(
                                        !isPartialChot &&
                                        isChot &&
                                        !pStatus?.is_gv_chot &&
                                        (
                                            pStatus?.is_auto_chot === true ||
                                            pStatus?.ma_gv_chot_id == null ||
                                            pStatus?.ten_nguoi_chot === 'Hệ thống' ||
                                            (!pStatus?.ten_nguoi_chot && pStatus?.ghi_chu_chot?.toLowerCase().includes('hệ thống'))
                                        )
                                    );
                                    const isGvChot = Boolean(!isPartialChot && isChot && !isAutoChot);
                                    return (
                                        <li
                                            key={p.ma_phong}
                                            className={`dd-room-item${cauhinhNgay ? ' is-special' : ''}${(!isGopMode && selectedPhong?.ma_phong === p.ma_phong) ? ' active' : ''}`}
                                            onClick={() => handleSelectRoom(p)}
                                        >
                                            <div
                                                className={`dd-room-status-icon ${isGiamSatOnly ? 'marked' : isGvChot ? 'marked' : isPartialChot ? 'partial-chot' : isAutoChot ? 'auto-chot' : 'unmarked'}`}
                                                title={isGiamSatOnly
                                                    ? 'Phòng phân công Hỗ trợ / Giám sát'
                                                    : isGvChot
                                                        ? `Đã chốt đủ bởi GV${pStatus?.ten_nguoi_chot ? `: ${pStatus.ten_nguoi_chot}` : ''}`
                                                        : isPartialChot
                                                            ? `Đã chốt ${pStatus?.sanh_chot_count || 1}/${pStatus?.sanh_total_sub || 3} danh sách (${pStatus?.ten_nguoi_chot || 'GV'}) — Còn thiếu ${(pStatus?.sanh_total_sub || 3) - (pStatus?.sanh_chot_count || 1)} người chưa chốt`
                                                            : isAutoChot
                                                                ? 'Hệ thống tự động chốt (Chưa ai chốt)'
                                                                : 'Chưa điểm danh / Chưa chốt'}
                                            >
                                                <i className={isGiamSatOnly ? 'fas fa-eye' : isGvChot ? 'fas fa-check' : 'fas fa-exclamation'}></i>
                                            </div>
                                            <div className="dd-room-item-name">
                                                <i className="fas fa-door-open"></i>
                                                {p.ma_phong}
                                                {phongTamAn && p.ma_phong === phongTamAn && (
                                                    <span style={{ marginLeft: 4, fontSize: '0.65rem', background: '#0ea5e9', color: '#fff', borderRadius: 3, padding: '1px 4px', fontWeight: 700 }}>TẠM</span>
                                                )}
                                            </div>
                                            <span className="dd-room-count">{isGiamSatOnly ? 'Hỗ trợ' : `${count} HS`}</span>
                                        </li>
                                    );
                                })}
                                {visiblePhongList.length === 0 && (
                                    <li style={{ padding: 14, color: '#94a3b8', textAlign: 'center', fontSize: '0.85rem' }}>
                                        {isGiaoVien ? (assignedRoomCodes === null ? 'Đang nạp phân công...' : 'Không có phòng trực ca này') : 'Không có phòng'}
                                    </li>
                                )}
                            </ul>
                        </>
                    )}
                </aside>

                <div className="dd-main-panel">
                    {hasSchedule === null ? (
                        <div style={{ textAlign: 'center', padding: '100px 20px', background: '#fff', borderRadius: 8, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                            <i className="fas fa-circle-notch fa-spin" style={{ fontSize: '2.5rem', color: '#009CFF', marginBottom: 16 }}></i>
                            <p style={{ color: '#64748b' }}>Đang kiểm tra lịch bán trú...</p>
                        </div>
                    ) : !hasSchedule ? (
                        <div style={{ textAlign: 'center', padding: '80px 20px', background: '#fff', borderRadius: 8, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                            <div style={{ fontSize: '4rem', color: '#cbd5e1', marginBottom: 16 }}><i className="fas fa-calendar-times"></i></div>
                            <h3 style={{ color: '#475569', fontSize: '1.4rem', marginBottom: 8 }}>Không có lịch bán trú</h3>
                            <p style={{ color: '#64748b', fontSize: '1rem', maxWidth: 460 }}>Ngày <b>{fmtDate(date)}</b> không có phân công trực, học sinh nghỉ bán trú.</p>
                        </div>
                    ) : (isGiaoVien && assignedRoomCodes !== null && assignedRoomCodes.length === 0) ? (
                        <div style={{ textAlign: 'center', padding: '80px 20px', background: '#fff', borderRadius: 12, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                            <div style={{ fontSize: '3.5rem', color: '#f59e0b', marginBottom: 16 }}>
                                <i className="fas fa-utensils"></i>
                            </div>
                            <h3 style={{ color: '#1e293b', fontSize: '1.3rem', marginBottom: 8, fontWeight: 700 }}>
                                Không có phân công trực Ca Ăn hôm nay
                            </h3>
                            <p style={{ color: '#64748b', fontSize: '0.95rem', maxWidth: 480, lineHeight: 1.6, marginBottom: 24 }}>
                                {user?.fullname || 'Bạn'} không có lịch phân công trực điểm danh phòng ăn trong ngày <b>{fmtDate(date)}</b>.
                            </p>
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => navigate(`/diemdanh-ngu?ngay=${date}`)}
                                style={{ fontWeight: 600, padding: '10px 22px', display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 8 }}
                            >
                                <i className="fas fa-bed"></i> Kiểm tra / Đến điểm danh Ca Ngủ
                                <i className="fas fa-arrow-right"></i>
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className="dd-main-header">
                                <div className="dd-main-header-info">
                                    <div className="dd-main-header-title-row">
                                        <h3>
                                            {isGiamSatOnly ? (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                                    <i className="fas fa-eye" style={{ color: '#8b5cf6' }}></i>
                                                    Hỗ trợ / Giám sát Ca Ăn ({myDutyRooms.join(' • ') || selectedPhong?.ma_phong || ''})
                                                </span>
                                            ) : isGopMode ? (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                                    <i className="fas fa-layer-group" style={{ color: '#0284c7' }}></i>
                                                    Điểm danh gộp ({myDutyRooms.join(' • ')})
                                                </span>
                                            ) : selectedPhong ? (
                                                `Phòng ${selectedPhong.ma_phong}`
                                            ) : 'Chọn phòng để xem'}
                                        </h3>
                                        {/* Nếu là chế độ gộp, hiện huy hiệu tổng kết chốt */}
                                        {!isGiamSatOnly && isGopMode && (() => {
                                            const totalR = myDutyRooms.length;
                                            const chotR = multiRoomSummary.filter(r => r.isChot).length;
                                            const allChot = chotR === totalR && totalR > 0;
                                            return (
                                                <span className={`dd-chot-header-badge ${allChot ? 'success' : chotR > 0 ? 'warning' : 'neutral'}`} style={{ marginLeft: 8 }}>
                                                    <i className={`fas ${allChot ? 'fa-check-circle' : 'fa-info-circle'}`}></i>
                                                    {allChot ? 'ĐÃ CHỐT TẤT CẢ PHÒNG' : chotR > 0 ? `ĐÃ CHỐT ${chotR}/${totalR} PHÒNG` : 'CHƯA CHỐT'}
                                                </span>
                                            );
                                        })()}
                                        {!isGiamSatOnly && !isGopMode && selectedPhong && (isDaChot || currentPhongStatus?.is_partial_chot) && (() => {
                                            const timeStr = currentPhongStatus?.thoi_gian
                                                ? new Date(currentPhongStatus.thoi_gian).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
                                                : '';
                                            const isPartial = Boolean(currentPhongStatus?.is_partial_chot);
                                            const isAuto = Boolean(
                                                !isPartial &&
                                                !currentPhongStatus?.is_gv_chot &&
                                                (
                                                    currentPhongStatus?.is_auto_chot === true ||
                                                    (currentPhongStatus?.ma_gv_chot_id == null && currentPhongStatus?.ten_nguoi_chot === 'Hệ thống') ||
                                                    currentPhongStatus?.ten_nguoi_chot === 'Hệ thống' ||
                                                    (!currentPhongStatus?.ten_nguoi_chot && currentPhongStatus?.ghi_chu_chot?.toLowerCase().includes('hệ thống'))
                                                )
                                            );
                                            const rawNguoiChot = currentPhongStatus?.ten_nguoi_chot
                                                || currentPhongStatus?.nguoi_chot?.fullname
                                                || currentPhongStatus?.nguoi_chot?.username
                                                || '';
                                            const nguoiChotName = isAuto ? '' : (rawNguoiChot === 'Hệ thống' ? '' : rawNguoiChot);
                                            const userRole = currentPhongStatus?.nguoi_chot?.role;
                                            const roleText = userRole === 'giao_vien' ? 'GV' : (userRole === 'admin' ? 'Admin' : (userRole === 'hoc_vu' ? 'Học vụ' : ''));
                                            const username = currentPhongStatus?.nguoi_chot?.username || '';
                                            const subChotCount = currentPhongStatus?.sanh_chot_count || 1;
                                            const subTotal = currentPhongStatus?.sanh_total_sub || 3;
                                            const tooltipText = isPartial
                                                ? `Mới chốt ${subChotCount}/${subTotal} danh sách${timeStr ? ` lúc ${timeStr}` : ''} bởi ${nguoiChotName} (Còn thiếu ${subTotal - subChotCount} người chưa chốt)`
                                                : isAuto
                                                    ? `Hệ thống tự động chốt sổ (chưa ai chốt)${timeStr ? ` lúc ${timeStr}` : ''}`
                                                    : `Đã chốt${timeStr ? ` lúc ${timeStr}` : ''}${nguoiChotName ? ` bởi ${roleText ? `${roleText} ` : ''}${nguoiChotName}${username ? ` (tài khoản: ${username})` : ''}` : ''}`;

                                            return (
                                                <span
                                                    className={`dd-chot-header-badge ${isPartial ? 'warning' : isAuto ? 'danger auto-chot' : 'success'}`}
                                                    title={tooltipText}
                                                >
                                                    <i className={isPartial ? "fas fa-exclamation-circle" : isAuto ? "fas fa-exclamation-circle" : "fas fa-check-circle"}></i>
                                                    {isPartial
                                                        ? `ĐÃ CHỐT (${subChotCount}/${subTotal})${timeStr ? ` (${timeStr})` : ''}${nguoiChotName ? ` • ${nguoiChotName}` : ''}`
                                                        : `${isAuto ? 'HỆ THỐNG TỰ CHỐT' : 'ĐÃ CHỐT'} ${timeStr ? `(${timeStr})` : ''} ${nguoiChotName ? `• ${nguoiChotName}` : ''}`}
                                                </span>
                                            );
                                        })()}
                                    </div>
                                    <p>
                                        {isGiamSatOnly
                                            ? `Ngày: ${fmtDate(date)} — Nhiệm vụ: Hỗ trợ / Giám sát phòng ăn (${myDutyRooms.join(', ')})`
                                            : isGopMode 
                                                ? `Chế độ gộp ${myDutyRooms.length} phòng — Ngày: ${fmtDate(date)} — Tổng cộng: ${students.length} học sinh` 
                                                : selectedPhong 
                                                    ? `Ngày: ${fmtDate(date)} — ${students.length} học sinh${selectedPhong.ds_classes ? ` (Các lớp: ${selectedPhong.ds_classes})` : ''}` 
                                                    : 'Nhấn vào phòng bên trái để bắt đầu điểm danh'}
                                    </p>
                                </div>
                                {!isGiaoVien && (selectedPhong || isGopMode) && (
                                    <div className="dd-search-box">
                                        <i className="fas fa-search dd-search-icon"></i>
                                        <input
                                            type="text"
                                            placeholder="Tìm tên hoặc mã HS (VD: 1, 10, 180)..."
                                            value={searchTerm}
                                            onChange={e => setSearchTerm(e.target.value)}
                                            onKeyDown={handleSearchKeyDown}
                                            title="Nhập số cuối (1, 2, 10, 180...) hoặc tên học sinh. Nhấn Enter để đánh dấu Có mặt ngay lập tức."
                                        />
                                        {searchTerm && (
                                            <button
                                                type="button"
                                                className="dd-search-clear-btn"
                                                onClick={() => setSearchTerm('')}
                                                title="Xóa tìm kiếm"
                                            >
                                                <i className="fas fa-times"></i>
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* ── THANH CHỌN DANH SÁCH SANH_1 / SANH_2 / SANH_3 DÀNH CHO GIÁO VIÊN TRỰC SẢNH ── */}
                            {isGiaoVien && !isGiamSatOnly && !isGopMode && (selectedPhong?.base_phong === 'SANH' || String(selectedPhong?.ma_phong || '').startsWith('SANH_')) && (
                                <div className="dd-subroom-filter-bar" style={{ background: '#f0f9ff', borderColor: '#bae6fd', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <span className="filter-label" style={{ color: '#0369a1', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                        <i className="fas fa-list-ol" style={{ color: '#0284c7' }}></i> Chọn DS Sảnh:
                                    </span>
                                    {HTA_DS_CONFIG.map(cfg => {
                                        const subCode = `SANH_${cfg.ds}`;
                                        const count = getStudentsForRoom(subCode).length;
                                        const pStat = phongStatuses.find(ps => ps.ma_phong_id === subCode);
                                        const isRoomChot = pStat?.trang_thai_chot === 'da_chot' || Boolean(pStat?.da_diem_danh);
                                        const isRoomAutoChot = Boolean(
                                            isRoomChot &&
                                            !pStat?.is_gv_chot &&
                                            (
                                                pStat?.is_auto_chot === true ||
                                                pStat?.ma_gv_chot_id == null ||
                                                pStat?.ten_nguoi_chot === 'Hệ thống' ||
                                                (!pStat?.ten_nguoi_chot && pStat?.ghi_chu_chot?.toLowerCase().includes('hệ thống'))
                                            )
                                        );
                                        const isRoomGvChot = Boolean(isRoomChot && !isRoomAutoChot);
                                        const isActive = selectedPhong?.ma_phong === subCode;
                                        return (
                                            <button
                                                key={subCode}
                                                type="button"
                                                className={`subroom-chip ${isActive ? 'active' : ''}`}
                                                style={{ whiteSpace: 'nowrap', padding: '4px 12px', fontSize: '0.82rem' }}
                                                onClick={() => {
                                                    const matched = visiblePhongList.find(p => p.ma_phong === subCode) || {
                                                        ma_phong: subCode,
                                                        base_phong: 'SANH',
                                                        ds_group: cfg.ds,
                                                        ds_classes: cfg.classes.join(', ')
                                                    };
                                                    handleSelectRoom(matched);
                                                }}
                                                title={`Danh sách ${cfg.ds} (${count} HS): Các lớp ${cfg.classes.join(', ')}`}
                                            >
                                                <strong>{subCode}</strong>
                                                <span style={{ fontSize: '0.78rem', opacity: 0.9, marginLeft: 4 }}>({count} HS)</span>
                                                {isRoomGvChot && <i className="fas fa-check-circle" style={{ marginLeft: 5, color: isActive ? '#fff' : '#16a34a' }} title={`Đã chốt${pStat?.ten_nguoi_chot ? ` bởi ${pStat.ten_nguoi_chot}` : ''}`}></i>}
                                                {isRoomAutoChot && <i className="fas fa-exclamation-circle" style={{ marginLeft: 5, color: isActive ? '#fde047' : '#ef4444' }} title="Hệ thống tự động chốt (GV chưa chốt)"></i>}
                                            </button>
                                        );
                                    })}
                                    {selectedPhong && (
                                        <div style={{
                                            marginLeft: 'auto',
                                            fontSize: '0.78rem',
                                            color: '#0369a1',
                                            background: '#e0f2fe',
                                            border: '1px solid #bae6fd',
                                            padding: '3px 10px',
                                            borderRadius: 6,
                                            fontWeight: 600,
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 6,
                                            whiteSpace: 'nowrap'
                                        }}>
                                            <i className="fas fa-users" style={{ color: '#0284c7' }}></i>
                                            <span>Lớp: <b>{selectedPhong.ds_classes || HTA_DS_CONFIG.find(c => `SANH_${c.ds}` === selectedPhong.ma_phong)?.classes.join(', ')}</b></span>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* ── BỘ LỌC NHANH THEO PHÒNG TRONG CHẾ ĐỘ GỘP ── */}
                            {!isGiamSatOnly && isGopMode && myDutyRooms.length > 1 && (
                                <div className="dd-subroom-filter-bar">
                                    <span className="filter-label"><i className="fas fa-filter" style={{ color: '#0284c7' }}></i> Lọc phòng:</span>
                                    <button
                                        type="button"
                                        className={`subroom-chip ${filterSubPhong === 'ALL' ? 'active' : ''}`}
                                        onClick={() => {
                                            setFilterSubPhong('ALL');
                                            setSelectedPhong(null);
                                        }}
                                    >
                                        Tất cả ({allAssignedStudents.length})
                                    </button>
                                    {myDutyRooms.map(code => {
                                        const count = allAssignedStudents.filter(s => (s.phong_hien_thi || s.phong_an) === code).length;
                                        const pStat = phongStatuses.find(ps => ps.ma_phong_id === code);
                                        const isRoomChot = pStat?.trang_thai_chot === 'da_chot' || Boolean(pStat?.da_diem_danh);
                                        const isRoomAutoChot = Boolean(
                                            isRoomChot &&
                                            !pStat?.is_gv_chot &&
                                            (
                                                pStat?.is_auto_chot === true ||
                                                pStat?.ma_gv_chot_id == null ||
                                                pStat?.ten_nguoi_chot === 'Hệ thống' ||
                                                (!pStat?.ten_nguoi_chot && pStat?.ghi_chu_chot?.toLowerCase().includes('hệ thống'))
                                            )
                                        );
                                        const isRoomGvChot = Boolean(isRoomChot && !isRoomAutoChot);
                                        return (
                                            <button
                                                key={code}
                                                type="button"
                                                className={`subroom-chip ${filterSubPhong === code ? 'active' : ''}`}
                                                onClick={() => {
                                                    setFilterSubPhong(code);
                                                    const matched = visiblePhongList.find(p => p.ma_phong === code) || { ma_phong: code };
                                                    setSelectedPhong(matched);
                                                }}
                                            >
                                                Phòng {code} ({count})
                                                {isRoomGvChot && <i className="fas fa-check-circle" style={{ marginLeft: 4, color: '#16a34a' }} title="GV đã chốt"></i>}
                                                {isRoomAutoChot && <i className="fas fa-exclamation-circle" style={{ marginLeft: 4, color: '#ef4444' }} title="Hệ thống tự động chốt (GV chưa chốt)"></i>}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            {/* ── THÔNG BÁO CA TRỰC & BẢO TOÀN DỮ LIỆU DÀNH CHO GIÁO VIÊN ── */}
                            {(selectedPhong || isGopMode) && isGiaoVien && !isGiamSatOnly && (
                                <>
                                    {!hasTeacherDuty ? (
                                        <div className="dd-shift-notice-banner pending">
                                            <i className="fas fa-calendar-times"></i>
                                            <div>
                                                <strong>Chế độ chỉ xem:</strong> Thầy/Cô không có lịch phân công trực {!isGopMode && selectedPhong ? `phòng ${selectedPhong.ma_phong}` : ''} trong ngày <b>{fmtDate(date)}</b>.
                                            </div>
                                        </div>
                                    ) : !isDateToday ? (
                                        <div className="dd-shift-notice-banner danger">
                                            <i className="fas fa-lock"></i>
                                            <div>
                                                <strong>Khóa điểm danh ca trực {fmtDate(date)}:</strong> Theo quy định, hệ thống chỉ mở vào đúng khung giờ ăn từ <b>{shiftTiming.startLabel} đến {shiftTiming.endLabel}</b> ngày <b>{fmtDate(date)}</b>.
                                            </div>
                                        </div>
                                    ) : shiftTiming.state === 'sap_den' ? (
                                        <div className="dd-shift-notice-banner pending">
                                            <i className="fas fa-hourglass-half"></i>
                                            <div>
                                                <strong>Chưa đến giờ điểm danh ca ăn ({shiftTiming.startLabel} – {shiftTiming.endLabel}):</strong> Hệ thống mở quét QR lúc {shiftTiming.startLabel}. Hiện tại: <b><LiveClock /></b>.
                                            </div>
                                        </div>
                                    ) : (shiftTiming.state === 'da_qua_gio' && !isAdmin) ? (
                                        <div className="dd-shift-notice-banner danger">
                                            <i className="fas fa-lock"></i>
                                            <div>
                                                <strong>Đã hết khung giờ điểm danh ca ăn ({shiftTiming.startLabel} – {shiftTiming.endLabel}):</strong> Hệ thống đã tự động khóa chỉnh sửa đối với giáo viên trực.
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="dd-shift-banner active">
                                            <div>
                                                <div className="dd-shift-banner-title">
                                                    <span>🟢 CA TRỰC ĂN ĐANG DIỄN RA ({shiftTiming.startLabel} – {shiftTiming.endLabel})</span>
                                                </div>
                                                <div className="dd-shift-banner-time">
                                                    <span>Đồng hồ: <strong><LiveClock /></strong> • Còn lại: <strong>{shiftTiming.remainingMins} phút</strong></span>
                                                </div>
                                            </div>

                                            <div className="dd-persistence-indicator" title={`Dữ liệu được lưu an toàn trên điện thoại và máy chủ${lastSyncedTime ? ` (Đồng bộ lúc ${lastSyncedTime.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })})` : ''}`}>
                                                <i className="fas fa-shield-alt" style={{ color: '#16a34a' }}></i>
                                                <span>Đã bảo toàn dữ liệu {lastLocalSaveTime ? `(Lưu lúc ${lastLocalSaveTime.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })})` : ''}</span>
                                            </div>
                                        </div>
                                    )}

                                    {draftRestoredMsg && (
                                        <div style={{ background: '#eff6ff', border: '1.5px solid #60a5fa', color: '#1d4ed8', padding: '10px 16px', borderRadius: 10, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600 }}>
                                            <i className="fas fa-history" style={{ fontSize: '1.2rem' }}></i>
                                            <span>{draftRestoredMsg}</span>
                                        </div>
                                    )}
                                </>
                            )}

                            {/* ── NÚT QUÉT QR & THAO TÁC DÀNH CHO GIÁO VIÊN ── */}
                            {/* Chỉ hiển thị khi có phòng chọn/gộp, là GV VÀ CÓ LỊCH TRỰC (nếu không có lịch trực thì ẩn hoàn toàn) */}
                            {(selectedPhong || isGopMode) && isGiaoVien && hasTeacherDuty && (
                                <div className="dd-teacher-actions-bar">
                                    {!isGiamSatOnly && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                                            <button
                                                type="button"
                                                className="dd-qr-scan-btn"
                                                onClick={() => setShowQRModal(true)}
                                                disabled={!canTeacherOperate}
                                                style={{
                                                    background: !canTeacherOperate ? '#94a3b8' : 'linear-gradient(135deg, #0284c7, #0ea5e9)',
                                                    color: '#fff',
                                                    fontWeight: 700,
                                                    borderRadius: 8,
                                                    padding: '6px 14px',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: 6,
                                                    border: 'none',
                                                    cursor: !canTeacherOperate ? 'not-allowed' : 'pointer',
                                                    boxShadow: !canTeacherOperate ? 'none' : '0 2px 8px rgba(2,132,199,0.3)',
                                                    opacity: !canTeacherOperate ? 0.6 : 1,
                                                    height: 34
                                                }}
                                                title={!canTeacherOperate ? 'Chế độ chỉ đọc' : 'Mở máy quét mã QR học sinh'}
                                            >
                                                <i className="fas fa-qrcode"></i>
                                                <span>{isGopMode ? 'Quét QR gộp' : isDaChot ? 'Quét bổ sung HS' : 'Quét mã QR'}</span>
                                            </button>
                                        </div>
                                    )}

                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto', flexShrink: 0, flexWrap: 'nowrap' }}>
                                        {!isGiamSatOnly && (
                                            <>
                                                <button
                                                    type="button"
                                                    className="btn btn-outline"
                                                    style={{
                                                        fontWeight: 600,
                                                        padding: '5px 10px',
                                                        borderRadius: 8,
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: 5,
                                                        borderColor: '#60a5fa',
                                                        color: '#1d4ed8',
                                                        background: '#eff6ff',
                                                        cursor: (!canTeacherOperate || saving) ? 'not-allowed' : 'pointer',
                                                        opacity: (!canTeacherOperate && !saving) ? 0.6 : 1,
                                                        height: 32,
                                                        fontSize: '0.82rem',
                                                        whiteSpace: 'nowrap'
                                                    }}
                                                    onClick={handleSave}
                                                    disabled={saving || !canTeacherOperate}
                                                    title={!canTeacherOperate ? 'Chế độ chỉ đọc' : (activeSingleRoom ? `Lưu tạm điểm danh phòng ${activeSingleRoom} (chỉ lưu HS đã tích, chưa chọn để trống)` : `Lưu tạm cả ${myDutyRooms.length} phòng phụ trách`)}
                                                >
                                                    {saving ? <i className="fas fa-spinner fa-spin"></i> : <i className={`fas ${saved ? 'fa-check' : 'fa-save'}`}></i>}
                                                    <span>
                                                        {saved 
                                                            ? 'Đã lưu tạm!' 
                                                            : saving 
                                                                ? 'Đang lưu...' 
                                                                : (activeSingleRoom ? `Lưu tạm ${activeSingleRoom}` : (myDutyRooms.length > 0 ? `Lưu tạm (${myDutyRooms.length}P)` : 'Lưu tạm'))}
                                                    </span>
                                                </button>

                                                {(() => {
                                                    const pStat = activeSingleRoom ? phongStatuses.find(ps => ps.ma_phong_id === activeSingleRoom) : null;
                                                    const isSingleChot = pStat ? (pStat.trang_thai_chot === 'da_chot' || Boolean(pStat?.da_diem_danh)) : isDaChot;
                                                    const isAllChot = multiRoomSummary.length > 0 && multiRoomSummary.every(r => r.isChot);
                                                    const isButtonChotDone = activeSingleRoom ? isSingleChot : isAllChot;

                                                    return (
                                                        <button
                                                            type="button"
                                                            className="btn btn-success"
                                                            onClick={() => activeSingleRoom ? setShowChotConfirmModal(true) : setShowMultiChotModal(true)}
                                                            disabled={chotting || saving || !canTeacherOperate}
                                                            style={{
                                                                fontWeight: 700,
                                                                padding: '5px 12px',
                                                                borderRadius: 8,
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: 5,
                                                                background: isButtonChotDone ? '#059669' : '#16a34a',
                                                                borderColor: isButtonChotDone ? '#059669' : '#16a34a',
                                                                color: '#fff',
                                                                boxShadow: '0 2px 8px rgba(22, 163, 74, 0.35)',
                                                                cursor: (!canTeacherOperate || chotting || saving) ? 'not-allowed' : 'pointer',
                                                                opacity: (!canTeacherOperate && !isButtonChotDone) ? 0.6 : 1,
                                                                height: 32,
                                                                fontSize: '0.82rem',
                                                                whiteSpace: 'nowrap'
                                                            }}
                                                            title={activeSingleRoom ? `Chốt danh sách phòng ${activeSingleRoom} gửi lên Tổng` : `Chốt sổ đồng thời cả ${myDutyRooms.length} phòng phụ trách gửi lên Tổng`}
                                                        >
                                                            {chotting ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-clipboard-check"></i>}
                                                            <span>
                                                                {activeSingleRoom
                                                                    ? (isSingleChot ? `Cập nhật ${activeSingleRoom}` : `Chốt ${activeSingleRoom}`)
                                                                    : (isAllChot ? `Cập nhật (${myDutyRooms.length}P)` : `Chốt (${myDutyRooms.length} phòng)`)}
                                                            </span>
                                                        </button>
                                                    );
                                                })()}
                                            </>
                                        )}

                                        {(() => {
                                            const isChotDone = activeSingleRoom
                                                ? Boolean(phongStatuses.find(ps => ps.ma_phong_id === activeSingleRoom)?.trang_thai_chot === 'da_chot' || phongStatuses.find(ps => ps.ma_phong_id === activeSingleRoom)?.da_diem_danh)
                                                : (isGopMode ? (multiRoomSummary.length > 0 && multiRoomSummary.every(r => r.isChot)) : isDaChot);
                                            const canReport = !isGiaoVien || isGiamSatOnly || isChotDone;

                                            // 1. Kiểm tra đã hết giờ báo cáo ca trực chưa (Mở trước khi kết thúc điểm danh 5p, kéo dài thêm 5p sau khi kết thúc điểm danh)
                                            const checkIsHetGio = () => {
                                                const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
                                                const todayStr = vnNow.toISOString().split('T')[0];
                                                if (date < todayStr) return true;
                                                if (date > todayStr) return false;
                                                const curMinutes = vnNow.getUTCHours() * 60 + vnNow.getUTCMinutes();
                                                const maxMins = khungGioBaoCao?.end_mins ?? ((khungGioDiemDanh?.end_mins ?? 690) + 5);
                                                return curMinutes >= maxMins;
                                            };
                                            const isHetGio = checkIsHetGio();

                                            // 2. Kiểm tra đã có báo cáo ca trực cho phòng/cụm phòng này chưa
                                            const targetReportPhong = (isGopMode || isGiamSatOnly) ? myDutyRooms.join(', ') : (activeSingleRoom || selectedPhong?.ma_phong || '');
                                            const targetRoomCodes = (isGopMode || isGiamSatOnly)
                                                ? myDutyRooms.map(s => String(s).toUpperCase().trim())
                                                : [String(activeSingleRoom || selectedPhong?.ma_phong || '').toUpperCase().trim()].filter(Boolean);

                                            const isRoomReported = (roomCode) => {
                                                const code = String(roomCode).toUpperCase().trim();
                                                if (!code) return false;
                                                const isSanhCode = code === 'SANH' || code.startsWith('SANH_');
                                                const myName = String(user?.fullname || user?.username || '').trim();
                                                return Boolean(
                                                    baoCaoRecords && baoCaoRecords.length > 0 &&
                                                    baoCaoRecords.some(bc => {
                                                        const bcPhong = String(bc.ma_phong || '').toUpperCase().trim();
                                                        const parts = bcPhong.split(',').map(s => s.trim());
                                                        const matchPhong = bcPhong === code || parts.includes(code) || (isSanhCode && (bcPhong === 'SANH' || parts.includes('SANH')));
                                                        if (!matchPhong) return false;
                                                        if (isGiaoVien && (isSanhCode || isGiamSatOnly) && myName) {
                                                            return String(bc.ho_ten_gv || '').trim() === myName;
                                                        }
                                                        return true;
                                                    })
                                                );
                                            };

                                            const isDaBaoCao = Boolean(
                                                baoCaoRecords && baoCaoRecords.length > 0 && targetRoomCodes.length > 0 && (
                                                    isGiamSatOnly
                                                        ? baoCaoRecords.some(bc => String(bc.ho_ten_gv || '').trim() === String(user?.fullname || user?.username || '').trim())
                                                        : targetRoomCodes.length <= 1
                                                            ? isRoomReported(targetRoomCodes[0])
                                                            : (
                                                                // Chế độ gộp: Hoặc có 1 báo cáo chung chứa đủ các phòng, HOẶC từng phòng trong cụm đều đã được gửi báo cáo
                                                                baoCaoRecords.some(bc => {
                                                                    const bcPhong = String(bc.ma_phong || '').toUpperCase().trim();
                                                                    if (targetReportPhong && bcPhong === targetReportPhong.toUpperCase().trim()) return true;
                                                                    return targetRoomCodes.every(c => bcPhong.includes(c));
                                                                }) ||
                                                                targetRoomCodes.every(roomCode => isRoomReported(roomCode))
                                                            )
                                                )
                                            );

                                            // 3. Quy tắc nhãn & trạng thái nút theo yêu cầu:
                                            // - Chưa báo cáo: Hiện "Báo cáo"
                                            // - Báo cáo rồi: Hiện "Cập nhật"
                                            // - Hết giờ mà đã báo cáo: Hiện "Đã báo cáo" (mờ, không click)
                                            // - Hết giờ mà chưa báo cáo: Vẫn hiện "Báo cáo" (mờ, không click)
                                            let btnLabel, btnIcon, btnTitle, btnBackground, btnOpacity, btnCursor;
                                            const isFuture = date > todayVN();

                                            if (isFuture) {
                                                btnCursor = 'not-allowed';
                                                btnOpacity = 0.45;
                                                btnLabel = 'Báo cáo';
                                                btnIcon = 'fas fa-calendar-times';
                                                btnTitle = 'Không thể báo cáo cho ngày chưa đến trong tương lai';
                                                btnBackground = '#64748b';
                                            } else if (isHetGio) {
                                                btnCursor = 'not-allowed';
                                                btnOpacity = 0.45;
                                                if (isDaBaoCao) {
                                                    btnLabel = 'Đã báo cáo';
                                                    btnIcon = 'fas fa-check-double';
                                                    btnTitle = 'Đã hết thời gian quy định báo cáo ca trực (Đã báo cáo)';
                                                    btnBackground = '#059669';
                                                } else {
                                                    btnLabel = 'Báo cáo';
                                                    btnIcon = 'fas fa-file-signature';
                                                    btnTitle = 'Đã hết thời gian quy định gửi báo cáo ca trực (Chưa báo cáo)';
                                                    btnBackground = '#64748b';
                                                }
                                            } else {
                                                if (isDaBaoCao) {
                                                    btnLabel = 'Cập nhật';
                                                    btnIcon = 'fas fa-edit';
                                                    btnTitle = 'Cập nhật lại thông tin Báo Cáo ca trực';
                                                    btnBackground = 'linear-gradient(135deg, #059669 0%, #10b981 100%)';
                                                } else {
                                                    btnLabel = 'Báo cáo';
                                                    btnIcon = 'fas fa-file-signature';
                                                    btnTitle = !canReport
                                                        ? 'Thầy/Cô phải hoàn thành điểm danh và Chốt sổ trước khi gửi Báo cáo'
                                                        : 'Gửi Báo Cáo lên Ban Quản Lý';
                                                    btnBackground = canReport ? 'linear-gradient(135deg, #7c3aed 0%, #6366f1 100%)' : '#94a3b8';
                                                    btnOpacity = canReport ? 1 : 0.48;
                                                    btnCursor = canReport ? 'pointer' : 'not-allowed';
                                                }
                                            }

                                            return (
                                                <button
                                                    type="button"
                                                    className="btn"
                                                    disabled={isHetGio || isFuture}
                                                    onClick={() => {
                                                        if (isFuture) {
                                                            showAlert('Không thể báo cáo cho ngày chưa đến trong tương lai.', 'warning');
                                                            return;
                                                        }
                                                        if (isHetGio) return;
                                                        if (!canReport) {
                                                            showAlert('Thầy/Cô phải hoàn thành điểm danh và CHỐT SỔ các phòng phụ trách trước khi gửi Báo cáo ca trực!', 'warning');
                                                            return;
                                                        }
                                                        setShowBaoCaoModal(true);
                                                    }}
                                                    style={{
                                                        fontWeight: 700,
                                                        padding: '5px 10px',
                                                        borderRadius: 8,
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: 5,
                                                        background: btnBackground,
                                                        borderColor: 'transparent',
                                                        color: '#fff',
                                                        boxShadow: (!isHetGio && (canReport || isDaBaoCao)) ? '0 2px 8px rgba(124, 58, 237, 0.35)' : 'none',
                                                        cursor: btnCursor,
                                                        opacity: btnOpacity,
                                                        height: 32,
                                                        fontSize: '0.82rem',
                                                        whiteSpace: 'nowrap',
                                                        transition: 'all 0.2s ease'
                                                    }}
                                                    title={btnTitle}
                                                >
                                                    <i className={btnIcon}></i>
                                                    <span>{btnLabel}</span>
                                                </button>
                                            );
                                        })()}
                                    </div>
                                </div>
                            )}

                            {/* ── THANH CÔNG CỤ DÀNH CHO ADMIN & HỌC VỤ (GIỮ NGUYÊN NHƯ CŨ) ── */}
                            {selectedPhong && !isGiaoVien && (
                                <div className="dd-admin-actions-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.82rem', fontWeight: 600, flexWrap: 'nowrap', whiteSpace: 'nowrap', flexShrink: 0 }}>
                                        <span style={{ color: '#16a34a' }}><i className="fas fa-check"></i> {roomCounts.comat} Có mặt</span>
                                        <span style={{ color: '#dc2626' }}><i className="fas fa-times"></i> {roomCounts.vang} Vắng</span>
                                        <span style={{ color: '#d97706' }}><i className="fas fa-file-alt"></i> {roomCounts.phep} Phép</span>
                                        {roomCounts.chua > 0 && <span style={{ color: '#64748b' }}>• {roomCounts.chua} Chưa điểm</span>}
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'nowrap', flexShrink: 0, marginLeft: 'auto' }}>
                                        <button
                                            type="button"
                                            className="btn btn-success"
                                            onClick={() => setAll('comat')}
                                            disabled={!canTeacherOperate}
                                            style={{
                                                background: !canTeacherOperate ? '#94a3b8' : 'linear-gradient(135deg, #16a34a, #15803d)',
                                                color: '#fff',
                                                fontWeight: 700,
                                                padding: '7px 14px',
                                                borderRadius: 8,
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 6,
                                                border: 'none',
                                                boxShadow: !canTeacherOperate ? 'none' : '0 2px 8px rgba(22, 163, 74, 0.25)',
                                                cursor: !canTeacherOperate ? 'not-allowed' : 'pointer',
                                                opacity: !canTeacherOperate ? 0.6 : 1,
                                                fontSize: '0.85rem',
                                                whiteSpace: 'nowrap'
                                            }}
                                            title={!canTeacherOperate ? 'Không thể thao tác với ngày chưa đến' : `Đánh dấu tất cả ${students.length} học sinh trong phòng ${selectedPhong.ma_phong} có mặt (vẫn giữ nguyên học sinh có phép)`}
                                        >
                                            <i className="fas fa-check-double"></i>
                                            Tất cả đều có mặt
                                        </button>



                                        <button
                                            type="button"
                                            className="btn btn-primary"
                                            onClick={handleChotPhong}
                                            disabled={chotting || !canTeacherOperate}
                                            style={{
                                                background: !canTeacherOperate ? '#94a3b8' : (isDaChot ? '#059669' : 'linear-gradient(135deg, #2563eb, #3b82f6)'),
                                                borderColor: !canTeacherOperate ? '#94a3b8' : (isDaChot ? '#047857' : '#1d4ed8'),
                                                color: '#fff',
                                                fontWeight: 700,
                                                padding: '7px 14px',
                                                borderRadius: 8,
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 6,
                                                boxShadow: !canTeacherOperate ? 'none' : (isDaChot ? '0 2px 6px rgba(5, 150, 105, 0.25)' : '0 2px 6px rgba(37, 99, 235, 0.25)'),
                                                cursor: !canTeacherOperate ? 'not-allowed' : 'pointer',
                                                opacity: !canTeacherOperate ? 0.6 : 1,
                                                fontSize: '0.85rem',
                                                whiteSpace: 'nowrap'
                                            }}
                                            title={!canTeacherOperate ? 'Không thể thao tác với ngày chưa đến' : 'Chốt danh sách phòng này lên hệ thống'}
                                        >
                                            {chotting ? <i className="fas fa-spinner fa-spin"></i> : <i className={`fas ${isDaChot ? 'fa-check-double' : 'fa-paper-plane'}`}></i>}
                                            {chotting ? ' Đang chốt...' : isDaChot ? ' Cập nhật chốt danh sách' : ' Chốt danh sách'}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Cảnh báo ngày chưa đến trong tương lai */}
                            {date > todayVN() && (
                                <div style={{
                                    background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8,
                                    padding: '10px 14px', margin: '0 10px 12px 10px', display: 'flex', alignItems: 'center', gap: 10,
                                    color: '#b45309', fontWeight: 600, fontSize: '0.85rem'
                                }}>
                                    <i className="fas fa-exclamation-triangle" style={{ fontSize: '1.1rem', color: '#d97706' }}></i>
                                    <span>Ngày chưa đến ({fmtDate(date)}). Hệ thống chỉ cho phép thao tác với ngày hiện tại và ngày quá khứ. Toàn bộ thao tác điểm danh và chốt sổ đã bị khóa.</span>
                                </div>
                            )}

                            {/* ── THANH TÌM KIẾM HỌC SINH (CHỈ ÁP DỤNG CHO GIÁO VIÊN ĐIỂM DANH - ĐẶT NGAY PHÍA TRÊN DANH SÁCH HS) ── */}
                            {isGiaoVien && !isGiamSatOnly && (selectedPhong || isGopMode) && (
                                <div className="dd-search-box-wrap" style={{ padding: '0 10px', boxSizing: 'border-box' }}>
                                    <div className="dd-search-box" style={{ maxWidth: '100%', width: '100%', boxSizing: 'border-box' }}>
                                        <i className="fas fa-search dd-search-icon"></i>
                                        <input
                                            type="search"
                                            inputMode="search"
                                            autoComplete="off"
                                            autoCorrect="off"
                                            spellCheck="false"
                                            placeholder="Tìm tên hoặc mã HS (VD: 1, 10, 180)..."
                                            value={searchTerm}
                                            onChange={e => setSearchTerm(e.target.value)}
                                            onKeyDown={handleSearchKeyDown}
                                            title="Nhập số cuối (1, 2, 10, 180...) hoặc tên học sinh. Nhấn Enter để đánh dấu Có mặt ngay lập tức."
                                        />
                                        {searchTerm && (
                                            <button
                                                type="button"
                                                className="dd-search-clear-btn"
                                                onClick={() => setSearchTerm('')}
                                                title="Xóa tìm kiếm"
                                            >
                                                <i className="fas fa-times"></i>
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}

                            <div id="dd-student-area">
                                {isGiaoVien && isGiamSatOnly ? (
                                    <div style={{
                                        textAlign: 'center',
                                        padding: '60px 24px',
                                        background: '#fff',
                                        borderRadius: 12,
                                        border: '1px solid #e2e8f0',
                                        margin: '8px 10px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        alignItems: 'center',
                                        justifyContent: 'center'
                                    }}>
                                        <div style={{
                                            width: 68, height: 68, borderRadius: '50%',
                                            background: '#f5f3ff', color: '#7c3aed',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            fontSize: '2rem', marginBottom: 16
                                        }}>
                                            <i className="fas fa-file-signature"></i>
                                        </div>
                                        <h3 style={{ color: '#1e293b', fontSize: '1.25rem', fontWeight: 700, marginBottom: 8 }}>
                                            Nhiệm vụ Hỗ trợ / Giám sát & VSATTP ({myDutyRooms.join(', ')})
                                        </h3>
                                        <p style={{ color: '#64748b', fontSize: '0.95rem', maxWidth: 500, lineHeight: 1.6, marginBottom: 24 }}>
                                            Thầy/Cô được phân công <b>Hỗ trợ / Giám sát trực ăn</b> tại <b>{myDutyRooms.join(', ')}</b> trong ngày <b>{fmtDate(date)}</b>. Thầy/Cô chỉ cần thực hiện gửi <b>Báo cáo Vệ sinh ATTP & Giám sát</b>.
                                        </p>
                                        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                                            <button
                                                type="button"
                                                className="btn"
                                                onClick={() => setShowBaoCaoModal(true)}
                                                style={{
                                                    background: 'linear-gradient(135deg, #7c3aed 0%, #6366f1 100%)',
                                                    color: '#fff',
                                                    fontWeight: 700,
                                                    padding: '10px 22px',
                                                    borderRadius: 8,
                                                    border: 'none',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: 8,
                                                    boxShadow: '0 4px 12px rgba(124, 58, 237, 0.3)',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                <i className="fas fa-file-signature"></i>
                                                Báo cáo Giám sát & VSATTP ({myDutyRooms.join(', ')})
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-outline"
                                                onClick={() => navigate(`/diemdanh-ngu?ngay=${date}`)}
                                                style={{
                                                    fontWeight: 600,
                                                    padding: '10px 18px',
                                                    borderRadius: 8,
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: 8
                                                }}
                                            >
                                                <i className="fas fa-bed"></i> Sang Điểm danh Ca Ngủ
                                            </button>
                                        </div>
                                    </div>
                                ) : !selectedPhong && !isGopMode ? (
                                    <div className="dd-empty">
                                        <i className="fas fa-hand-pointer"></i>
                                        <h3>Chọn một phòng ăn</h3>
                                        <p>Danh sách học sinh sẽ hiển thị tại đây</p>
                                    </div>
                                ) : loading ? (
                                    <div className="dd-empty" style={{ color: '#0ea5e9' }}>
                                        <i className="fas fa-spinner fa-spin"></i>
                                        <h3>Đang tải dữ liệu điểm danh...</h3>
                                    </div>
                                ) : students.length === 0 ? (
                                    <div className="dd-empty">
                                        <i className="fas fa-users-slash"></i>
                                        <h3>Chưa có học sinh</h3>
                                        <p>Không tìm thấy học sinh nào</p>
                                    </div>
                                ) : (
                                    <div className="dd-student-grid">
                                        {filteredStudents.map(s => (
                                            <div key={s.id} className={`dd-student-card status-${s.trang_thai}`}
                                                style={{ background: STATUS[s.trang_thai]?.bg || '#fff', borderColor: STATUS[s.trang_thai]?.border || '#e2e8f0' }}>
                                                <div className="dd-student-info">
                                                    <span className="dd-student-name">{(s.ho_ten || '').normalize('NFC')}</span>
                                                    <span className="dd-student-class">
                                                        <b style={{ color: '#0ea5e9', marginRight: 4 }}>MSBT: 26{String(s.id).padStart(3, '0')}</b> • {s.lop}
                                                        {isGopMode && filterSubPhong === 'ALL' && s.phong_hien_thi && (
                                                            <span className="dd-student-room-badge" style={{ marginLeft: 6 }}>
                                                                <i className="fas fa-door-open" style={{ marginRight: 3, fontSize: '0.65rem' }}></i>
                                                                {typeof s.phong_hien_thi === 'string' && s.phong_hien_thi.startsWith('P') ? s.phong_hien_thi : `P.${s.phong_hien_thi}`}
                                                            </span>
                                                        )}
                                                    </span>
                                                </div>

                                                <div className="dd-status-btns">
                                                    {['comat', 'vang', 'phep'].map(key => {
                                                        const val = STATUS[key];
                                                        const isPhepForGv = !isAdmin && key === 'phep';
                                                        const isStudentPhep = s.trang_thai === 'phep';
                                                        const isLockedForGv = !isAdmin && isStudentPhep;
                                                        const isDisabled = !canTeacherOperate || isPhepForGv || isLockedForGv;
                                                        return (
                                                            <button key={key}
                                                                className={`dd-status-btn${s.trang_thai === key ? ' active' : ''}`}
                                                                style={{
                                                                    ...(s.trang_thai === key ? { background: val.dot, color: '#fff', border: `1.5px solid ${val.dot}`, boxShadow: `0 2px 8px ${val.dot}66` } : {}),
                                                                    cursor: isDisabled ? 'not-allowed' : 'pointer',
                                                                    opacity: isLockedForGv
                                                                        ? (s.trang_thai === key ? 0.7 : 0.3)
                                                                        : isPhepForGv
                                                                            ? 0.35
                                                                            : ((!canTeacherOperate && s.trang_thai !== key) ? 0.45 : 1)
                                                                }}
                                                                onClick={() => {
                                                                    if (isDisabled) return;
                                                                    changeStatus(s.id, key);
                                                                }}
                                                                disabled={isDisabled}
                                                                title={isPhepForGv ? (isStudentPhep ? 'Học sinh có phép' : 'Chỉ Admin mới có quyền báo phép') : (!canTeacherOperate ? 'Chế độ chỉ đọc' : val.label)}>
                                                                {key === 'comat' ? <i className="fas fa-check"></i> : key === 'vang' ? <i className="fas fa-times"></i> : <i className="fas fa-file-alt"></i>}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>

            {showMonthExportModal && (
                <div className="export-modal-overlay">
                    <div className="export-modal">
                        <div className="export-modal-header">
                            <div className="icon"><i className="fas fa-file-pdf"></i></div>
                            <div>
                                <h3>Xuất PDF – Điểm danh Ăn theo tháng</h3>
                                <p>Chọn tuần cần in (bỏ qua tuần nghỉ)</p>
                            </div>
                        </div>
                        <div className="export-modal-body">
                            <div className="export-modal-row">
                                <div className="export-modal-group">
                                    <div className="export-modal-section-title">THÁNG IN</div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                        <select className="export-modal-select" value={exportMonth} onChange={e => setExportMonth(Number(e.target.value))}>
                                            {[...Array(12)].map((_, i) => <option key={i + 1} value={i + 1}>Tháng {i + 1}</option>)}
                                        </select>
                                        <span style={{ color: '#64748b', fontWeight: 600 }}>/</span>
                                        <select className="export-modal-select" value={exportYear} onChange={e => setExportYear(Number(e.target.value))}>
                                            {[...Array(5)].map((_, i) => {
                                                const y = new Date().getFullYear() - 2 + i;
                                                return <option key={y} value={y}>{y}</option>;
                                            })}
                                        </select>
                                    </div>
                                </div>
                            </div>

                            {/* ── CHỌN TUẦN IN ─────────────────────────────── */}
                            <div className="export-modal-group">
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                    <div className="export-modal-section-title" style={{ margin: 0 }}>
                                        <i className="fas fa-calendar-week" style={{ color: '#6366f1' }}></i> CHỌN TUẦN IN
                                    </div>
                                    <div style={{ display: 'flex', gap: 6 }}>
                                        <button
                                            style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: 4, border: '1px solid #6366f1', background: '#eef2ff', color: '#4f46e5', cursor: 'pointer', fontWeight: 600 }}
                                            onClick={() => setExportWeeksActive(weekLabelsForModal.map((_, i) => i))}>Chọn tất cả</button>
                                        <button
                                            style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: 4, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', cursor: 'pointer' }}
                                            onClick={() => setExportWeeksActive([])}>Bỏ chọn</button>
                                    </div>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px' }}>
                                    {weekLabelsForModal.map((_, wIndex) => {
                                        const active = exportWeeksActive.includes(wIndex);
                                        return (
                                            <label key={wIndex}
                                                style={{
                                                    display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px',
                                                    borderRadius: 7, cursor: 'pointer', userSelect: 'none', transition: 'all .15s',
                                                    background: active ? '#eef2ff' : '#f8fafc',
                                                    border: `1.5px solid ${active ? '#6366f1' : '#e2e8f0'}`,
                                                    fontWeight: active ? 600 : 400,
                                                    color: active ? '#4f46e5' : '#64748b',
                                                }}>
                                                <input
                                                    type="checkbox"
                                                    checked={active}
                                                    style={{ accentColor: '#6366f1' }}
                                                    onChange={e => {
                                                        if (e.target.checked) setExportWeeksActive(prev => [...prev, wIndex]);
                                                        else {
                                                            setExportWeeksActive(prev => prev.filter(w => w !== wIndex));
                                                            // Bỏ T6 của tuần bị bỏ chọn
                                                            setExportWeeksT6(prev => prev.filter(w => w !== wIndex));
                                                        }
                                                    }}
                                                />
                                                <span style={{ fontSize: '0.82rem' }}>
                                                    <span style={{ fontWeight: 700 }}>{weekLabelsForModal[wIndex]?.split(':')[0]}</span>
                                                    <span style={{ fontWeight: 400, fontSize: '0.75rem', marginLeft: 4, color: active ? '#6366f1' : '#94a3b8' }}>
                                                        {weekLabelsForModal[wIndex]?.split(': ')[1]}
                                                    </span>
                                                </span>
                                                {!active && (
                                                    <span style={{ marginLeft: 'auto', fontSize: '0.68rem', background: '#fee2e2', color: '#dc2626', padding: '1px 5px', borderRadius: 3, fontWeight: 600 }}>Nghỉ</span>
                                                )}
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* ── DẠY BÙ THỨ SÁU ──────────────────────────── */}
                            <div className="export-modal-group">
                                <div className="export-modal-section-title">
                                    <i className="fas fa-calendar-plus" style={{ color: '#10b981' }}></i> DẠY BÙ THỨ SÁU (T6)
                                </div>
                                <div className="export-t5-box">
                                    <div className="export-t5-grid">
                                        {weekLabelsForModal.map((_, i) => i).filter(i => exportWeeksActive.includes(i)).map(wIndex => (
                                            <label key={wIndex} className="export-t5-label">
                                                <input type="checkbox" checked={exportWeeksT6.includes(wIndex)}
                                                    onChange={e => {
                                                        if (e.target.checked) setExportWeeksT6(prev => [...prev, wIndex]);
                                                        else setExportWeeksT6(prev => prev.filter(w => w !== wIndex));
                                                    }} />
                                                {weekLabelsForModal[wIndex]?.split(':')[0] || `Tuần ${wIndex + 1}`}
                                            </label>
                                        ))}
                                    </div>
                                    <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 10 }}>
                                        Tích vào tuần nào có lịch dạy bù Thứ Sáu
                                    </div>
                                </div>
                            </div>

                            {/* Ghi chú chia tờ theo GV điểm danh */}
                            <div style={{ padding: '6px 10px', borderRadius: 7, background: '#eef2ff', border: '1px solid #c7d2fe', fontSize: '0.83rem', color: '#4338ca' }}>
                                <i className="fas fa-info-circle"></i> Sẽ chia tờ theo <strong>số GV điểm danh</strong> của từng phòng, sắp xếp theo mã bán trú từ trên xuống và chia đều số lượng.
                            </div>


                            <div className="export-modal-group">
                                <div className="export-room-header">
                                    <div className="export-modal-section-title" style={{ margin: 0 }}>CHỌN PHÒNG</div>
                                    <div className="export-room-actions">
                                        <button onClick={() => {
                                            const withHs = phongList.filter(p => getStudentsForRoom(p.ma_phong).length > 0).map(p => p.ma_phong);
                                            setExportRooms(withHs.length > 0 ? withHs : phongList.map(p => p.ma_phong));
                                        }}>Chọn phòng có HS</button>
                                        <div className="divider"></div>
                                        <button className="deselect" onClick={() => setExportRooms([])}>Bỏ chọn</button>
                                    </div>
                                </div>
                                <div className="export-room-grid">
                                    {phongList.map(p => {
                                        const count = getStudentsForRoom(p.ma_phong).length;
                                        const isSelected = exportRooms.includes(p.ma_phong);
                                        const isEmpty = count === 0;
                                        return (
                                            <div key={p.ma_phong}
                                                className={`export-room-pill ${isSelected ? 'selected' : ''}`}
                                                style={isEmpty && !isSelected ? { opacity: 0.45, borderColor: '#e2e8f0', color: '#94a3b8' } : {}}
                                                title={isEmpty ? `Phòng ${p.ma_phong}: 0 HS` : `Phòng ${p.ma_phong}: ${count} HS`}
                                                onClick={() => setExportRooms(prev => prev.includes(p.ma_phong) ? prev.filter(r => r !== p.ma_phong) : [...prev, p.ma_phong])}
                                            >
                                                {p.ma_phong}
                                                <span style={{ fontSize: '0.75rem', marginLeft: 4, opacity: 0.85 }}>({count})</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                        <div className="export-modal-footer">
                            <button className="btn btn-outline" onClick={() => setShowMonthExportModal(false)}>Hủy</button>
                            <button className="btn btn-success" onClick={exportMonthlyExcel} style={{ background: '#10b981', borderColor: '#10b981' }}><i className="fas fa-file-excel"></i> Xuất Excel</button>
                            <button className="btn btn-primary" onClick={exportMonthlyPDF} style={{ background: '#ef4444', borderColor: '#ef4444' }}><i className="fas fa-file-pdf"></i> Xuất PDF</button>
                        </div>
                    </div>
                </div>
            )}
            {/* Modal Quét Mã QR */}
            <QRScannerModal
                isOpen={showQRModal}
                onClose={() => setShowQRModal(false)}
                roomStudents={isGopMode ? allAssignedStudents : students}
                allStudents={hsList}
                currentRoomName={isGopMode ? `Gộp (${myDutyRooms.join(', ')})` : (selectedPhong ? `Phòng ${selectedPhong.ma_phong}` : '')}
                onConfirmStudent={handleConfirmStudent}
                scannedIds={scannedIds}
            />

            {/* Modal Xác nhận Chốt Tất Cả Các Phòng Gộp lên Tổng */}
            {showMultiChotModal && (
                <div className="dd-modal-backdrop">
                    <div className="dd-confirm-modal" style={{ maxWidth: 640 }}>
                        <div className="dd-modal-title">
                            <i className="fas fa-layer-group" style={{ color: '#009CFF' }}></i>
                            <span>Xác nhận chốt điểm danh cả {myDutyRooms.length} phòng phụ trách</span>
                        </div>
                        <div className="dd-modal-body">
                            <p style={{ margin: '0 0 12px', fontSize: '0.95rem' }}>
                                Thầy/Cô đang thực hiện chốt điểm danh cho cả <strong>{myDutyRooms.length} phòng phụ trách</strong> ({myDutyRooms.join(', ')}) với tổng số <strong>{allAssignedStudents.length} học sinh</strong>:
                            </p>

                            <table className="dd-multichot-table">
                                <thead>
                                    <tr>
                                        <th>Phòng</th>
                                        <th style={{ textAlign: 'center' }}>Sĩ số</th>
                                        <th style={{ textAlign: 'center' }}>Có mặt</th>
                                        <th style={{ textAlign: 'center' }}>Phép</th>
                                        <th style={{ textAlign: 'center' }}>Vắng</th>
                                        <th style={{ textAlign: 'center' }}>Chưa điểm danh</th>
                                        <th style={{ textAlign: 'center' }}>Trạng thái</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {multiRoomSummary.map(r => (
                                        <tr key={r.ma_phong}>
                                            <td style={{ fontWeight: 700, color: '#1e293b' }}>Phòng {r.ma_phong}</td>
                                            <td style={{ textAlign: 'center', fontWeight: 600 }}>{r.total}</td>
                                            <td style={{ textAlign: 'center', color: '#16a34a', fontWeight: 700 }}>{r.comat}</td>
                                            <td style={{ textAlign: 'center', color: '#d97706', fontWeight: 700 }}>{r.phep}</td>
                                            <td style={{ textAlign: 'center', color: '#dc2626', fontWeight: 700 }}>{r.vang}</td>
                                            <td style={{ textAlign: 'center', color: r.chua > 0 ? '#dc2626' : '#16a34a', fontWeight: 700 }}>
                                                {r.chua > 0 ? `${r.chua} em` : '✓ Đủ'}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                {r.isChot ? (
                                                    <span style={{ fontSize: '0.75rem', color: '#16a34a', fontWeight: 600, background: '#dcfce7', padding: '2px 8px', borderRadius: 10 }}>
                                                        Đã chốt
                                                    </span>
                                                ) : (
                                                    <span style={{ fontSize: '0.75rem', color: '#d97706', fontWeight: 600, background: '#fef3c7', padding: '2px 8px', borderRadius: 10 }}>
                                                        Chưa chốt
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            {multiRoomSummary.reduce((acc, r) => acc + r.chua, 0) > 0 ? (
                                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 14px', marginBottom: 14, color: '#991b1b', fontSize: '0.88rem' }}>
                                    <i className="fas fa-exclamation-triangle" style={{ marginRight: 6 }}></i>
                                    <strong>CẢNH BÁO RÀNG BUỘC:</strong> Có tổng cộng <strong>{multiRoomSummary.reduce((acc, r) => acc + r.chua, 0)} học sinh chưa điểm danh</strong>. Khi xác nhận Chốt, hệ thống sẽ <strong>tự động ghi nhận các em này là VẮNG (Không phép)</strong> và hoàn tất chốt sổ cho cả {myDutyRooms.length} phòng trên.
                                </div>
                            ) : (
                                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '10px 14px', marginBottom: 14, color: '#166534', fontSize: '0.88rem' }}>
                                    <i className="fas fa-check-circle" style={{ marginRight: 6 }}></i>
                                    Tất cả học sinh trong {myDutyRooms.length} phòng đã được điểm danh đầy đủ!
                                </div>
                            )}

                            <p style={{ fontSize: '0.88rem', margin: 0, color: '#475569' }}>
                                Thầy/Cô có chắc chắn muốn chốt điểm danh đồng thời cho cả {myDutyRooms.length} phòng phụ trách trên gửi lên Tổng không?
                            </p>
                        </div>
                        <div className="dd-modal-actions">
                            <button
                                type="button"
                                className="btn btn-outline"
                                onClick={() => setShowMultiChotModal(false)}
                                disabled={chotting}
                            >
                                Quay lại kiểm tra
                            </button>
                            <button
                                type="button"
                                className="btn btn-success"
                                onClick={handleChotAllRooms}
                                disabled={chotting}
                                style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff', fontWeight: 700 }}
                            >
                                {chotting ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-check-double"></i>}
                                Xác nhận chốt cả {myDutyRooms.length} phòng lên Tổng
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Xác nhận Chốt điểm danh lên Tổng với ràng buộc rõ ràng */}
            {showChotConfirmModal && (
                <div className="dd-modal-backdrop">
                    <div className="dd-confirm-modal">
                        <div className="dd-modal-title">
                            <i className="fas fa-clipboard-check" style={{ color: '#009CFF' }}></i>
                            <span>Xác nhận chốt điểm danh ca ăn</span>
                        </div>
                        <div className="dd-modal-body">
                            {(() => {
                                const targetRoomName = activeSingleRoom || selectedPhong?.ma_phong || '';
                                let targetStudents = targetRoomName
                                    ? students.filter(s => (s.phong_hien_thi === targetRoomName || s.phong_an === targetRoomName || s.ma_phong_target === targetRoomName || s.phong === targetRoomName || s.ma_phong === targetRoomName))
                                    : students;
                                if (targetStudents.length === 0 && !isGopMode && students.length > 0) {
                                    targetStudents = students;
                                }
                                const totalTarget = targetStudents.length;
                                const cmCount = targetStudents.filter(s => s.trang_thai === 'comat').length;
                                const phepCount = targetStudents.filter(s => s.trang_thai === 'phep').length;
                                const vangCount = targetStudents.filter(s => s.trang_thai === 'vang').length;
                                const chuaCount = targetStudents.filter(s => s.trang_thai === 'chua_diem_danh' || !s.trang_thai).length;

                                return (
                                    <>
                                        <p style={{ margin: '0 0 10px' }}>
                                            Phòng <strong>{targetRoomName}</strong> có tổng cộng <strong>{totalTarget} học sinh</strong>. Thống kê hiện tại:
                                        </p>
                                        <div className="dd-modal-stats-list">
                                            <div className="dd-modal-stats-item">
                                                <span>✓ Đã điểm danh Có mặt:</span>
                                                <strong style={{ color: '#16a34a' }}>{cmCount} em</strong>
                                            </div>
                                            <div className="dd-modal-stats-item">
                                                <span>📄 Nghỉ có phép (Báo phép trước):</span>
                                                <strong style={{ color: '#d97706' }}>{phepCount} em</strong>
                                            </div>
                                            <div className="dd-modal-stats-item">
                                                <span>✕ Đã đánh dấu Vắng:</span>
                                                <strong style={{ color: '#dc2626' }}>{vangCount} em</strong>
                                            </div>
                                            <div className="dd-modal-stats-item" style={{ paddingTop: 6, borderTop: '1px dashed #cbd5e1' }}>
                                                <span>⏳ CHƯA ĐIỂM DANH:</span>
                                                <strong style={{ color: chuaCount > 0 ? '#dc2626' : '#16a34a' }}>
                                                    {chuaCount} em
                                                </strong>
                                            </div>
                                        </div>

                                        {chuaCount > 0 ? (
                                            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 14px', marginBottom: 14, color: '#991b1b', fontSize: '0.88rem' }}>
                                                <i className="fas fa-exclamation-triangle" style={{ marginRight: 6 }}></i>
                                                <strong>CẢNH BÁO RÀNG BUỘC:</strong> Có <strong>{chuaCount} học sinh chưa điểm danh</strong>. Khi xác nhận Chốt, hệ thống sẽ <strong>tự động ghi nhận các em này là VẮNG (Không phép)</strong> và hoàn tất chốt sổ ca trực.
                                            </div>
                                        ) : (
                                            <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '10px 14px', marginBottom: 14, color: '#166534', fontSize: '0.88rem' }}>
                                                <i className="fas fa-check-circle" style={{ marginRight: 6 }}></i>
                                                Tất cả <strong>{totalTarget} học sinh</strong> trong phòng đã được điểm danh đầy đủ.
                                            </div>
                                        )}

                                        <p style={{ fontSize: '0.88rem', margin: 0, color: '#475569' }}>
                                            Thầy/Cô có chắc chắn muốn chốt điểm danh phòng {targetRoomName} lên hệ thống không?
                                        </p>
                                    </>
                                );
                            })()}
                        </div>
                        <div className="dd-modal-actions">
                            <button
                                type="button"
                                className="btn btn-outline"
                                onClick={() => setShowChotConfirmModal(false)}
                                disabled={chotting}
                            >
                                Quay lại kiểm tra
                            </button>
                            <button
                                type="button"
                                className="btn btn-success"
                                onClick={handleChotPhong}
                                disabled={chotting}
                                style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff', fontWeight: 700 }}
                            >
                                {chotting ? <i className="fas fa-spinner fa-spin"></i> : <i className="fas fa-check"></i>}
                                Xác nhận chốt danh sách
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isAdmin && (
                <BaoPhepModal
                    open={showBaoPhepModal}
                    onClose={() => setShowBaoPhepModal(false)}
                    defaultDate={date}
                    defaultLoai="ca_ngay"
                    students={hsList}
                    onSuccess={() => fetchDiemDanh(date, true)}
                />
            )}
            {AlertUI}

            {/* Modal Gửi Báo Cáo Ca Trực */}
            <BaoCaoTrucModal
                isOpen={showBaoCaoModal}
                onClose={() => setShowBaoCaoModal(false)}
                onSuccess={() => fetchDiemDanh(date, true)}
                initialNgay={date}
                initialCaTruc={isGiamSatOnly ? 2 : 0}
                initialMaPhong={(isGopMode || isGiamSatOnly) ? myDutyRooms.join(', ') : (selectedPhong?.ma_phong || '')}
                isGiamSat={isGiamSatOnly}
                roomList={phongList}
            />
        </div>
    );
}
