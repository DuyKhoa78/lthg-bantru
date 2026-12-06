import { useState, useEffect, useCallback, useMemo, Fragment } from 'react';
import { Navigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { useAuth } from '../../hooks/useAuth';
import { useAlert } from '../../hooks/useAlert';
import api from '../../services/api';
import { formatDateFileTag, toSafeAsciiFilename } from '../../utils/stringUtils';
import ConfirmDialog from '../../components/ConfirmDialog';
import '../../styles/admin.css';
import './BaoCaoTrucGV.css';

export default function BaoCaoTrucGV() {
    const { user } = useAuth();
    const isSuperAdmin = Boolean(user && (user.is_superuser === true || user.role === 'super_admin'));
    const { showAlert, AlertUI } = useAlert();
    const [confirmDel, setConfirmDel] = useState(null);

    // Chế độ xem: 'day' | 'week' | 'month'
    const [viewMode, setViewMode] = useState('day');

    const formatYMD = (dt) => {
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const d = String(dt.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    };

    const parseYMD = (str) => {
        if (!str) return new Date();
        const [y, m, d] = str.split('-').map(Number);
        return new Date(y, m - 1, d);
    };

    // State thời gian (dùng giờ địa phương Việt Nam)
    const today = new Date();
    const todayStr = formatYMD(today);
    const [selectedDate, setSelectedDate] = useState(todayStr);

    // Tuần (Thứ 2 đến Thứ 6)
    const getWeekRange = (refDateStr) => {
        const d = parseYMD(refDateStr || todayStr);
        const day = d.getDay() || 7;
        const mon = new Date(d);
        mon.setDate(d.getDate() - day + 1);
        const fri = new Date(mon);
        fri.setDate(mon.getDate() + 4);
        return {
            start: formatYMD(mon),
            end: formatYMD(fri),
        };
    };

    const [weekRange, setWeekRange] = useState(() => getWeekRange(todayStr));

    // Tháng / Năm
    const [selectedMonth, setSelectedMonth] = useState(today.getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState(today.getFullYear());

    const [caTruc, setCaTruc] = useState('all'); // 'all', '0', '1', '2'
    const [activeSection, setActiveSection] = useState('all'); // 'all' | 'ca_an' | 'ca_ngu' | 'giam_sat' | 'vi_pham' | 'giao_vien'
    const [filterCaVang, setFilterCaVang] = useState('all'); // 'all' | 'an' | 'ngu'
    const [searchTerm, setSearchTerm] = useState('');
    const [loading, setLoading] = useState(true);

    const [data, setData] = useState({
        records: [],
        stats: { total: 0, caAnCount: 0, caNguCount: 0, giamSatCount: 0, totalVang: 0, gvSummary: [] },
        phongChuaBaoCaoAn: [],
        phongChuaBaoCaoNgu: [],
        giamSatChuaBaoCao: [],
        tongGiamSatPhanCong: 0,
        ma_bao_mat_hien_tai: 'BT789',
        ten_truong: 'LÊ THỊ HỒNG GẤM',
        nam_hoc: '2026-2027',
        nguoi_phu_trach: 'Vũ Quốc Phong',
        tu_ngay: todayStr,
        den_ngay: todayStr,
    });

    const [showGuide, setShowGuide] = useState(false);
    const [copySuccess, setCopySuccess] = useState(false);
    const [showPendingRooms, setShowPendingRooms] = useState(false);

    // Chỉnh sửa báo cáo (Super Admin)
    const [editRecord, setEditRecord] = useState(null);
    const [editForm, setEditForm] = useState({
        id: '',
        ngay: '',
        ca_truc: 0,
        ma_phong: '',
        ho_ten_gv: '',
        si_so: '',
        so_hs_vang: 0,
        danh_sach_vang: '',
        hs_vi_pham: '',
        tinh_hinh: '',
        ghi_chu: '',
        vsat_thuc_pham: '',
    });
    const [savingEdit, setSavingEdit] = useState(false);

    // Load danh sách báo cáo theo viewMode
    const loadReports = useCallback(async () => {
        try {
            let url = `/api/baocaotruc/?mode=${viewMode}`;

            if (viewMode === 'day') {
                url += `&ngay=${selectedDate}`;
            } else if (viewMode === 'week') {
                url += `&tu_ngay=${weekRange.start}&den_ngay=${weekRange.end}`;
            } else if (viewMode === 'month') {
                url += `&thang=${selectedMonth}&nam=${selectedYear}`;
            }

            if (caTruc !== 'all') {
                url += `&ca_truc=${caTruc}`;
            }

            const res = await api.get(url);
            if (res.data?.ok) {
                setData(res.data);
            }
        } catch (err) {
            showAlert('Lỗi tải báo cáo: ' + (err.response?.data?.error || err.message), 'danger');
        } finally {
            setLoading(false);
        }
    }, [viewMode, selectedDate, weekRange, selectedMonth, selectedYear, caTruc, showAlert]);

    // Tải báo cáo lần đầu & tự động cập nhật khi chuyển tab hoặc mỗi 15s (tránh setState đồng bộ trong effect)
    useEffect(() => {
        let ignore = false;

        const fetchCurrentReports = async () => {
            try {
                let url = `/api/baocaotruc/?mode=${viewMode}`;

                if (viewMode === 'day') {
                    url += `&ngay=${selectedDate}`;
                } else if (viewMode === 'week') {
                    url += `&tu_ngay=${weekRange.start}&den_ngay=${weekRange.end}`;
                } else if (viewMode === 'month') {
                    url += `&thang=${selectedMonth}&nam=${selectedYear}`;
                }

                if (caTruc !== 'all') {
                    url += `&ca_truc=${caTruc}`;
                }

                const res = await api.get(url);
                if (!ignore && res.data?.ok) {
                    setData(res.data);
                }
            } catch (err) {
                if (!ignore) {
                    showAlert('Lỗi tải báo cáo: ' + (err.response?.data?.error || err.message), 'danger');
                }
            } finally {
                if (!ignore) {
                    setLoading(false);
                }
            }
        };

        fetchCurrentReports();

        // Tự động làm mới dữ liệu mỗi 15s để bắt kịp giáo viên nộp Google Form
        const timer = setInterval(() => {
            fetchCurrentReports();
        }, 15000);

        const onFocus = () => {
            fetchCurrentReports();
        };
        window.addEventListener('focus', onFocus);

        return () => {
            ignore = true;
            clearInterval(timer);
            window.removeEventListener('focus', onFocus);
        };
    }, [viewMode, selectedDate, weekRange, selectedMonth, selectedYear, caTruc, showAlert]);

    // Xóa báo cáo (Admin/Quản lý) sử dụng ConfirmDialog thay thế window.confirm
    const handleDelete = (id, phong, gv, ca_truc) => {
        setConfirmDel({
            type: 'single',
            id,
            title: 'Xác nhận xóa bản ghi báo cáo',
            message: `Bạn có chắc chắn muốn xóa bản ghi báo cáo của giáo viên "${gv}" (Phòng ${phong} - ${ca_truc === 0 ? 'Ăn trưa' : 'Nghỉ trưa'}) khỏi hệ thống?`
        });
    };

    // Xóa toàn bộ dữ liệu theo khoảng thời gian sau khi đã xuất báo cáo
    const handleClearRange = () => {
        const rangeName = viewMode === 'month'
            ? `Tháng ${selectedMonth}/${selectedYear}`
            : viewMode === 'week'
                ? `Tuần từ ${formatDateVN(data.tu_ngay)} đến ${formatDateVN(data.den_ngay)}`
                : `Ngày ${formatDateVN(data.tu_ngay)}`;
        setConfirmDel({
            type: 'range',
            title: `Xác nhận xóa dữ liệu ${rangeName}`,
            message: `Hành động này sẽ xóa toàn bộ ${data.records?.length || 0} lượt báo cáo của ${rangeName} (sau khi Thầy/Cô đã xuất biên bản/báo cáo). Thao tác này không thể hoàn tác!`
        });
    };

    const doDelete = async () => {
        if (!confirmDel) return;
        try {
            if (confirmDel.type === 'single') {
                const res = await api.post('/api/baocaotruc/delete/', { id: confirmDel.id });
                if (res.data?.ok) {
                    showAlert('Đã xóa bản ghi báo cáo thành công', 'success');
                    setConfirmDel(null);
                    setLoading(true);
                    loadReports();
                }
            } else if (confirmDel.type === 'range') {
                let payload = {};
                if (viewMode === 'month') {
                    payload = { thang: selectedMonth, nam: selectedYear };
                } else if (viewMode === 'week') {
                    payload = { tu_ngay: data.tu_ngay, den_ngay: data.den_ngay };
                } else {
                    payload = { tu_ngay: data.tu_ngay, den_ngay: data.den_ngay };
                }
                if (caTruc !== 'all') payload.ca_truc = caTruc;
                const res = await api.post('/api/baocaotruc/delete-range/', payload);
                if (res.data?.ok) {
                    showAlert(res.data.message || 'Đã xóa dữ liệu thành công', 'success');
                    setConfirmDel(null);
                    setLoading(true);
                    loadReports();
                }
            }
        } catch (err) {
            showAlert('Không thể xóa: ' + (err.response?.data?.error || err.message), 'danger');
            setConfirmDel(null);
        }
    };

    // Mở modal chỉnh sửa báo cáo (Super Admin)
    const handleEdit = (r) => {
        setEditRecord(r);
        setEditForm({
            id: r.id,
            ngay: r.ngay || '',
            ca_truc: r.ca_truc !== undefined ? r.ca_truc : 0,
            ma_phong: r.ma_phong || '',
            ho_ten_gv: r.ho_ten_gv || '',
            si_so: r.si_so || '',
            so_hs_phep: r.so_hs_phep !== undefined ? r.so_hs_phep : 0,
            so_hs_vang: r.so_hs_vang !== undefined ? r.so_hs_vang : 0,
            danh_sach_vang: r.danh_sach_vang || '',
            hs_vi_pham: r.hs_vi_pham || '',
            tinh_hinh: r.tinh_hinh || '',
            ghi_chu: r.ghi_chu || '',
            vsat_thuc_pham: r.vsat_thuc_pham || '',
        });
    };

    // Tự động tính số vắng từ danh sách HS vắng nhập vào
    const handleRecountVangFromText = () => {
        const text = editForm.danh_sach_vang || '';
        if (!text.trim()) {
            setEditForm(prev => ({ ...prev, so_hs_vang: 0 }));
            return;
        }
        const lines = text.split(/\r?\n|;/).filter(Boolean);
        const count = lines.length > 0 ? lines.length : 1;
        setEditForm(prev => ({ ...prev, so_hs_vang: count }));
    };

    // Lưu chỉnh sửa báo cáo
    const handleSaveEdit = async (e) => {
        if (e) e.preventDefault();
        if (!editRecord || !editForm.id) return;
        if (editForm.ngay > todayStr) {
            showAlert('Không thể cập nhật báo cáo sang ngày chưa đến trong tương lai. Chỉ thao tác với ngày hiện tại và ngày quá khứ.', 'warning');
            return;
        }
        try {
            setSavingEdit(true);
            const res = await api.post('/api/baocaotruc/update/', editForm);
            if (res.data?.ok) {
                showAlert('Đã cập nhật bản ghi báo cáo thành công!', 'success');
                setEditRecord(null);
                loadReports();
            } else {
                showAlert(res.data?.error || 'Không thể cập nhật báo cáo', 'danger');
            }
        } catch (err) {
            showAlert('Lỗi cập nhật: ' + (err.response?.data?.error || err.message), 'danger');
        } finally {
            setSavingEdit(false);
        }
    };

    // Format thời gian hiển thị đúng giờ nộp trên Google Form/Sheet (tránh bị lệch +7 tiếng)
    const formatTime = (iso) => {
        if (!iso) return '';
        try {
            const d = new Date(iso);
            if (isNaN(d.getTime())) return '';
            // Hiển thị giờ theo múi giờ Việt Nam (UTC+7)
            return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' });
        } catch { /* ignore */ }
        return '';
    };

    const formatDateVN = (dateStr) => {
        if (!dateStr) return '';
        const [y, m, d] = dateStr.split('-');
        return `${d}/${m}/${y}`;
    };

    // Trích xuất danh sách học sinh vi phạm từ nội dung giáo viên điền
    // Hỗ trợ giáo viên điền nhiều học sinh, có hoặc không có thời gian vi phạm (VD: 2 giờ HS A, 2.15 HS B...)
    const parseStudentViolations = useCallback((rawText, record = {}) => {
        if (!rawText || !rawText.trim()) return [];

        const text = rawText.trim();
        let rawItems;

        if (text.includes('\n')) {
            rawItems = text.split('\n').map(s => s.trim()).filter(Boolean);
        } else if (text.includes(';') || text.includes(' | ')) {
            rawItems = text.split(/[;|]/).map(s => s.trim()).filter(Boolean);
        } else {
            // Phân tách nếu có nhiều học sinh ngăn cách bằng dấu phẩy theo mốc thời gian hoặc danh xưng
            const splitPattern = /,\s*(?=(?:\d{1,2}(?:\s*giờ(?:\s*\d{1,2})?|\.\d{2}|:\d{2}|[hH]\d{0,2})|HS\s+|em\s+|bạn\s+|(?:\b(?:10|11|12)[A-Za-z]\d*)))/i;
            if (splitPattern.test(text)) {
                rawItems = text.split(splitPattern).map(s => s.trim()).filter(Boolean);
            } else {
                rawItems = [text];
            }
        }

        return rawItems.map((item, idx) => {
            // Chỉ gỡ bỏ ký tự đầu dòng nếu là gạch đầu dòng, dấu chấm tròn hoặc số thứ tự dạng 1. / 1)
            const cleanItem = item.replace(/^[-*•\s]+/, '').replace(/^\d+[.)]\s+/, '').trim();

            // 1. Trích xuất mốc thời gian vi phạm nếu giáo viên có ghi (VD: 2 giờ, 2.15, 12h30, 13:15, 2h...)
            let timeFound = '';
            const timeMatch = cleanItem.match(/(?:lúc\s*)?(\b\d{1,2}(?:\s*giờ(?:\s*\d{1,2})?|\.\d{2}|:\d{2}|[hH]\d{0,2}))\b/i);
            if (timeMatch) {
                timeFound = timeMatch[0].trim();
            }

            // 2. Trích xuất Lớp (VD: 10A1, 11B2, 12C3, (11B2), Lớp 10A1...)
            let classFound = 'Chưa rõ lớp';
            const classMatch = cleanItem.match(/(?:\b(?:lớp|lop)\s*)?\(?(\b(?:10|11|12)[A-Za-z]\d*)\)?/i);
            if (classMatch) {
                classFound = classMatch[1].toUpperCase();
            }

            return {
                id: `${record.id || 'r'}_${idx}`,
                recordId: record.id,
                index: idx + 1,
                raw: cleanItem,
                thoi_gian_vi_pham: timeFound,
                thoi_gian_hien_thi: timeFound || (record.created_at ? formatTime(record.created_at) : ''),
                lop: classFound,
                ma_phong: record.ma_phong || '',
                ca_truc: record.ca_truc,
                ca_str: record.ca_truc === 0 ? 'Ăn trưa' : 'Nghỉ trưa',
                ngay: record.ngay || '',
                ngay_str: formatDateVN(record.ngay),
                created_at: record.created_at,
                ho_ten_gv: record.ho_ten_gv || '',
                tinh_hinh: record.tinh_hinh || '',
                ghi_chu: record.ghi_chu || '',
            };
        });
    }, []);

    // Danh sách toàn bộ các ca học sinh vi phạm đã được phân tích theo từng học sinh
    const allParsedViolations = useMemo(() => {
        const viPhamRecords = (data.records || []).filter(r => r.hs_vi_pham && r.hs_vi_pham.trim());
        const list = [];
        viPhamRecords.forEach(r => {
            const items = parseStudentViolations(r.hs_vi_pham, r);
            items.forEach(it => list.push(it));
        });
        return list;
    }, [data.records, parseStudentViolations]);

    // Helper: Đếm số HS vắng từ chuỗi danh_sach_vang
    const countVang = (r) => {
        if (!r) return 0;
        const ds = r.danh_sach_vang;
        if (!ds || !ds.trim()) return Number(r.so_hs_vang) || 0;
        const lines = ds.split(/\r?\n|;/).filter(Boolean);
        if (lines.length > 1) return lines.length;
        const classMatches = ds.match(/\d{2}[A-Za-z]+\d*/g);
        return classMatches ? classMatches.length : (Number(r.so_hs_vang) || (ds.trim() ? 1 : 0));
    };

    // Danh sách HS vắng từ báo cáo GV (danh_sach_vang), tự động sort theo Ca Ăn trước, Ca Ngủ sau
    const allAbsentRecords = useMemo(() => {
        const list = (data.records || []).filter(r =>
            r.danh_sach_vang && r.danh_sach_vang.trim() && r.ca_truc !== 2
        );

        return list.sort((a, b) => {
            // 1. Sort theo Ca: Ca Ăn (0) trước, Ca Ngủ (1) sau
            const caA = (a.ca_truc === 0 || a.ca_truc === '0' || String(a.ca_truc).toLowerCase().includes('ăn')) ? 0 : 1;
            const caB = (b.ca_truc === 0 || b.ca_truc === '0' || String(b.ca_truc).toLowerCase().includes('ăn')) ? 0 : 1;
            if (caA !== caB) return caA - caB;

            // 2. Nếu xem theo Tuần hoặc Tháng, sort theo Ngày
            if (a.ngay && b.ngay && a.ngay !== b.ngay) {
                return a.ngay.localeCompare(b.ngay);
            }

            // 3. Cùng Ca (và cùng ngày), sort theo Phòng tự nhiên (ví dụ P1, P2... A20, A21...)
            const roomComp = (a.ma_phong || '').localeCompare(b.ma_phong || '', undefined, { numeric: true, sensitivity: 'base' });
            if (roomComp !== 0) return roomComp;

            // 4. Nếu cùng phòng, sort theo thời gian gửi (created_at)
            return (a.created_at || '').localeCompare(b.created_at || '');
        });
    }, [data.records]);

    const totalAbsentCount = useMemo(() => {
        return (data.records || []).reduce((sum, r) => sum + countVang(r), 0);
    }, [data.records]);

    // Thống kê nhanh số phòng và số HS vắng theo từng ca
    const statsVangCa = useMemo(() => {
        const anList = allAbsentRecords.filter(r => r.ca_truc === 0 || r.ca_truc === '0' || String(r.ca_truc).toLowerCase().includes('ăn'));
        const nguList = allAbsentRecords.filter(r => !(r.ca_truc === 0 || r.ca_truc === '0' || String(r.ca_truc).toLowerCase().includes('ăn')));
        const totalAn = anList.reduce((sum, r) => sum + countVang(r), 0);
        const totalNgu = nguList.reduce((sum, r) => sum + countVang(r), 0);
        return {
            anCount: anList.length,
            totalAn,
            nguCount: nguList.length,
            totalNgu,
        };
    }, [allAbsentRecords]);

    // Danh sách HS vắng hiển thị theo bộ lọc nhanh (Ca Ăn, Ca Ngủ) và tìm kiếm
    const displayedAbsentRecords = useMemo(() => {
        let list = allAbsentRecords;

        if (filterCaVang === 'an') {
            list = list.filter(r => r.ca_truc === 0 || r.ca_truc === '0' || String(r.ca_truc).toLowerCase().includes('ăn'));
        } else if (filterCaVang === 'ngu') {
            list = list.filter(r => !(r.ca_truc === 0 || r.ca_truc === '0' || String(r.ca_truc).toLowerCase().includes('ăn')));
        }

        if (searchTerm.trim()) {
            const q = searchTerm.toLowerCase().trim();
            list = list.filter(r =>
                (r.ho_ten_gv || '').toLowerCase().includes(q) ||
                (r.ma_phong || '').toLowerCase().includes(q) ||
                (r.danh_sach_vang || '').toLowerCase().includes(q) ||
                (r.ngay || '').includes(q)
            );
        }

        return list;
    }, [allAbsentRecords, filterCaVang, searchTerm]);

    // Gom nhóm học sinh vi phạm theo Lớp (phục vụ gửi GVCN)
    const violationsByClass = useMemo(() => {
        const groups = {};
        allParsedViolations.forEach(item => {
            const c = item.lop || 'Chưa rõ lớp';
            if (!groups[c]) groups[c] = [];
            groups[c].push(item);
        });

        const sortedKeys = Object.keys(groups).sort((a, b) => {
            if (a === 'Chưa rõ lớp') return 1;
            if (b === 'Chưa rõ lớp') return -1;
            return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
        });

        const result = {};
        sortedKeys.forEach(k => {
            result[k] = groups[k];
        });
        return result;
    }, [allParsedViolations]);

    // Lọc dữ liệu theo search và activeSection (chia từng phần)
    const filteredRecords = useMemo(() => {
        let list = data.records || [];
        if (activeSection === 'ca_an') {
            list = list.filter(r => r.ca_truc === 0);
        } else if (activeSection === 'ca_ngu') {
            list = list.filter(r => r.ca_truc === 1);
        } else if (activeSection === 'giam_sat') {
            list = list.filter(r => r.ca_truc === 2 || Boolean(r.vsat_thuc_pham));
        } else if (activeSection === 'vi_pham') {
            list = list.filter(r => r.hs_vi_pham && r.hs_vi_pham.trim());
        } else if (activeSection === 'hs_vang') {
            list = list.filter(r => r.danh_sach_vang && r.danh_sach_vang.trim() && r.ca_truc !== 2);
        }

        if (searchTerm.trim()) {
            const q = searchTerm.toLowerCase().trim();
            list = list.filter(r =>
                (r.ho_ten_gv || '').toLowerCase().includes(q) ||
                (r.ma_phong || '').toLowerCase().includes(q) ||
                (r.si_so || '').toLowerCase().includes(q) ||
                (r.hs_vi_pham || '').toLowerCase().includes(q) ||
                (r.vsat_thuc_pham || '').toLowerCase().includes(q) ||
                (r.tinh_hinh || '').toLowerCase().includes(q) ||
                (r.ghi_chu || '').toLowerCase().includes(q) ||
                (r.ngay || '').includes(q)
            );
        }
        return list;
    }, [data.records, activeSection, searchTerm]);

    // Điều hướng Ngày
    const changeDateBy = (offsetDays) => {
        const d = parseYMD(selectedDate);
        d.setDate(d.getDate() + offsetDays);
        const nextDate = formatYMD(d);
        if (offsetDays > 0 && nextDate > todayStr) {
            showAlert('Chỉ thao tác với ngày hiện tại và ngày quá khứ. Không thể chọn ngày chưa đến trong tương lai.', 'warning');
            return;
        }
        setLoading(true);
        setSelectedDate(nextDate);
    };

    // Điều hướng Tuần
    const changeWeekBy = (offsetWeeks) => {
        setLoading(true);
        const d = parseYMD(weekRange.start);
        d.setDate(d.getDate() + offsetWeeks * 7);
        setWeekRange(getWeekRange(formatYMD(d)));
    };

    // ── 2.1. HÀM XUẤT BIÊN BẢN BÁO CÁO TỔNG HỢP CA TRỰC GỬI LÃNH ĐẠO / BGH (PDF A4 KHỔ ĐỨNG) ──
    const exportLeaderReportPdf = () => {
        if (!data.records || data.records.length === 0) {
            showAlert('Chưa có dữ liệu báo cáo nào trong thời gian này để xuất biên bản!', 'info');
            return;
        }

        const todayDate = new Date();
        const todayStrFull = `TP. Hồ Chí Minh, ngày ${todayDate.getDate()} tháng ${todayDate.getMonth() + 1} năm ${todayDate.getFullYear()}`;

        const timeTitle = viewMode === 'day'
            ? `Ngày ${formatDateVN(data.tu_ngay)}`
            : viewMode === 'week'
                ? `Tuần từ ngày ${formatDateVN(data.tu_ngay)} đến ngày ${formatDateVN(data.den_ngay)}`
                : `Tháng ${selectedMonth} năm ${selectedYear}`;

        // Luôn thống kê toàn bộ form / các phòng đã nộp báo cáo ca trực
        const sortedRecords = [...(data.records || [])].sort((a, b) => {
            if (a.ngay !== b.ngay) {
                return (a.ngay || '').localeCompare(b.ngay || '');
            }
            if (a.ca_truc !== b.ca_truc) {
                return (a.ca_truc || 0) - (b.ca_truc || 0);
            }
            return (a.ma_phong || '').localeCompare(b.ma_phong || '', undefined, { numeric: true });
        });

        const tot = data.records.length;
        const viPhamRoomsCount = (data.records || []).filter(r => r.hs_vi_pham && r.hs_vi_pham.trim()).length;
        const okCount = tot - viPhamRoomsCount;
        const okPercent = tot > 0 ? Math.round((okCount / tot) * 100) : 100;
        const totalHsVang = (data.records || []).reduce((sum, r) => sum + countVang(r), 0);

        // Khối phòng chưa nộp (nếu xem theo ngày)
        let pendingRoomsHtml = '';
        if (viewMode === 'day' && (data.phongChuaBaoCaoAn?.length > 0 || data.phongChuaBaoCaoNgu?.length > 0 || data.giamSatChuaBaoCao?.length > 0)) {
            const parts = [];
            if (data.phongChuaBaoCaoAn?.length > 0) parts.push(`Ca Ăn (${data.phongChuaBaoCaoAn.join(', ')})`);
            if (data.phongChuaBaoCaoNgu?.length > 0) parts.push(`Ca Nghỉ (${data.phongChuaBaoCaoNgu.join(', ')})`);
            if (data.giamSatChuaBaoCao?.length > 0) parts.push(`Giám sát chưa nộp (${data.giamSatChuaBaoCao.join(', ')})`);
            pendingRoomsHtml = `
        <div style="font-size:9pt; font-style:italic; margin-top:4px; color:#b91c1c;">
          * Lưu ý chưa gửi báo cáo: ${parts.join(' | ')}
        </div>
      `;
        }

        // Phân loại 3 nhóm ca trực riêng biệt
        const isGiamSat = (r) => r.ca_truc === 2 || String(r.ca_truc).toLowerCase().includes('giám sát') || String(r.ca_truc).toLowerCase().includes('giamsat') || Boolean(r.vsat_thuc_pham) || (r.ghi_chu && r.ghi_chu.includes('VSATTP:'));
        const isCaNgu = (r) => !isGiamSat(r) && (r.ca_truc === 1 || String(r.ca_truc).toLowerCase().includes('ngủ') || String(r.ca_truc).toLowerCase().includes('nghi') || String(r.ca_truc).toLowerCase().includes('nghỉ'));
        const isCaAn = (r) => !isGiamSat(r) && !isCaNgu(r);

        const anRecords = sortedRecords.filter(isCaAn);
        const nguRecords = sortedRecords.filter(isCaNgu);
        const giamSatRecords = sortedRecords.filter(isGiamSat);

        const renderRoomRows = (list) => {
            if (!list || list.length === 0) return '';
            return list.map((r, i) => {
                const hasViPham = Boolean(r.hs_vi_pham && r.hs_vi_pham.trim());
                const soVang = countVang(r);
                const notes = [r.vsat_thuc_pham ? `ATTP: ${r.vsat_thuc_pham}` : '', r.ghi_chu].filter(Boolean).join(' | ');

                return `
        <tr>
          <td style="text-align:center;">${i + 1}</td>
          <td style="text-align:center; font-size:8.5pt;">
            <div style="font-weight:600;">${formatDateVN(r.ngay)}</div>
            ${r.created_at ? `<div style="font-size:8pt; color:#64748b; margin-top:2px;">(Lúc ${formatTime(r.created_at)})</div>` : ''}
          </td>
          <td style="text-align:center; font-size:9.5pt; font-weight:bold; color:#1e3a8a;">
            Phòng ${r.ma_phong}
          </td>
          <td style="font-size:9pt;">
            <div style="font-weight:600; color:#1e293b;">${r.ho_ten_gv || '—'}</div>
            ${r.sdt_xac_nhan ? `<div style="font-size:8pt; color:#64748b;">${r.sdt_xac_nhan}</div>` : ''}
          </td>
          <td style="text-align:center; font-size:9.5pt; font-weight:bold; color:#0f172a;">
            ${r.si_so || '—'}
            ${r.so_hs_phep > 0 ? `<div style="font-size:8pt; color:#b45309; font-weight:normal; margin-top:1px;">(${r.so_hs_phep} phép)</div>` : ''}
          </td>
          <td style="font-size:8.5pt;">
            ${soVang > 0 ? `
              <div style="color:#1e293b; line-height:1.45; font-style:italic;">
                ${(() => {
                    const ds = r.danh_sach_vang || '';
                    const lines = ds.split(/\r?\n|;/).filter(Boolean);
                    if (lines.length > 1) return lines.map(l => l.trim()).join('<br>');
                    // Tách theo mã lớp: "Lưu Diệc Phi 10A1 Lâm Bình Chi 10A2" → từng dòng
                    return ds.replace(/(\d{2}[A-Za-z]+\d*)/g, '$1<br>').replace(/<br>\s*$/, '').trim();
                })()}
              </div>
            ` : `
              <span style="color:#16a34a; font-weight:500;">✓ Đủ sĩ số ${r.so_hs_phep > 0 ? `<span style="color:#b45309;">(${r.so_hs_phep} phép)</span>` : ''}</span>
            `}
          </td>
          <td style="font-size:9pt; color:#334155;">
            <div>${r.tinh_hinh && r.tinh_hinh.trim() ? r.tinh_hinh : 'Tốt, trật tự'}</div>
            ${hasViPham ? `<div style="color:#b91c1c; font-weight:600; margin-top:3px; font-size:8.5pt;">⚠ Vi phạm: ${r.hs_vi_pham}</div>` : ''}
          </td>
          <td style="font-size:8.5pt; color:#475569;">
            ${notes ? notes : '<span style="color:#94a3b8; font-style:italic;">—</span>'}
          </td>
        </tr>`;
            }).join('');
        };

        const renderGiamSatRows = (list) => {
            if (!list || list.length === 0) return '';
            return list.map((r, i) => `
        <tr>
          <td style="text-align:center;">${i + 1}</td>
          <td style="text-align:center; font-size:8.5pt;">
            <div style="font-weight:600;">${formatDateVN(r.ngay)}</div>
            ${r.created_at ? `<div style="font-size:8pt; color:#64748b; margin-top:2px;">(Lúc ${formatTime(r.created_at)})</div>` : ''}
          </td>
          <td style="font-size:9pt; font-weight:600; color:#0f766e;">
            ${r.ho_ten_gv || '—'}
          </td>
          <td style="text-align:center; font-weight:bold; font-size:9pt;">
            ${r.ma_phong || 'Toàn trường'}
          </td>
          <td style="font-size:9pt; font-weight:600; color:#0f766e;">
            ${r.vsat_thuc_pham || 'Đạt tiêu chuẩn, lưu mẫu đúng quy định'}
          </td>
          <td style="font-size:9pt; color:#334155;">
            ${r.tinh_hinh && r.tinh_hinh.trim() ? r.tinh_hinh : 'Ổn định, trật tự'}
          </td>
        </tr>`).join('');
        };




        const mainTitle = 'BÁO CÁO TỔNG HỢP TÌNH HÌNH TRỰC BÁN TRÚ';
        const bghFileTag = viewMode === 'day'
            ? `Ngay_${formatDateFileTag(data.tu_ngay)}`
            : viewMode === 'week'
                ? `Tuan_${formatDateFileTag(data.tu_ngay)}_den_${formatDateFileTag(data.den_ngay)}`
                : `Thang_${String(selectedMonth).padStart(2, '0')}-${selectedYear}`;

        const printHtml = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Bao_Cao_Tong_Hop_Tinh_Hinh_Truc_Ban_Tru_Gui_BGH_${bghFileTag}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm 12mm 10mm 12mm; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:"Times New Roman",Times,serif; font-size:10pt; color:#000; background:#fff; line-height:1.28; }
    .hdr { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px; }
    .hdr-left { text-align:center; width:48%; }
    .hdr-left .l1 { font-size:9pt; }
    .hdr-left .l2 { font-size:10pt; font-weight:bold; }
    .hdr-left .l3 { font-size:9.5pt; font-style:italic; text-decoration:underline; }
    .hdr-right { text-align:center; width:50%; }
    .hdr-right .l1 { font-size:9.5pt; font-weight:bold; }
    .hdr-right .l2 { font-size:9.5pt; font-weight:bold; }
    .hdr-divider { width:120px; height:1px; background:#000; margin:2px auto 0; }
    .title-box { text-align:center; margin:10px 0 12px; }
    .main-title { font-size:13pt; font-weight:bold; text-transform:uppercase; color:#000; letter-spacing:0.5px; }
    .sub-title { font-size:10pt; font-style:italic; margin-top:3px; }
    
    table.data-table { width:100%; border-collapse:collapse; border:1px solid #000; margin-bottom:12px; font-size:8.8pt; }
    table.data-table th, table.data-table td { border:1px solid #000; padding:4px 5px; vertical-align:middle; }
    table.data-table th { background:#f5f5f5 !important; text-align:center; font-weight:bold; font-size:8.8pt; }
    table.data-table tr { page-break-inside: avoid; }
    thead { display: table-header-group; }
    
    .sec-part-title { font-weight:bold; font-size:10pt; text-transform:uppercase; margin-top:14px; margin-bottom:5px; color:#000; }
    .sub-part-title { font-weight:bold; font-size:9.5pt; margin-top:10px; margin-bottom:4px; }
    .note-box { font-style:italic; font-size:9pt; margin-top:8px; margin-bottom:12px; color:#1e293b; line-height:1.45; }
    .sig-section { display:flex; justify-content:space-between; align-items:flex-start; margin-top:20px; page-break-inside:avoid; break-inside:avoid; }
    .sig-box { width:42%; text-align:center; }
    .sig-date { font-style:italic; font-size:9.5pt; margin-bottom:4px; }
    .sig-role { font-weight:bold; font-size:10.5pt; text-transform:uppercase; }
    .sig-hint { font-style:italic; font-size:8.5pt; }
    .sig-space { height:55px; }
    .sig-name { font-weight:bold; font-size:10.5pt; }
  </style>
</head>
<body>
  <div class="hdr">
    <div class="hdr-left">
      <div class="l1">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH</div>
      <div class="l2">${data.ten_truong ? (data.ten_truong.includes('TRƯỜNG') || data.ten_truong.includes('TRUNG TÂM') ? data.ten_truong : `TRƯỜNG THPT ${data.ten_truong}`) : 'TRƯỜNG THPT LÊ THI HỒNG GẤM'}</div>
      <div class="l3">Bộ phận Quản lý Bán trú</div>
    </div>
    <div class="hdr-right">
      <div class="l1">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
      <div class="l2">Độc lập – Tự do – Hạnh phúc</div>
      <div class="hdr-divider"></div>
    </div>
  </div>

  <div class="title-box">
    <h1 class="main-title">${mainTitle}</h1>
    <div class="sub-title">Thời gian: <strong>${timeTitle}</strong> (Năm học: ${data.nam_hoc || '2026-2027'})</div>
  </div>

  <div style="font-size:10pt; margin-bottom:10px; line-height:1.45;">
    <strong>I. TÌNH HÌNH TỔNG QUÁT:</strong>
    <div style="margin-left:15px; margin-top:3px;">
      - Tổng số ca trực tiếp nhận báo cáo: <strong>${tot} lượt</strong> (Ca Ăn trưa: ${anRecords.length} lượt, Ca Nghỉ trưa: ${nguRecords.length} lượt, Ca Giám sát: ${giamSatRecords.length} lượt).<br />
      - Nề nếp chung: <strong>${okCount}/${tot} phòng (${okPercent}%)</strong> học sinh chấp hành tốt nội quy.<br />
      - Tình hình học sinh vắng trong ca trực: <strong>${totalHsVang} lượt</strong> học sinh vắng.
    </div>
  </div>

  <div class="sec-part-title">
    II. BẢNG TỔNG HỢP CHI TIẾT CÁC CA TRỰC / PHÒNG BÁN TRÚ:
  </div>

  <!-- PHẦN 1: CA TRỰC ĂN -->
  <div class="sub-part-title" style="color:#b45309; display:flex; justify-content:space-between; align-items:center;">
    <span>1. CA TRỰC ĂN (${anRecords.length} phòng đã nộp):</span>
    ${data.phongChuaBaoCaoAn?.length > 0 ? `<span style="font-style:italic; font-size:8.5pt; color:#b91c1c; font-weight:normal;">* Chưa nộp (${data.phongChuaBaoCaoAn.length} phòng): ${data.phongChuaBaoCaoAn.join(', ')}</span>` : ''}
  </div>
  ${anRecords.length > 0 ? `
  <table class="data-table">
    <thead>
      <tr>
        <th style="width:30px;">STT</th>
        <th style="width:75px;">Thời gian</th>
        <th style="width:75px;">Phòng ăn</th>
        <th style="width:115px;">Giáo viên trực</th>
        <th style="width:65px;">Sĩ số</th>
        <th style="width:145px;">Học sinh vắng</th>
        <th>Tình hình nề nếp</th>
        <th style="width:110px;">Ghi chú / Kiến nghị</th>
      </tr>
    </thead>
    <tbody>
      ${renderRoomRows(anRecords, 'Ăn')}
      <tr style="background:#f8fafc; font-weight:bold; border-top:1.5px solid #333;">
        <td colspan="4" style="text-align:center; font-weight:800; font-size:9pt;">TỔNG CỘNG (${anRecords.length} phòng)</td>
        <td style="text-align:center; font-weight:800; font-size:9.5pt; color:#0f172a;">${anRecords.reduce((s, r) => s + (parseInt(r.si_so) || 0), 0) || '—'}</td>
        <td style="font-weight:700; font-size:8.5pt; color:#b91c1c;">${(() => { const v = anRecords.reduce((s, r) => s + countVang(r), 0); return v > 0 ? `Vắng: ${v} HS` : '<span style="color:#16a34a;">✓ Đủ sĩ số</span>'; })()}</td>
        <td style="font-size:8.5pt; color:#334155;">—</td>
        <td style="font-size:8.5pt; color:#475569;">—</td>
      </tr>
    </tbody>
  </table>
  ` : `<div style="font-style:italic; font-size:9pt; color:#64748b; margin-bottom:8px; margin-left:12px;">(Chưa có dữ liệu báo cáo ca trực ăn)</div>`}

  <!-- PHẦN 2: CA TRỰC NGỦ -->
  <div class="sub-part-title" style="color:#6d28d9; display:flex; justify-content:space-between; align-items:center;">
    <span>2. CA TRỰC NGỦ (NGHỈ TRƯA) (${nguRecords.length} phòng đã nộp):</span>
    ${data.phongChuaBaoCaoNgu?.length > 0 ? `<span style="font-style:italic; font-size:8.5pt; color:#b91c1c; font-weight:normal;">* Chưa nộp (${data.phongChuaBaoCaoNgu.length} phòng): ${data.phongChuaBaoCaoNgu.join(', ')}</span>` : ''}
  </div>
  ${nguRecords.length > 0 ? `
  <table class="data-table">
    <thead>
      <tr>
        <th style="width:30px;">STT</th>
        <th style="width:75px;">Thời gian</th>
        <th style="width:75px;">Phòng ngủ</th>
        <th style="width:115px;">Giáo viên trực</th>
        <th style="width:65px;">Sĩ số</th>
        <th style="width:145px;">Học sinh vắng</th>
        <th>Tình hình nề nếp</th>
        <th style="width:110px;">Ghi chú / Kiến nghị</th>
      </tr>
    </thead>
    <tbody>
      ${renderRoomRows(nguRecords, 'Ngủ')}
      <tr style="background:#f8fafc; font-weight:bold; border-top:1.5px solid #333;">
        <td colspan="4" style="text-align:center; font-weight:800; font-size:9pt;">TỔNG CỘNG (${nguRecords.length} phòng)</td>
        <td style="text-align:center; font-weight:800; font-size:9.5pt; color:#0f172a;">${nguRecords.reduce((s, r) => s + (parseInt(r.si_so) || 0), 0) || '—'}</td>
        <td style="font-weight:700; font-size:8.5pt; color:#b91c1c;">${(() => { const v = nguRecords.reduce((s, r) => s + countVang(r), 0); return v > 0 ? `Vắng: ${v} HS` : '<span style="color:#16a34a;">✓ Đủ sĩ số</span>'; })()}</td>
        <td style="font-size:8.5pt; color:#334155;">—</td>
        <td style="font-size:8.5pt; color:#475569;">—</td>
      </tr>
    </tbody>
  </table>
  ` : `<div style="font-style:italic; font-size:9pt; color:#64748b; margin-bottom:8px; margin-left:12px;">(Chưa có dữ liệu báo cáo ca trực ngủ)</div>`}

  <!-- PHẦN 3: GIÁM SÁT BÁN TRÚ -->
  <div class="sub-part-title" style="color:#0f766e;">
    3. GIÁM SÁT BÁN TRÚ &amp; VỆ SINH AN TOÀN THỰC PHẨM (${giamSatRecords.length} lượt):
  </div>
  ${giamSatRecords.length > 0 ? `
  <table class="data-table">
    <thead>
      <tr>
        <th style="width:30px;">STT</th>
        <th style="width:75px;">Thời gian</th>
        <th style="width:125px;">Cán bộ giám sát</th>
        <th style="width:85px;">Khu vực kiểm tra</th>
        <th>Ghi nhận Vệ sinh An toàn Thực phẩm &amp; Bếp ăn</th>
        <th style="width:130px;">Tình hình chung</th>
      </tr>
    </thead>
    <tbody>
      ${renderGiamSatRows(giamSatRecords)}
    </tbody>
  </table>
  ` : `<div style="font-style:italic; font-size:9pt; color:#64748b; margin-bottom:8px; margin-left:12px;">- Nhà bếp bán trú hoạt động bình thường, đảm bảo lưu mẫu và vệ sinh ATTP theo quy định.</div>`}

  <div class="note-box">
    ${viPhamRoomsCount > 0
                ? `* Ghi chú: Toàn bộ các trường hợp học sinh có hành vi bất thường / vi phạm nề nếp đã được liệt kê chi tiết trong danh sách trên.
         <br />** Kính đề nghị Ban Giám Thị và Giáo viên Chủ nhiệm liên hệ phụ huynh, làm việc với các học sinh có tên nêu trên để răn đe, giáo dục.`
                : `* Ghi chú: Toàn bộ các phòng trong ca trực đều sinh hoạt nghiêm túc, học sinh chấp hành tốt nội quy, không có học sinh vi phạm.`}
    ${pendingRoomsHtml}
  </div>

  <div class="sig-section">
    <div class="sig-box">
      <div class="sig-date-space" style="height: 18px;"></div>
      <div class="sig-role">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
      <div class="sig-hint">(Ký và ghi rõ họ tên)</div>
      <div class="sig-space"></div>
      <div class="sig-name">${user?.fullname?.trim() || user?.username || ''}</div>
    </div>
    <div class="sig-box">
      <div class="sig-date">${todayStrFull}</div>
      <div class="sig-role">${data.chuc_vu_ky || 'GIÁM ĐỐC'}</div>
      <div class="sig-hint">(Ký và ghi rõ họ tên)</div>
      <div class="sig-space"></div>
      <div class="sig-name">${data.nguoi_phu_trach || 'Vũ Quốc Phong'}</div>
    </div>
  </div>

  <script>window.onload = function() { setTimeout(window.print, 400); };</script>
</body>
</html>`;

        const w = window.open('', '_blank');
        if (!w) {
            showAlert('Trình duyệt đang chặn cửa sổ mới! Vui lòng cho phép popup để xem và in biên bản.', 'warning');
            return;
        }
        w.document.write(printHtml);
        w.document.close();
    };

    // ── 2.2. HÀM XUẤT DANH SÁCH HỌC SINH VI PHẠM THEO LỚP GỬI GIÁO VIÊN CHỦ NHIỆM (PDF A4 KHỔ ĐỨNG - CẮT TRANG RIÊNG TỪNG LỚP) ──
    const exportGvcnReportPdf = (targetLop = null) => {
        if (allParsedViolations.length === 0) {
            showAlert('Không có trường hợp học sinh vi phạm nào trong thời gian này để xuất báo cáo gửi GVCN!', 'info');
            return;
        }

        const todayDate = new Date();
        const todayStrFull = `TP. Hồ Chí Minh, ngày ${todayDate.getDate()} tháng ${todayDate.getMonth() + 1} năm ${todayDate.getFullYear()}`;

        const timeTitle = viewMode === 'day'
            ? `Ngày ${formatDateVN(data.tu_ngay)}`
            : viewMode === 'week'
                ? `Tuần từ ngày ${formatDateVN(data.tu_ngay)} đến ngày ${formatDateVN(data.den_ngay)}`
                : `Tháng ${selectedMonth} năm ${selectedYear}`;

        let classEntries = Object.entries(violationsByClass);
        if (targetLop && targetLop !== 'all') {
            classEntries = classEntries.filter(([c]) => c === targetLop);
            if (classEntries.length === 0) {
                showAlert(`Không có học sinh vi phạm nào thuộc Lớp ${targetLop}!`, 'info');
                return;
            }
        }

        const classPagesHtml = classEntries.map(([lopName, students]) => `
      <div class="class-page">
        <div class="hdr">
          <div class="hdr-left">
            <div class="l1">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH</div>
            <div class="l2">${data.ten_truong ? (data.ten_truong.includes('TRƯỜNG') || data.ten_truong.includes('TRUNG TÂM') ? data.ten_truong : `TRƯỜNG THPT ${data.ten_truong}`) : 'TRƯỜNG THPT LÊ THI HỒNG GẤM'}</div>
            <div class="l3">Bộ phận Quản lý Bán trú</div>
          </div>
          <div class="hdr-right">
            <div class="l1">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
            <div class="l2">Độc lập – Tự do – Hạnh phúc</div>
            <div class="hdr-divider"></div>
          </div>
        </div>

        <div class="title-box">
          <h1 class="main-title">BÁO CÁO DANH SÁCH HỌC SINH VI PHẠM NỀ NẾP BÁN TRÚ</h1>
          <div class="sub-title">Thời gian: <strong>${timeTitle}</strong> (Năm học: ${data.nam_hoc || '2026-2027'})</div>
        </div>

        <div style="font-size:10pt; margin-bottom:12px; line-height:1.45;">
          <strong>Kính gửi:</strong> Giáo viên Chủ nhiệm <strong>Lớp ${lopName}</strong>
          <div style="font-style:italic; font-size:9.5pt; color:#1e293b; margin-top:2px;">
            Bộ phận Quản lý Bán trú thông báo danh sách học sinh của lớp có hành vi vi phạm nề nếp trong ca trực bán trú để Thầy/Cô nắm bắt và phối hợp nhắc nhở, giáo dục:
          </div>
        </div>

        <table class="data-table">
          <thead>
            <tr>
              <th style="width:35px;">STT</th>
              <th style="width:85px;">Thời gian</th>
              <th style="width:80px;">Ca & Phòng</th>
              <th>Họ tên học sinh & Chi tiết vi phạm cụ thể</th>
              <th style="width:160px;">Đề xuất GVCN phối hợp</th>
            </tr>
          </thead>
          <tbody>
            ${students.map((s, idx) => `
              <tr>
                <td style="text-align:center;">${idx + 1}</td>
                <td style="text-align:center; font-size:9pt;">
                  <div style="font-weight:600;">${s.ngay_str}</div>
                  ${s.thoi_gian_vi_pham ? `<div style="color:#b91c1c; font-weight:bold;">${s.thoi_gian_vi_pham}</div>` : (s.created_at ? `<div style="color:#64748b; font-size:8.5pt;">(Lúc ${formatTime(s.created_at)})</div>` : '-')}
                </td>
                <td style="text-align:center; font-size:9pt;">
                  <div>${s.ca_str}</div>
                  <div style="font-weight:bold; color:#1e3a8a;">Phòng ${s.ma_phong}</div>
                </td>
                <td>
                  <div style="font-weight:bold; color:#b91c1c; font-size:9.5pt;">${s.raw}</div>
                </td>
                <td style="font-size:9pt; color:#1e293b;">
                  ${[s.tinh_hinh, s.ghi_chu].filter(Boolean).join(' - ') || 'Nhắc nhở, liên hệ PH răn đe'}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="note-box">
          * Ghi chú: Học sinh có thể ghi nhận mốc thời gian vi phạm cụ thể trong ca trực (nếu có ghi nhận).
          <br />** Kính đề nghị Quý Thầy/Cô Chủ nhiệm phối hợp cùng Ban Giám Thị nhắc nhở, làm việc với học sinh và liên hệ phụ huynh để răn đe, giáo dục.
        </div>

        <div class="sig-section" style="display:flex; justify-content:space-between; align-items:flex-start; margin-top:24px; page-break-inside:avoid;">
          <div class="sig-box" style="width:40%; text-align:center;">
            <div class="sig-date-space" style="height: 18px;"></div>
            <div class="sig-role">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
            <div class="sig-hint">(Ký và ghi rõ họ tên)</div>
            <div class="sig-space" style="height:60px;"></div>
            <div class="sig-name">${user?.fullname?.trim() || user?.username || ''}</div>
          </div>
          <div class="sig-box" style="width:45%; text-align:center;">
            <div class="sig-date">${todayStrFull}</div>
            <div class="sig-role">${data.chuc_vu_ky || 'GIÁM ĐỐC'}</div>
            <div class="sig-hint">(Ký và ghi rõ họ tên)</div>
            <div class="sig-space" style="height:60px;"></div>
            <div class="sig-name">${data.nguoi_phu_trach || 'Vũ Quốc Phong'}</div>
          </div>
        </div>
      </div>
    `).join('');

        const gvcnFileTag = viewMode === 'day'
            ? `Ngay_${formatDateFileTag(data.tu_ngay)}`
            : viewMode === 'week'
                ? `Tuan_${formatDateFileTag(data.tu_ngay)}_den_${formatDateFileTag(data.den_ngay)}`
                : `Thang_${String(selectedMonth).padStart(2, '0')}-${selectedYear}`;
        const printHtml = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Bao_Cao_Hoc_Sinh_Vi_Pham_Ne_Nep_Ban_Tru_Gui_GVCN${targetLop && targetLop !== 'all' ? `_Lop_${toSafeAsciiFilename(targetLop)}` : ''}_${gvcnFileTag}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm 12mm 14mm; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:"Times New Roman",Times,serif; font-size:10pt; color:#000; background:#fff; line-height:1.28; }
    .hdr { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px; }
    .hdr-left { text-align:center; width:48%; }
    .hdr-left .l1 { font-size:9pt; }
    .hdr-left .l2 { font-size:10pt; font-weight:bold; }
    .hdr-left .l3 { font-size:9.5pt; font-style:italic; text-decoration:underline; }
    .hdr-right { text-align:center; width:50%; }
    .hdr-right .l1 { font-size:9.5pt; font-weight:bold; }
    .hdr-right .l2 { font-size:9.5pt; font-weight:bold; }
    .hdr-divider { width:120px; height:1px; background:#000; margin:2px auto 0; }
    .title-box { text-align:center; margin:10px 0 12px; }
    .main-title { font-size:13.5pt; font-weight:bold; text-transform:uppercase; color:#000; letter-spacing:0.5px; }
    .sub-title { font-size:10.5pt; font-style:italic; margin-top:3px; }
    
    table.data-table { width:100%; border-collapse:collapse; border:1px solid #000; font-size:9.5pt; margin-bottom:10px; }
    table.data-table th, table.data-table td { border:1px solid #000; padding:5px 6px; vertical-align:middle; }
    table.data-table th { background:#f5f5f5 !important; text-align:center; font-weight:bold; }
    
    .note-box { font-style:italic; font-size:9.5pt; margin-top:8px; margin-bottom:12px; color:#1e293b; }
    .sig-section { display:flex; justify-content:space-between; align-items:flex-start; margin-top:20px; page-break-inside:avoid; }
    .sig-box { width:42%; text-align:center; }
    .sig-date { font-style:italic; font-size:9.5pt; margin-bottom:4px; }
    .sig-role { font-weight:bold; font-size:10.5pt; text-transform:uppercase; }
    .sig-hint { font-style:italic; font-size:8.5pt; }
    .sig-space { height:60px; }
    .sig-name { font-weight:bold; font-size:10.5pt; }

    .class-page {
      page-break-after: always;
      break-after: page;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .class-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }

    @media screen {
      .class-page {
        padding-bottom: 24px;
        margin-bottom: 28px;
        border-bottom: 2px dashed #94a3b8;
      }
      .class-page:last-child {
        border-bottom: none;
        margin-bottom: 0;
        padding-bottom: 0;
      }
    }

    @media print {
      body { margin: 0; padding: 0; }
      .class-page {
        page-break-after: always !important;
        break-after: page !important;
        border-bottom: none !important;
        margin-bottom: 0 !important;
        padding-bottom: 0 !important;
      }
      .class-page:last-child {
        page-break-after: auto !important;
        break-after: auto !important;
      }
    }
  </style>
</head>
<body>
  ${classPagesHtml}
  <script>window.onload = function() { setTimeout(window.print, 400); };</script>
</body>
</html>`;

        const w = window.open('', '_blank');
        if (!w) {
            showAlert('Trình duyệt đang chặn cửa sổ mới! Vui lòng cho phép popup để xem và in biên bản.', 'warning');
            return;
        }
        w.document.write(printHtml);
        w.document.close();
    };

    // ── 2.2. HÀM XUẤT BIÊN BẢN BÁO CÁO ĐẦY ĐỦ TẤT CẢ CÁC PHÒNG (IN / PDF A4) ──
    const exportDailyReportPdf = () => {
        if (!data.records || data.records.length === 0) {
            showAlert('Chưa có dữ liệu báo cáo để xuất biên bản!', 'warning');
            return;
        }

        const todayDate = new Date();
        const todayStrFull = `TP. Hồ Chí Minh, ngày ${todayDate.getDate()} tháng ${todayDate.getMonth() + 1} năm ${todayDate.getFullYear()}`;

        const titleText = viewMode === 'day'
            ? 'BIÊN BẢN TỔNG HỢP TÌNH HÌNH TRỰC BÁN TRÚ NGÀY'
            : viewMode === 'week'
                ? 'BIÊN BẢN TỔNG HỢP TÌNH HÌNH TRỰC BÁN TRÚ THEO TUẦN'
                : 'BẢNG TỔNG HỢP TÌNH HÌNH TRỰC BÁN TRÚ THEO THÁNG';

        const subTitleText = viewMode === 'day'
            ? `Ngày: <strong>${formatDateVN(data.tu_ngay)}</strong> (Năm học: ${data.nam_hoc || '2026-2027'})`
            : viewMode === 'week'
                ? `Tuần từ ngày <strong>${formatDateVN(data.tu_ngay)}</strong> đến ngày <strong>${formatDateVN(data.den_ngay)}</strong> (Năm học: ${data.nam_hoc || '2026-2027'})`
                : `Tháng <strong>${selectedMonth}/${selectedYear}</strong> (Năm học: ${data.nam_hoc || '2026-2027'})`;

        // Phân loại 3 nhóm ca trực riêng biệt
        const isGiamSat = (r) => r.ca_truc === 2 || String(r.ca_truc).toLowerCase().includes('giám sát') || String(r.ca_truc).toLowerCase().includes('giamsat') || Boolean(r.vsat_thuc_pham) || (r.ghi_chu && r.ghi_chu.includes('VSATTP:'));
        const isCaNgu = (r) => !isGiamSat(r) && (r.ca_truc === 1 || String(r.ca_truc).toLowerCase().includes('ngủ') || String(r.ca_truc).toLowerCase().includes('nghi') || String(r.ca_truc).toLowerCase().includes('nghỉ'));
        const isCaAn = (r) => !isGiamSat(r) && !isCaNgu(r);

        const anRecords = data.records.filter(isCaAn);
        const nguRecords = data.records.filter(isCaNgu);
        const giamSatRecords = data.records.filter(isGiamSat);

        const renderRoomRows = (list) => {
            if (!list || list.length === 0) return '';
            return list.map((r, i) => {
                const soVang = countVang(r);
                const hasViPham = Boolean(r.hs_vi_pham && r.hs_vi_pham.trim());
                const notes = [r.vsat_thuc_pham ? `ATTP: ${r.vsat_thuc_pham}` : '', r.ghi_chu].filter(Boolean).join(' | ');

                return `
        <tr>
          <td style="text-align:center;">${i + 1}</td>
          <td style="text-align:center; font-weight:600;">${formatDateVN(r.ngay)}</td>
          <td style="text-align:center; font-weight:bold; color:#1e3a8a;">Phòng ${r.ma_phong}</td>
          <td style="text-align:center; font-weight:bold; color:#0f172a;">${r.si_so || '—'}</td>
          <td style="font-size:9pt;">
            ${soVang > 0 ? `
              <div style="color:#1e293b; font-style:italic; line-height:1.45;">
                ${(() => {
                    const ds = r.danh_sach_vang || '';
                    const lines = ds.split(/\r?\n|;/).filter(Boolean);
                    if (lines.length > 1) return lines.map(l => l.trim()).join('<br>');
                    return ds.replace(/(\d{2}[A-Za-z]+\d*)/g, '$1<br>').replace(/<br>\s*$/, '').trim();
                })()}
              </div>
            ` : '<span style="color:#16a34a; font-weight:500;">✓ Đủ sĩ số</span>'}
          </td>
          <td style="font-weight:600;">${r.ho_ten_gv || '—'}</td>
          <td style="font-size:9pt; color:#334155;">
            <div>${r.tinh_hinh && r.tinh_hinh.trim() ? r.tinh_hinh : 'Tốt, trật tự'}</div>
            ${hasViPham ? `<div style="color:#b91c1c; font-weight:600; margin-top:3px; font-size:8.5pt;">⚠ Vi phạm: ${r.hs_vi_pham}</div>` : ''}
          </td>
          <td style="font-size:8.5pt; color:#475569;">
            ${notes ? notes : '<span style="color:#94a3b8; font-style:italic;">—</span>'}
          </td>
        </tr>`;
            }).join('');
        };

        const renderGiamSatRows = (list) => {
            if (!list || list.length === 0) return '';
            return list.map((r, i) => `
        <tr>
          <td style="text-align:center;">${i + 1}</td>
          <td style="text-align:center; font-weight:600;">${formatDateVN(r.ngay)}</td>
          <td style="font-weight:600; color:#0f766e;">${r.ho_ten_gv || '—'}</td>
          <td style="text-align:center; font-weight:bold;">${r.ma_phong || 'Toàn trường'}</td>
          <td style="font-weight:600; color:#0f766e;">${r.vsat_thuc_pham || 'Đạt tiêu chuẩn, lưu mẫu đúng quy định'}</td>
          <td style="font-size:8.5pt; color:#334155;">${r.tinh_hinh || 'Bình thường'}</td>
        </tr>`).join('');
        };

        // Khối phòng chưa nộp (nếu xem theo ngày)
        let pendingRoomsHtml = '';
        if (viewMode === 'day' && (data.phongChuaBaoCaoAn?.length > 0 || data.phongChuaBaoCaoNgu?.length > 0 || data.giamSatChuaBaoCao?.length > 0)) {
            const parts = [];
            if (data.phongChuaBaoCaoAn?.length > 0) parts.push(`Ca Ăn (${data.phongChuaBaoCaoAn.join(', ')})`);
            if (data.phongChuaBaoCaoNgu?.length > 0) parts.push(`Ca Nghỉ (${data.phongChuaBaoCaoNgu.join(', ')})`);
            if (data.giamSatChuaBaoCao?.length > 0) parts.push(`Giám sát chưa nộp (${data.giamSatChuaBaoCao.join(', ')})`);
            pendingRoomsHtml = `
        <div style="font-size:9pt; font-style:italic; margin-top:4px; color:#b91c1c;">
          * Lưu ý chưa gửi báo cáo: ${parts.join(' | ')}
        </div>
      `;
        }

        const dailyFileTag = viewMode === 'day'
            ? `Ngay_${formatDateFileTag(data.tu_ngay)}`
            : viewMode === 'week'
                ? `Tuan_${formatDateFileTag(data.tu_ngay)}_den_${formatDateFileTag(data.den_ngay)}`
                : `Thang_${String(selectedMonth).padStart(2, '0')}-${selectedYear}`;
        const printHtml = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Bien_Ban_Tong_Hop_Tinh_Hinh_Truc_Ban_Tru_${dailyFileTag}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm 12mm 10mm 12mm; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:"Times New Roman",Times,serif; font-size:10pt; color:#000; background:#fff; line-height:1.25; }
    .hdr { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:12px; }
    .hdr-left { text-align:center; width:48%; }
    .hdr-left .l1 { font-size:9pt; }
    .hdr-left .l2 { font-size:10pt; font-weight:bold; }
    .hdr-left .l3 { font-size:9.5pt; font-style:italic; text-decoration:underline; }
    .hdr-right { text-align:center; width:50%; }
    .hdr-right .l1 { font-size:9.5pt; font-weight:bold; }
    .hdr-right .l2 { font-size:9.5pt; font-weight:bold; }
    .hdr-divider { width:130px; height:1px; background:#000; margin:2px auto 0; }
    .title-box { text-align:center; margin:10px 0 14px; }
    .main-title { font-size:14pt; font-weight:bold; text-transform:uppercase; letter-spacing:0.5px; }
    .sub-title { font-size:11pt; font-style:italic; margin-top:3px; color:#1e293b; }

    table.data-table { width:100%; border-collapse:collapse; border:1.5px solid #000; margin-bottom:14px; font-size:9.5pt; }
    table.data-table th, table.data-table td { border:1px solid #000; padding:5px 6px; vertical-align:middle; }
    table.data-table th { background:#f5f5f5 !important; text-align:center; font-weight:bold; }
    
    .sec-header { font-weight:bold; font-size:10pt; text-transform:uppercase; margin-top:10px; margin-bottom:5px; }
    .sig-section { display:flex; justify-content:space-between; margin-top:20px; page-break-inside:avoid; break-inside:avoid; }
    .sig-box { width:45%; text-align:center; }
    .sig-date { font-style:italic; font-size:10pt; margin-bottom:4px; }
    .sig-role { font-weight:bold; font-size:11pt; text-transform:uppercase; }
    .sig-hint { font-style:italic; font-size:9pt; }
    .sig-space { height:60px; }
    .sig-name { font-weight:bold; font-size:11pt; }
  </style>
</head>
<body>
  <div class="hdr">
    <div class="hdr-left">
      <div class="l1">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH</div>
      <div class="l2">${data.ten_truong ? (data.ten_truong.includes('TRƯỜNG') || data.ten_truong.includes('TRUNG TÂM') ? data.ten_truong : `TRƯỜNG THPT ${data.ten_truong}`) : 'TRƯỜNG THPT LÊ THI HỒNG GẤM'}</div>
      <div class="l3">Bộ phận Quản lý Bán trú</div>
    </div>
    <div class="hdr-right">
      <div class="l1">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
      <div class="l2">Độc lập – Tự do – Hạnh phúc</div>
      <div class="hdr-divider"></div>
    </div>
  </div>

  <div class="title-box">
    <h1 class="main-title">${titleText}</h1>
    <div class="sub-title">${subTitleText}</div>
  </div>

  ${pendingRoomsHtml}

  <!-- PHẦN 1: CA TRỰC ĂN -->
  <div class="sec-header" style="color:#b45309;">1. BẢNG CHI TIẾT CA TRỰC ĂN (${anRecords.length} phòng):</div>
  ${anRecords.length > 0 ? `
  <table class="data-table">
    <thead>
      <tr>
        <th style="width:35px;">STT</th>
        <th style="width:85px;">Ngày trực</th>
        <th style="width:75px;">Phòng ăn</th>
        <th style="width:65px;">Sĩ số</th>
        <th style="width:145px;">Học sinh vắng</th>
        <th style="width:130px;">Giáo viên trực</th>
        <th>Tình hình nề nếp chung</th>
        <th style="width:120px;">Ghi chú / Kiến nghị</th>
      </tr>
    </thead>
    <tbody>
      ${renderRoomRows(anRecords, 'Ăn')}
    </tbody>
  </table>
  ` : `<div style="font-style:italic; font-size:9pt; color:#64748b; margin-bottom:10px;">(Chưa có dữ liệu ca trực ăn)</div>`}

  <!-- PHẦN 2: CA TRỰC NGỦ -->
  <div class="sec-header" style="color:#6d28d9;">2. BẢNG CHI TIẾT CA TRỰC NGỦ (${nguRecords.length} phòng):</div>
  ${nguRecords.length > 0 ? `
  <table class="data-table">
    <thead>
      <tr>
        <th style="width:35px;">STT</th>
        <th style="width:85px;">Ngày trực</th>
        <th style="width:75px;">Phòng ngủ</th>
        <th style="width:65px;">Sĩ số</th>
        <th style="width:145px;">Học sinh vắng</th>
        <th style="width:130px;">Giáo viên trực</th>
        <th>Tình hình nề nếp chung</th>
        <th style="width:120px;">Ghi chú / Kiến nghị</th>
      </tr>
    </thead>
    <tbody>
      ${renderRoomRows(nguRecords, 'Ngủ')}
    </tbody>
  </table>
  ` : `<div style="font-style:italic; font-size:9pt; color:#64748b; margin-bottom:10px;">(Chưa có dữ liệu ca trực ngủ)</div>`}

  <!-- PHẦN 3: GIÁM SÁT BÁN TRÚ -->
  <div class="sec-header" style="color:#0f766e;">3. BẢNG CHI TIẾT GIÁM SÁT BÁN TRÚ & VỆ SINH ATTP (${giamSatRecords.length} lượt):</div>
  ${giamSatRecords.length > 0 ? `
  <table class="data-table">
    <thead>
      <tr>
        <th style="width:35px;">STT</th>
        <th style="width:90px;">Ngày trực</th>
        <th style="width:160px;">Cán bộ giám sát</th>
        <th style="width:85px;">Khu vực quan sát</th>
        <th>Ghi nhận Vệ sinh ATTP &amp; Bếp ăn</th>
        <th style="width:160px;">Tình hình chung</th>
      </tr>
    </thead>
    <tbody>
      ${renderGiamSatRows(giamSatRecords)}
    </tbody>
  </table>
  ` : `<div style="font-style:italic; font-size:9pt; color:#64748b; margin-bottom:10px;">(Chưa có dữ liệu ca giám sát bán trú)</div>`}

  <div class="sig-section" style="display:flex; justify-content:space-between; align-items:flex-start; margin-top:24px; page-break-inside:avoid;">
    <div class="sig-box" style="width:40%; text-align:center;">
      <div class="sig-date-space" style="height: 18px;"></div>
      <div class="sig-role">${(user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG'}</div>
      <div class="sig-hint">(Ký và ghi rõ họ tên)</div>
      <div class="sig-space" style="height:65px;"></div>
      <div class="sig-name">${user?.fullname?.trim() || user?.username || ''}</div>
    </div>
    <div class="sig-box" style="width:45%; text-align:center;">
      <div class="sig-date">${todayStrFull}</div>
      <div class="sig-role">${data.chuc_vu_ky || 'GIÁM ĐỐC'}</div>
      <div class="sig-hint">(Ký và ghi rõ họ tên)</div>
      <div class="sig-space" style="height:65px;"></div>
      <div class="sig-name">${data.nguoi_phu_trach || 'Vũ Quốc Phong'}</div>
    </div>
  </div>

  <script>window.onload = function() { setTimeout(window.print, 400); };</script>
</body>
</html>`;

        const w = window.open('', '_blank');
        if (!w) {
            showAlert('Trình duyệt đang chặn cửa sổ mới! Vui lòng cho phép popup để xem và in biên bản.', 'warning');
            return;
        }
        w.document.write(printHtml);
        w.document.close();
    };

    // ── 3. HÀM XUẤT BẢNG TÍNH EXCEL (.XLSX CHUẨN MICROSOFT EXCEL) ──
    const exportExcelDaily = () => {
        if (!data.records || data.records.length === 0) {
            showAlert('Chưa có dữ liệu để xuất Excel!', 'warning');
            return;
        }

        try {
            const wb = XLSX.utils.book_new();

            const tenTruongExcel = data.ten_truong
                ? (data.ten_truong.includes('TRƯỜNG') || data.ten_truong.includes('TRUNG TÂM') ? data.ten_truong : `TRƯỜNG THPT ${data.ten_truong}`)
                : 'TRƯỜNG THPT LÊ THỊ HỒNG GẤM';
            // Sheet 1: Danh sách chi tiết các ca trực
            const headerRows = [
                [`${tenTruongExcel} - BỘ PHẬN QUẢN LÝ BÁN TRÚ`],
                [`BÁO CÁO CA TRỰC BÁN TRÚ (${viewMode === 'day' ? `Ngày ${formatDateVN(data.tu_ngay)}` : viewMode === 'week' ? `Tuần từ ${formatDateVN(data.tu_ngay)} đến ${formatDateVN(data.den_ngay)}` : `Tháng ${selectedMonth}/${selectedYear}`})`],
                [`Tổng số lượt trực: ${data.records.length} lượt | Ca Ăn: ${data.stats?.caAnCount || 0} | Ca Nghỉ: ${data.stats?.caNguCount || 0} | HS Vi phạm: ${data.stats?.coViPhamCount || 0} phòng`],
                [],
                [
                    'STT',
                    'Ngày trực',
                    'Giờ gửi',
                    'Ca trực',
                    'Mã phòng',
                    'Sỉ số',
                    'Giáo viên trực',
                    'Học sinh bất thường / Quậy phá / Sự cố',
                    'Tình hình nề nếp chung',
                    'Ghi chú đề xuất CSVC'
                ]
            ];

            const dataRows = data.records.map((r, i) => [
                i + 1,
                formatDateVN(r.ngay),
                formatTime(r.created_at),
                r.ca_truc === 0 ? 'Ăn trưa' : 'Nghỉ trưa',
                r.ma_phong,
                r.si_so || '',
                r.ho_ten_gv,
                r.hs_vi_pham || 'Bình thường, trật tự',
                r.tinh_hinh || 'Bình thường',
                r.ghi_chu || ''
            ]);

            const aoaAll = [...headerRows, ...dataRows];
            const wsAll = XLSX.utils.aoa_to_sheet(aoaAll);

            // Định dạng độ rộng cột (Column widths)
            wsAll['!cols'] = [
                { wch: 6 },  // STT
                { wch: 14 }, // Ngày trực
                { wch: 10 }, // Giờ gửi
                { wch: 12 }, // Ca trực
                { wch: 12 }, // Mã phòng
                { wch: 10 }, // Sỉ số
                { wch: 26 }, // Giáo viên trực
                { wch: 45 }, // Học sinh bất thường
                { wch: 25 }, // Tình hình nề nếp
                { wch: 30 }, // Ghi chú CSVC
            ];

            XLSX.utils.book_append_sheet(wb, wsAll, 'Chi_Tiet_Bao_Cao');

            // Sheet 2: Danh sách các trường hợp vi phạm chi tiết từng học sinh (Báo cáo BGH)
            if (allParsedViolations.length > 0) {
                const vpHeader = [
                    ['DANH SÁCH HỌC SINH VI PHẠM NỀ NẾP BÁN TRÚ (BÁO CÁO BAN GIÁM HIỆU)'],
                    [`Thời gian: ${viewMode === 'day' ? `Ngày ${formatDateVN(data.tu_ngay)}` : `Từ ${formatDateVN(data.tu_ngay)} đến ${formatDateVN(data.den_ngay)}`} | Tổng số học sinh vi phạm: ${allParsedViolations.length} lượt`],
                    [],
                    ['STT', 'Lớp', 'Ngày trực', 'Thời gian vi phạm', 'Ca trực', 'Phòng', 'Chi tiết Học sinh & Hành vi vi phạm cụ thể', 'Ghi chú / Kiến nghị xử lý']
                ];
                const vpRows = allParsedViolations.map((v, i) => [
                    i + 1,
                    v.lop,
                    v.ngay_str,
                    v.thoi_gian_vi_pham || (v.created_at ? `Lúc ${formatTime(v.created_at)}` : ''),
                    v.ca_str,
                    v.ma_phong,
                    v.raw,
                    [v.tinh_hinh, v.ghi_chu].filter(Boolean).join(' - ') || 'Cần GVCN & Giám thị nhắc nhở'
                ]);
                const wsVP = XLSX.utils.aoa_to_sheet([...vpHeader, ...vpRows]);
                wsVP['!cols'] = [
                    { wch: 6 },
                    { wch: 12 },
                    { wch: 14 },
                    { wch: 18 },
                    { wch: 12 },
                    { wch: 10 },
                    { wch: 50 },
                    { wch: 35 }
                ];
                XLSX.utils.book_append_sheet(wb, wsVP, 'HS_Vi_Pham');

                // Sheet 3: Danh sách gom theo Lớp để gửi Giáo viên Chủ nhiệm
                const lopHeader = [
                    ['DANH SÁCH HỌC SINH VI PHẠM NỀ NẾP BÁN TRÚ - PHÂN THEO TỪNG LỚP'],
                    [`Thời gian: ${viewMode === 'day' ? `Ngày ${formatDateVN(data.tu_ngay)}` : `Từ ${formatDateVN(data.tu_ngay)} đến ${formatDateVN(data.den_ngay)}`}`],
                    [],
                    ['Lớp', 'STT', 'Họ tên & Chi tiết vi phạm', 'Thời gian vi phạm', 'Ngày trực', 'Ca trực', 'Phòng', 'Kiến nghị GVCN phối hợp']
                ];
                const lopRows = [];
                Object.entries(violationsByClass).forEach(([lopName, students]) => {
                    students.forEach((s, idx) => {
                        lopRows.push([
                            lopName,
                            idx + 1,
                            s.raw,
                            s.thoi_gian_vi_pham || (s.created_at ? `Lúc ${formatTime(s.created_at)}` : ''),
                            s.ngay_str,
                            s.ca_str,
                            s.ma_phong,
                            [s.tinh_hinh, s.ghi_chu].filter(Boolean).join(' - ') || 'Nhắc nhở, răn đe học sinh'
                        ]);
                    });
                });
                const wsLop = XLSX.utils.aoa_to_sheet([...lopHeader, ...lopRows]);
                wsLop['!cols'] = [
                    { wch: 12 },
                    { wch: 6 },
                    { wch: 50 },
                    { wch: 18 },
                    { wch: 14 },
                    { wch: 12 },
                    { wch: 10 },
                    { wch: 35 }
                ];
                XLSX.utils.book_append_sheet(wb, wsLop, 'Theo_Lop_Gui_GVCN');
            }

            // Tên file chuẩn .xlsx (không dấu)
            const excelTag = viewMode === 'day'
                ? `Ngay_${formatDateFileTag(data.tu_ngay)}`
                : viewMode === 'week'
                    ? `Tuan_${formatDateFileTag(data.tu_ngay)}_den_${formatDateFileTag(data.den_ngay)}`
                    : `Thang_${String(selectedMonth).padStart(2, '0')}-${selectedYear}`;
            const fileName = `Bao_Cao_Tong_Hop_Tinh_Hinh_Truc_Ban_Tru_${excelTag}.xlsx`;
            XLSX.writeFile(wb, fileName);
            showAlert(`Đã tải xuống file Excel chuẩn (.xlsx) thành công: ${fileName}!`, 'success');
        } catch (err) {
            console.error('Lỗi xuất Excel:', err);
            showAlert('Không thể xuất file Excel: ' + err.message, 'danger');
        }
    };

    // Code mẫu Apps Script chuẩn mới nhất có Danh sách HS vắng
    const sampleScript = `/**
 * =========================================================================================
 * GOOGLE APPS SCRIPT - BÁO CÁO CA TRỰC BÁN TRÚ THPT LÊ THI HỒNG GẤM (CHUẨN CÓ HS VẮNG)
 * Hỗ trợ Form 3 phần (Trực ăn, Trực ngủ & Giám sát) kèm cột "Danh sách HS vắng"
 * Dán code này vào Google Trang tính hoặc Google Form -> Tiện ích mở rộng -> Apps Script
 * =========================================================================================
 */
const WEBHOOK_URL = "\${window.location.origin.includes('localhost') ? 'https://lthg-bantru.vercel.app' : window.location.origin}/api/webhook/google-form-baocao";
const WEBHOOK_SECRET = "bantru-lthg-secret-key-2025";

/**
 * -----------------------------------------------------------------------------------------
 * 🚀 CÁCH 1: DÀNH CHO GOOGLE SHEETS (Khuyên dùng khi mở Apps Script từ Google Trang tính)
 * Tạo Trigger (Trình kích hoạt):
 *   - Chọn hàm chạy: onSheetSubmit
 *   - Nguồn sự kiện: Từ bảng tính (From spreadsheet)
 *   - Loại sự kiện: Khi gửi biểu mẫu (On form submit)
 * -----------------------------------------------------------------------------------------
 */
function onSheetSubmit(e) {
  try {
    const row = e.values || [];
    if (!row || row.length === 0) {
      Logger.log("Không có dữ liệu dòng!");
      return;
    }

    // Thứ tự các cột chuẩn mới nhất (có cột Danh sách HS vắng):
    // [0] Dấu thời gian | [1] Ca trực
    // [Giám sát] [2] Họ tên | [3] Vị trí/Phòng | [4] Tình hình nề nếp | [5] Vệ sinh an toàn thực phẩm
    // [Ca ăn]    [6] Họ tên GV | [7] Phòng ăn | [8] Tình hình | [9] Sĩ số | [10] Danh sách HS vắng | [11] Ghi chú
    // [Ca ngủ]   [12] Họ tên GV | [13] Phòng ngủ | [14] Tình hình | [15] Sĩ số | [16] Danh sách HS vắng | [17] HS vi phạm | [18] Ghi chú
    const timestamp = row[0] || new Date();
    const ca_truc_raw = String(row[1] || "").toLowerCase().trim();

    let ca_truc = "Trực ăn";
    let ho_ten_gv = "";
    let ma_phong = "";
    let si_so = "";
    let tinh_hinh = "Tốt";
    let danh_sach_vang = "";
    let so_hs_vang = 0;
    let hs_vi_pham = "";
    let ghi_chu = "";
    let vsat_thuc_pham = "";

    // Nhận diện cấu trúc 18 cột mới (có danh sách HS vắng)
    const isNew18Col = row.length >= 18 || Boolean(row[13]) || (Boolean(row[6]) && Boolean(row[10]) && Boolean(row[11]));
    const isOld17Col = !isNew18Col && (row.length >= 17 || Boolean(row[12]) || Boolean(row[11]));

    // 1. Nhánh Giám sát
    if (ca_truc_raw.includes("giám sát") || ca_truc_raw.includes("gám sát") || ca_truc_raw.includes("giamsat") || (Boolean(row[2]) && !row[6] && !row[11] && !row[12])) {
      ca_truc = "Giám sát";
      ho_ten_gv = row[2] || "";
      ma_phong = row[3] || "GIÁM SÁT";
      tinh_hinh = row[4] || "Tốt";
      vsat_thuc_pham = row[5] || "";
      ghi_chu = row[5] ? ("VSATTP: " + row[5]) : "";
    } 
    // 2. Nhánh Ca ngủ
    else if (ca_truc_raw.includes("ngủ") || ca_truc_raw.includes("nghi") || ca_truc_raw.includes("nghỉ") || Boolean(row[12])) {
      ca_truc = "Trực ngủ";
      if (isNew18Col) {
        ho_ten_gv = row[12] || "";
        ma_phong = row[13] || "";
        
        // Tự động nhận diện nếu cột Sĩ số và Tình hình bị đổi chỗ
        const valA = String(row[14] || "").trim();
        const valB = String(row[15] || "").trim();
        const isNumA = /^(\\d+[\\s\\/\\-]*\\d*|\\d+)$/.test(valA);
        const isNumB = /^(\\d+[\\s\\/\\-]*\\d*|\\d+)$/.test(valB);
        si_so = isNumB ? valB : (isNumA ? valA : valB);
        tinh_hinh = isNumB ? (valA || "Tốt") : (isNumA ? (valB || "Tốt") : (valA || "Tốt"));

        danh_sach_vang = row[16] || "";
        hs_vi_pham = row[17] || "";
        ghi_chu = row[18] || "";
      } else {
        ho_ten_gv = row[11] || "";
        ma_phong = row[12] || "";
        si_so = row[13] || "";
        tinh_hinh = row[14] || "Tốt";
        hs_vi_pham = row[15] || "";
        ghi_chu = row[16] || "";
      }
    } 
    // 3. Nhánh Ca ăn
    else {
      ca_truc = "Trực ăn";
      ho_ten_gv = row[6] || "";
      ma_phong = row[7] || "";

      if (isNew18Col) {
        // Tự động nhận diện nếu cột Sĩ số và Tình hình bị đổi chỗ
        const valA = String(row[8] || "").trim();
        const valB = String(row[9] || "").trim();
        const isNumA = /^(\\d+[\\s\\/\\-]*\\d*|\\d+)$/.test(valA);
        const isNumB = /^(\\d+[\\s\\/\\-]*\\d*|\\d+)$/.test(valB);
        si_so = isNumB ? valB : (isNumA ? valA : valB);
        tinh_hinh = isNumB ? (valA || "Tốt") : (isNumA ? (valB || "Tốt") : (valA || "Tốt"));

        danh_sach_vang = row[10] || "";
        ghi_chu = row[11] || "";
      } else {
        tinh_hinh = row[8] || "Tốt";
        si_so = row[9] || "";
        ghi_chu = row[10] || "";
      }
    }

    // Tự động đếm số học sinh vắng từ danh sách
    if (danh_sach_vang) {
      const lines = String(danh_sach_vang)
        .split(/\\r?\\n|;/)
        .map(function(s) { return s.trim(); })
        .filter(function(s) { 
          const lower = s.toLowerCase();
          return s.length > 0 && !lower.startsWith("không") && !lower.startsWith("ko") && !lower.startsWith("đủ") && lower !== "0"; 
        });
      so_hs_vang = lines.length;
    }

    const payload = {
      token: WEBHOOK_SECRET,
      thoi_gian_nop: timestamp,
      ca_truc: ca_truc,
      ho_ten_gv: ho_ten_gv,
      ma_phong: ma_phong,
      si_so: si_so,
      tinh_hinh: tinh_hinh,
      danh_sach_vang: danh_sach_vang,
      so_hs_vang: so_hs_vang,
      hs_vi_pham: hs_vi_pham,
      ghi_chu: ghi_chu,
      vsat_thuc_pham: vsat_thuc_pham,
      raw_data: row,
      nguon: "google_sheet"
    };

    const res = UrlFetchApp.fetch(WEBHOOK_URL, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });

    Logger.log("Kết quả gửi Sheet: " + res.getResponseCode() + " - " + res.getContentText());
  } catch (err) {
    Logger.log("Lỗi gửi dữ liệu Sheets: " + err.toString());
  }
}

/**
 * -----------------------------------------------------------------------------------------
 * 🚀 CÁCH 2: DÀNH CHO GOOGLE FORM (Nếu bạn mở Apps Script trực tiếp từ Google Form)
 * Tạo Trigger (Trình kích hoạt):
 *   - Chọn hàm chạy: onFormSubmit
 *   - Nguồn sự kiện: Từ biểu mẫu (From form)
 *   - Loại sự kiện: Khi gửi biểu mẫu (On form submit)
 * -----------------------------------------------------------------------------------------
 */
function onFormSubmit(e) {
  if (!e || !e.response) {
    Logger.log("⚠️ Hàm này chạy tự động khi có người gửi Form.");
    return;
  }

  try {
    const timestamp = e.response.getTimestamp();
    let thoi_gian_nop = Utilities.formatDate(timestamp, "Asia/Ho_Chi_Minh", "yyyy-MM-dd'T'HH:mm:ss") + "+07:00";

    const itemResponses = e.response.getItemResponses();
    let ca_truc = "";
    let ma_phong = "", ho_ten_gv = "";
    let si_so = "";
    let danh_sach_vang = "";
    let so_hs_vang = 0;
    let hs_vi_pham = "";
    let tinh_hinh = "Tốt", ghi_chu = "";
    let vsat_thuc_pham = "";

    for (let i = 0; i < itemResponses.length; i++) {
      const title = itemResponses[i].getItem().getTitle().toLowerCase().trim();
      const answer = String(itemResponses[i].getResponse() || "").trim();
      if (!answer) continue;

      if (title.includes("ca trực") || title === "ca") {
        ca_truc = answer;
      } else if (title.includes("giáo viên") || title.includes("họ và tên") || title.includes("họ tên") || title.includes("tên gv")) {
        ho_ten_gv = answer;
      } else if (title.includes("phòng") || title.includes("phong")) {
        ma_phong = answer;
      } else if (title.includes("vắng") || title.includes("vang") || title.includes("danh sách hs vắng") || title.includes("học sinh vắng")) {
        danh_sach_vang = answer;
      } else if (title.includes("sỉ số") || title.includes("sĩ số") || title.includes("số lượng") || title.includes("số hs")) {
        si_so = answer;
      } else if (title.includes("vi phạm") || title.includes("bất thường") || title.includes("quậy") || title.includes("mất trật tự") || title.includes("sự cố")) {
        hs_vi_pham = answer;
      } else if (title.includes("vệ sinh") || title.includes("thực phẩm") || title.includes("an toàn thực phẩm") || title.includes("vsattp")) {
        vsat_thuc_pham = answer;
      } else if (title.includes("tình hình") || title.includes("nề nếp") || title.includes("nền nếp") || title.includes("trật tự")) {
        tinh_hinh = answer;
      } else if (title.includes("ghi chú") || title.includes("góp ý") || title.includes("đề xuất") || title.includes("phản ánh")) {
        ghi_chu = answer;
      }
    }

    const caLower = String(ca_truc).toLowerCase();
    const isGiamSat = caLower.includes("giám sát") || caLower.includes("gám sát") || caLower.includes("giamsat") || Boolean(vsat_thuc_pham);
    if (isGiamSat) {
      ca_truc = "Giám sát";
      if (!ma_phong) ma_phong = "GIÁM SÁT";
    } else if (caLower.includes("ngủ") || caLower.includes("nghi") || caLower.includes("nghỉ")) {
      ca_truc = "Trực ngủ";
    } else {
      ca_truc = "Trực ăn";
    }

    if (danh_sach_vang) {
      const lines = String(danh_sach_vang)
        .split(/\\r?\\n|;/)
        .map(function(s) { return s.trim(); })
        .filter(function(s) { 
          const lower = s.toLowerCase();
          return s.length > 0 && !lower.startsWith("không") && !lower.startsWith("ko") && !lower.startsWith("đủ") && lower !== "0"; 
        });
      so_hs_vang = lines.length;
    }

    const payload = {
      token: WEBHOOK_SECRET,
      thoi_gian_nop: thoi_gian_nop,
      ca_truc: ca_truc,
      ma_phong: ma_phong,
      ho_ten_gv: ho_ten_gv,
      si_so: si_so,
      tinh_hinh: tinh_hinh,
      danh_sach_vang: danh_sach_vang,
      so_hs_vang: so_hs_vang,
      hs_vi_pham: hs_vi_pham,
      ghi_chu: ghi_chu,
      vsat_thuc_pham: vsat_thuc_pham,
      nguon: "google_form"
    };

    const res = UrlFetchApp.fetch(WEBHOOK_URL, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });

    Logger.log("Kết quả gửi Form: " + res.getResponseCode() + " - " + res.getContentText());
  } catch (err) {
    Logger.log("Lỗi Form: " + err.toString());
  }
}

/**
 * -----------------------------------------------------------------------------------------
 * ⚡ HÀM TEST (CHẠY THỬ): Bấm nút 'Chạy' (Run) hàm này để test gửi dòng cuối cùng trong Sheet
 * -----------------------------------------------------------------------------------------
 */
function testSendLatestSheetRow() {
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      Logger.log("Chưa có dòng dữ liệu nào trong Sheet để test!");
      return;
    }
    const rowValues = sheet.getRange(lastRow, 1, 1, sheet.getLastColumn()).getValues()[0];
    Logger.log("Đang test dòng " + lastRow + ": " + JSON.stringify(rowValues));
    onSheetSubmit({ values: rowValues });
  } catch (err) {
    Logger.log("Lỗi test Sheet: " + err.toString());
  }
}`;

    const handleCopy = () => {
        navigator.clipboard.writeText(sampleScript);
        setCopySuccess(true);
        setTimeout(() => setCopySuccess(false), 2500);
    };

    // Chỉ Admin, Giám đốc / Hiệu trưởng (quản lý) và Học vụ mới được xem Báo cáo Google Form
    const isAllowedUser = user && (user.is_admin || user.is_superuser || user.is_quan_ly || user.is_hoc_vu || user.position?.toLowerCase().includes('giám đốc') || user.position?.toLowerCase().includes('hiệu trưởng'));
    if (user && !isAllowedUser) {
        return <Navigate to="/" replace />;
    }

    return (
        <div className="bctruc-container">
            {AlertUI}

            {/* Header */}
            <div className="bctruc-header">
                <div className="bctruc-title-group">
                    <div className="bctruc-title-icon">
                        <i className="fas fa-clipboard-check"></i>
                    </div>
                    <div className="bctruc-title-text">
                        <h1 className="bctruc-title">
                            Báo cáo ca trực Giáo viên
                            <span className="bctruc-live-badge">
                                <span className="bctruc-live-dot"></span>
                                Trực tuyến thời gian thực
                            </span>
                        </h1>
                        <div className="bctruc-subtitle">
                            Theo dõi tiến độ nộp báo cáo, nề nếp phòng ăn &amp; phòng ngủ theo thời gian thực
                        </div>
                    </div>
                </div>

                {/* CÁC NÚT HÀNH ĐỘNG TỔNG HỢP & XUẤT */}
                <div className="bctruc-actions">
                    <button
                        className="bctruc-btn bctruc-btn-danger"
                        onClick={exportLeaderReportPdf}
                        title="Xuất biên bản báo cáo gửi Ban Giám Hiệu (Khổ giấy đứng A4)"
                    >
                        <i className="fas fa-file-invoice"></i>
                        <span>Biên bản BGH</span>
                    </button>

                    <button
                        className="bctruc-btn bctruc-btn-warning"
                        onClick={exportGvcnReportPdf}
                        title="Xuất danh sách học sinh vi phạm phân theo từng Lớp gửi Giáo viên Chủ nhiệm (Khổ giấy đứng A4)"
                    >
                        <i className="fas fa-chalkboard-teacher"></i>
                        <span>Báo cáo GVCN (Lớp)</span>
                    </button>

                    <button
                        className="bctruc-btn bctruc-btn-outline"
                        onClick={exportDailyReportPdf}
                        title="Xuất biên bản báo cáo trực bán trú đầy đủ tất cả các phòng theo chuẩn văn bản A4"
                    >
                        <i className="fas fa-print"></i>
                        <span>In ca trực</span>
                    </button>

                    <button
                        className="bctruc-btn bctruc-btn-excel"
                        onClick={exportExcelDaily}
                        title="Tải bảng tính Excel chi tiết báo cáo"
                    >
                        <i className="fas fa-file-excel"></i>
                        <span>Xuất Excel</span>
                    </button>

                    {isSuperAdmin && data.records?.length > 0 && (
                        <button
                            className="bctruc-btn bctruc-btn-danger-ghost"
                            onClick={handleClearRange}
                            title="Xóa toàn bộ dữ liệu báo cáo sau khi đã xuất báo cáo (Chỉ Super Admin)"
                        >
                            <i className="fas fa-trash-alt"></i>
                            <span>Xóa dữ liệu</span>
                        </button>
                    )}
                </div>
            </div>

            {/* ── BỘ ĐIỀU HƯỚNG THỜI GIAN: NGÀY / TUẦN / THÁNG ── */}
            <div className="bctruc-toolbar">
                {/* Switch Chế độ: Ngày / Tuần / Tháng */}
                <div className="bctruc-view-switch">
                    <button
                        className={`bctruc-view-btn ${viewMode === 'day' ? 'active' : ''}`}
                        onClick={() => setViewMode('day')}
                    >
                        <i className="fas fa-calendar-day"></i> Ngày
                    </button>
                    <button
                        className={`bctruc-view-btn ${viewMode === 'week' ? 'active' : ''}`}
                        onClick={() => setViewMode('week')}
                    >
                        <i className="fas fa-calendar-week"></i> Tuần
                    </button>
                    <button
                        className={`bctruc-view-btn ${viewMode === 'month' ? 'active' : ''}`}
                        onClick={() => setViewMode('month')}
                    >
                        <i className="fas fa-calendar-alt"></i> Tháng
                    </button>
                </div>

                {/* Bộ chọn chi tiết theo từng chế độ */}
                <div className="bctruc-toolbar-controls">
                    {/* CHẾ ĐỘ NGÀY */}
                    {viewMode === 'day' && (
                        <>
                            <button className="bctruc-nav-arrow" onClick={() => changeDateBy(-1)} title="Ngày trước">
                                <i className="fas fa-chevron-left"></i>
                            </button>
                            <input
                                type="date"
                                className="bctruc-date-input"
                                style={{ width: 145 }}
                                value={selectedDate}
                                max={todayStr}
                                onChange={(e) => {
                                    if (e.target.value > todayStr) {
                                        showAlert('Chỉ thao tác với ngày hiện tại và ngày quá khứ. Không thể chọn ngày chưa đến.', 'warning');
                                        return;
                                    }
                                    setSelectedDate(e.target.value);
                                }}
                            />
                            <button
                                className="bctruc-nav-arrow"
                                onClick={() => changeDateBy(1)}
                                title={selectedDate >= todayStr ? 'Không thể thao tác với ngày chưa đến' : 'Ngày sau'}
                                disabled={selectedDate >= todayStr}
                                style={selectedDate >= todayStr ? { opacity: 0.35, cursor: 'not-allowed' } : {}}
                            >
                                <i className="fas fa-chevron-right"></i>
                            </button>
                            <button
                                className="bctruc-quick-btn"
                                onClick={() => setSelectedDate(todayStr)}
                            >
                                Hôm nay
                            </button>
                        </>
                    )}

                    {/* CHẾ ĐỘ TUẦN */}
                    {viewMode === 'week' && (
                        <>
                            <button className="bctruc-nav-arrow" onClick={() => changeWeekBy(-1)} title="Tuần trước">
                                <i className="fas fa-chevron-left"></i>
                            </button>
                            <div className="bctruc-week-pill">
                                <i className="far fa-calendar-check"></i>
                                <span>{formatDateVN(weekRange.start)} ➔ {formatDateVN(weekRange.end)}</span>
                            </div>
                            <button className="bctruc-nav-arrow" onClick={() => changeWeekBy(1)} title="Tuần sau">
                                <i className="fas fa-chevron-right"></i>
                            </button>
                            <button
                                className="bctruc-quick-btn"
                                onClick={() => setWeekRange(getWeekRange(todayStr))}
                            >
                                Tuần này
                            </button>
                        </>
                    )}

                    {/* CHẾ ĐỘ THÁNG */}
                    {viewMode === 'month' && (
                        <>
                            <select
                                className="bctruc-select"
                                style={{ width: 115 }}
                                value={selectedMonth}
                                onChange={(e) => setSelectedMonth(parseInt(e.target.value, 10))}
                            >
                                {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                    <option key={m} value={m}>Tháng {m}</option>
                                ))}
                            </select>

                            <select
                                className="bctruc-select"
                                style={{ width: 95 }}
                                value={selectedYear}
                                onChange={(e) => setSelectedYear(parseInt(e.target.value, 10))}
                            >
                                {[2025, 2026, 2027, 2028].map(y => (
                                    <option key={y} value={y}>{y}</option>
                                ))}
                            </select>

                            <button
                                className="bctruc-quick-btn"
                                onClick={() => {
                                    setSelectedMonth(today.getMonth() + 1);
                                    setSelectedYear(today.getFullYear());
                                }}
                            >
                                Tháng này
                            </button>
                        </>
                    )}

                    <div className="bctruc-toolbar-divider"></div>

                    {/* Lọc Ca trực */}
                    <select
                        className="bctruc-select"
                        style={{ width: 140 }}
                        value={caTruc}
                        onChange={(e) => setCaTruc(e.target.value)}
                    >
                        <option value="all">Tất cả ca trực</option>
                        <option value="0">Ca Ăn trưa</option>
                        <option value="1">Ca Nghỉ trưa</option>
                        <option value="2">Ca Giám sát</option>
                    </select>

                    <button
                        className="bctruc-refresh-btn"
                        onClick={() => loadReports()}
                        disabled={loading}
                        title="Làm mới dữ liệu"
                    >
                        <i className={`fas fa-sync-alt ${loading ? 'fa-spin' : ''}`}></i>
                    </button>
                </div>
            </div>

            {/* ── Thanh thống kê nhanh gọn (1 dòng, bấm để lọc) ── */}
            <div className="bctruc-card" style={{ marginBottom: 18, padding: '10px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {/* Tổng báo cáo */}
                    <button
                        className={`bctruc-mini-stat ${activeSection === 'all' ? 'active' : ''}`}
                        onClick={() => setActiveSection('all')}
                        style={{ '--ms-color': '#3b82f6', '--ms-bg': '#eff6ff', '--ms-border': '#bfdbfe' }}
                        title="Xem tất cả"
                    >
                        <i className="fas fa-clipboard-list"></i>
                        <span className="bctruc-mini-stat-val">{data.stats?.total || 0}</span>
                        <span className="bctruc-mini-stat-lbl">báo cáo</span>
                    </button>

                    <span className="bctruc-mini-sep">|</span>

                    {/* Ca Ăn */}
                    <button
                        className={`bctruc-mini-stat ${activeSection === 'ca_an' ? 'active' : ''}`}
                        onClick={() => setActiveSection('ca_an')}
                        style={{ '--ms-color': '#d97706', '--ms-bg': '#fffbeb', '--ms-border': '#fde68a' }}
                        title="Lọc Ca Ăn"
                    >
                        <i className="fas fa-utensils"></i>
                        <span className="bctruc-mini-stat-val">{data.stats?.caAnCount || 0}</span>
                        <span className="bctruc-mini-stat-lbl">
                            Ca Ăn
                            {viewMode === 'day' && data.stats?.totalPhongAn ? <span className="bctruc-mini-stat-sub">/ {data.stats.totalPhongAn}</span> : null}
                        </span>
                    </button>

                    {/* Ca Ngủ */}
                    <button
                        className={`bctruc-mini-stat ${activeSection === 'ca_ngu' ? 'active' : ''}`}
                        onClick={() => setActiveSection('ca_ngu')}
                        style={{ '--ms-color': '#7c3aed', '--ms-bg': '#faf5ff', '--ms-border': '#ddd6fe' }}
                        title="Lọc Ca Ngủ"
                    >
                        <i className="fas fa-bed"></i>
                        <span className="bctruc-mini-stat-val">{data.stats?.caNguCount || 0}</span>
                        <span className="bctruc-mini-stat-lbl">
                            Ca Ngủ
                            {viewMode === 'day' && data.stats?.totalPhongNgu ? <span className="bctruc-mini-stat-sub">/ {data.stats.totalPhongNgu}</span> : null}
                        </span>
                    </button>

                    {/* Giám sát */}
                    <button
                        className={`bctruc-mini-stat ${activeSection === 'giam_sat' ? 'active' : ''}`}
                        onClick={() => setActiveSection('giam_sat')}
                        style={{ '--ms-color': '#0d9488', '--ms-bg': '#f0fdfa', '--ms-border': '#99f6e4' }}
                        title="Lọc Giám sát"
                    >
                        <i className="fas fa-user-shield"></i>
                        <span className="bctruc-mini-stat-val">{data.stats?.giamSatCount || 0}</span>
                        <span className="bctruc-mini-stat-lbl">Giám sát</span>
                    </button>

                    {/* Bảng công GV */}
                    <button
                        className={`bctruc-mini-stat ${activeSection === 'giao_vien' ? 'active' : ''}`}
                        onClick={() => setActiveSection('giao_vien')}
                        style={{ '--ms-color': '#16a34a', '--ms-bg': '#f0fdf4', '--ms-border': '#bbf7d0' }}
                        title="Xem Bảng công GV"
                    >
                        <i className="fas fa-chalkboard-teacher"></i>
                        <span className="bctruc-mini-stat-val">{data.stats?.gvSummary?.length || 0}</span>
                        <span className="bctruc-mini-stat-lbl">GV trực</span>
                    </button>

                    {/* HS Vắng */}
                    <button
                        className={`bctruc-mini-stat ${activeSection === 'hs_vang' ? 'active' : ''} ${totalAbsentCount > 0 ? 'warn' : 'ok'}`}
                        onClick={() => setActiveSection('hs_vang')}
                        style={{
                            '--ms-color': totalAbsentCount > 0 ? '#be123c' : '#16a34a',
                            '--ms-bg': totalAbsentCount > 0 ? '#fff1f2' : '#f0fdf4',
                            '--ms-border': totalAbsentCount > 0 ? '#fecdd3' : '#bbf7d0'
                        }}
                        title="Xem HS Vắng"
                    >
                        <i className={`fas ${totalAbsentCount > 0 ? 'fa-user-times' : 'fa-user-check'}`}></i>
                        <span className="bctruc-mini-stat-val">{totalAbsentCount}</span>
                        <span className="bctruc-mini-stat-lbl">HS vắng</span>
                    </button>
                </div>
            </div>

            {/* TIẾN ĐỘ NỘP BÁO CÁO CÁC PHÒNG & GIÁM SÁT (HIỆN ĐẠI, GỌN GÀNG, TINH TẾ) */}
            {viewMode === 'day' && (() => {
                const totalRoomsAn = 9;
                const totalRoomsNgu = 16;
                const missingAn = data.phongChuaBaoCaoAn?.length || 0;
                const missingNgu = data.phongChuaBaoCaoNgu?.length || 0;
                const missingGS = data.giamSatChuaBaoCao?.length || 0;
                const totalGS = data.tongGiamSatPhanCong || (data.stats?.giamSatCount + missingGS) || 0;

                const totalExpected = totalRoomsAn + totalRoomsNgu + totalGS;
                const missingTotal = missingAn + missingNgu + missingGS;
                const doneAn = Math.max(0, totalRoomsAn - missingAn);
                const doneNgu = Math.max(0, totalRoomsNgu - missingNgu);
                const doneGS = Math.max(0, totalGS - missingGS);
                const doneTotal = doneAn + doneNgu + doneGS;
                const percent = totalExpected > 0 ? Math.min(100, Math.round((doneTotal / totalExpected) * 100)) : 100;

                return (
                    <div className="bctruc-progress-card">
                        <div className="bctruc-progress-main">
                            <div className="bctruc-progress-left">
                                <span className={`bctruc-status-pill ${missingTotal === 0 ? 'success' : 'warning'}`}>
                                    <i className={`fas ${missingTotal === 0 ? 'fa-check-circle' : 'fa-clock'}`}></i>
                                    {missingTotal === 0 ? 'Đã thu đủ 100%' : `Tiến độ: ${doneTotal}/${totalExpected} mục (${percent}%)`}
                                </span>
                                <div className="bctruc-progress-meta-text">
                                    <span>Ngày <strong>{formatDateVN(selectedDate)}</strong>:</span>
                                    <span>Ca Ăn: <strong>{doneAn}/{totalRoomsAn}</strong></span>
                                    <span className="bctruc-dot">•</span>
                                    <span>Ca Ngủ: <strong>{doneNgu}/{totalRoomsNgu}</strong></span>
                                    {totalGS > 0 && (
                                        <>
                                            <span className="bctruc-dot">•</span>
                                            <span>Giám sát: <strong>{doneGS}/{totalGS}</strong></span>
                                        </>
                                    )}
                                </div>
                            </div>

                            <div className="bctruc-progress-right">
                                <div className="bctruc-progress-meter">
                                    <div className="bctruc-progress-meter-fill" style={{ width: `${percent}%` }}></div>
                                </div>
                                {missingTotal > 0 && (
                                    <button
                                        type="button"
                                        className={`bctruc-btn-toggle-pending ${showPendingRooms ? 'active' : ''}`}
                                        onClick={() => setShowPendingRooms(!showPendingRooms)}
                                    >
                                        <span>{showPendingRooms ? 'Thu gọn' : `Xem ${missingTotal} mục thiếu`}</span>
                                        <i className={`fas fa-chevron-${showPendingRooms ? 'up' : 'down'}`}></i>
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Khối trượt mở xem chi tiết các phòng chưa nộp */}
                        {showPendingRooms && missingTotal > 0 && (
                            <div className="bctruc-pending-expanded">
                                {missingAn > 0 && (
                                    <div className="bctruc-pending-row">
                                        <span className="bctruc-pending-label">
                                            <i className="fas fa-utensils"></i> Ca Ăn ({missingAn} phòng):
                                        </span>
                                        <div className="bctruc-pending-tags">
                                            {data.phongChuaBaoCaoAn.map(p => (
                                                <span key={p} className="bctruc-pending-tag-modern">{p}</span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {missingNgu > 0 && (
                                    <div className="bctruc-pending-row">
                                        <span className="bctruc-pending-label">
                                            <i className="fas fa-bed"></i> Ca Ngủ ({missingNgu} phòng):
                                        </span>
                                        <div className="bctruc-pending-tags">
                                            {data.phongChuaBaoCaoNgu.map(p => (
                                                <span key={p} className="bctruc-pending-tag-modern">{p}</span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {missingGS > 0 && (
                                    <div className="bctruc-pending-row">
                                        <span className="bctruc-pending-label">
                                            <i className="fas fa-shield-alt"></i> Giám sát ({missingGS} GV chưa nộp):
                                        </span>
                                        <div className="bctruc-pending-tags">
                                            {data.giamSatChuaBaoCao.map(gv => (
                                                <span key={gv} className="bctruc-pending-tag-modern">{gv}</span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                );
            })()}

            {/* KHỐI BẢNG CHÍNH ĐƯỢC PHÂN CHIA RÕ RÀNG TỪNG PHẦN */}
            <div className="bctruc-card">
                {/* THANH TAB PHÂN CHIA TỪNG PHẦN GỌN GÀNG & HIỆN ĐẠI */}
                <div className="bctruc-section-nav">
                    <div className="bctruc-section-tabs">
                        <button
                            className={`bctruc-sec-tab ${activeSection === 'all' ? 'active' : ''}`}
                            onClick={() => setActiveSection('all')}
                        >
                            <i className="fas fa-th-large"></i>
                            <span>Tất cả</span>
                            <span className="bctruc-sec-count">{data.records?.length || 0}</span>
                        </button>

                        <button
                            className={`bctruc-sec-tab tab-an ${activeSection === 'ca_an' ? 'active' : ''}`}
                            onClick={() => setActiveSection('ca_an')}
                        >
                            <i className="fas fa-utensils"></i>
                            <span>Ca Ăn</span>
                            <span className="bctruc-sec-count">{data.stats?.caAnCount || 0}</span>
                        </button>

                        <button
                            className={`bctruc-sec-tab tab-ngu ${activeSection === 'ca_ngu' ? 'active' : ''}`}
                            onClick={() => setActiveSection('ca_ngu')}
                        >
                            <i className="fas fa-bed"></i>
                            <span>Ca Ngủ</span>
                            <span className="bctruc-sec-count">{data.stats?.caNguCount || 0}</span>
                        </button>

                        <button
                            className={`bctruc-sec-tab tab-giamsat ${activeSection === 'giam_sat' ? 'active' : ''}`}
                            onClick={() => setActiveSection('giam_sat')}
                        >
                            <i className="fas fa-user-shield"></i>
                            <span>Giám sát</span>
                            <span className="bctruc-sec-count">{data.stats?.giamSatCount || 0}</span>
                        </button>

                        <button
                            className={`bctruc-sec-tab tab-vipham ${activeSection === 'vi_pham' ? 'active' : ''}`}
                            onClick={() => setActiveSection('vi_pham')}
                        >
                            <i className="fas fa-exclamation-circle"></i>
                            <span>HS Vi phạm</span>
                            <span className="bctruc-sec-count danger">{allParsedViolations.length}</span>
                        </button>

                        <button
                            className={`bctruc-sec-tab tab-gv ${activeSection === 'giao_vien' ? 'active' : ''}`}
                            onClick={() => setActiveSection('giao_vien')}
                        >
                            <i className="fas fa-user-check"></i>
                            <span>Bảng công GV</span>
                            <span className="bctruc-sec-count">{data.stats?.gvSummary?.length || 0}</span>
                        </button>

                        <button
                            className={`bctruc-sec-tab tab-vang ${activeSection === 'hs_vang' ? 'active' : ''}`}
                            onClick={() => setActiveSection('hs_vang')}
                        >
                            <i className="fas fa-user-times"></i>
                            <span>HS Vắng</span>
                            <span className={`bctruc-sec-count ${totalAbsentCount > 0 ? 'danger' : ''}`}>{totalAbsentCount}</span>
                        </button>
                    </div>

                    {/* Ô tìm kiếm nhanh */}
                    <div className="bctruc-search-box">
                        <i className="fas fa-search bctruc-search-icon"></i>
                        <input
                            type="text"
                            className="bctruc-search-input"
                            placeholder="Tìm tên GV, phòng, ngày, HS..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => setSearchTerm('')}
                                style={{ position: 'absolute', right: 8, background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '0.8rem' }}
                                title="Xóa tìm kiếm"
                            >
                                <i className="fas fa-times"></i>
                            </button>
                        )}
                    </div>
                </div>

                {/* KHUNG TÓM TẮT TRỌNG TÂM CỦA TỪNG PHẦN */}
                {activeSection === 'vi_pham' && (
                    <div style={{
                        background: '#fef2f2',
                        border: '1.5px solid #fca5a5',
                        padding: '14px 18px',
                        margin: '12px 18px',
                        borderRadius: 10,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 12
                    }}>
                        <div>
                            <div style={{ fontWeight: 800, color: '#991b1b', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: 7 }}>
                                <i className="fas fa-bullhorn"></i> PHẦN TRỌNG TÂM: DANH SÁCH HỌC SINH VI PHẠM NỀ NẾP (BGH &amp; GVCN)
                            </div>
                            <div style={{ fontSize: '0.86rem', color: '#7f1d1d', marginTop: 4 }}>
                                Ghi nhận <strong>{allParsedViolations.length} lượt vi phạm</strong> thuộc <strong>{Object.keys(violationsByClass).length} lớp</strong>. Dưới đây là danh sách phân theo từng lớp và từng học sinh để xử lý:
                            </div>
                        </div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button className="bctruc-btn bctruc-btn-danger" onClick={exportLeaderReportPdf} style={{ height: 35, fontSize: '0.84rem' }}>
                                <i className="fas fa-file-invoice"></i> In biên bản BGH (Khổ đứng)
                            </button>
                            <button className="bctruc-btn bctruc-btn-warning" onClick={exportGvcnReportPdf} style={{ height: 35, fontSize: '0.84rem' }}>
                                <i className="fas fa-chalkboard-teacher"></i> In báo cáo gửi GVCN (Cắt lớp)
                            </button>
                        </div>
                    </div>
                )}

                {activeSection === 'giam_sat' && (
                    <div style={{
                        background: '#f0fdfa',
                        border: '1.5px solid #99f6e4',
                        padding: '12px 18px',
                        margin: '12px 18px',
                        borderRadius: 10,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 10
                    }}>
                        <div>
                            <div style={{ fontWeight: 800, color: '#0f766e', fontSize: '0.94rem', display: 'flex', alignItems: 'center', gap: 7 }}>
                                <i className="fas fa-shield-alt"></i> PHẦN 3: GIÁM SÁT BÁN TRÚ &amp; VỆ SINH AN TOÀN THỰC PHẨM
                            </div>
                            <div style={{ fontSize: '0.85rem', color: '#115e59', marginTop: 3 }}>
                                Ghi nhận công tác kiểm tra toàn trường, giám sát khay ăn, lưu mẫu thức ăn tại nhà bếp bán trú ({data.stats?.giamSatCount || 0} lượt báo cáo).
                            </div>
                        </div>
                        <button className="bctruc-btn bctruc-btn-outline" onClick={exportLeaderReportPdf} style={{ height: 34, fontSize: '0.82rem' }}>
                            <i className="fas fa-print"></i> In báo cáo Giám sát gửi BGH
                        </button>
                    </div>
                )}

                {activeSection === 'hs_vang' && (
                    <div style={{
                        background: '#fff1f2',
                        border: '1.5px solid #fecdd3',
                        padding: '14px 18px',
                        margin: '12px 18px',
                        borderRadius: 10,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 12
                    }}>
                        <div>
                            <div style={{ fontWeight: 800, color: '#be123c', fontSize: '0.94rem', display: 'flex', alignItems: 'center', gap: 7 }}>
                                <i className="fas fa-user-times"></i> HỌC SINH VẮNG (THEO BÁO CÁO GV)
                            </div>
                            <div style={{ fontSize: '0.85rem', color: '#9f1239', marginTop: 3 }}>
                                Tổng <strong>{totalAbsentCount} HS vắng</strong> từ <strong>{allAbsentRecords.length} phòng</strong> có ghi nhận (Đã sắp xếp: <strong>Ca Ăn</strong> trước, <strong>Ca Ngủ</strong> sau). HV và Admin có thể điểm danh thay trực tiếp từ hệ thống.
                            </div>
                            {/* Bộ lọc nhanh Ca Ăn / Ca Ngủ */}
                            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    onClick={() => setFilterCaVang('all')}
                                    style={{
                                        fontSize: '0.78rem',
                                        fontWeight: 700,
                                        padding: '4px 12px',
                                        borderRadius: 20,
                                        border: filterCaVang === 'all' ? '1.5px solid #be123c' : '1px solid #fecdd3',
                                        background: filterCaVang === 'all' ? '#be123c' : '#fff',
                                        color: filterCaVang === 'all' ? '#fff' : '#be123c',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Tất cả ({allAbsentRecords.length} phòng - {totalAbsentCount} vắng)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setFilterCaVang('an')}
                                    style={{
                                        fontSize: '0.78rem',
                                        fontWeight: 700,
                                        padding: '4px 12px',
                                        borderRadius: 20,
                                        border: filterCaVang === 'an' ? '1.5px solid #b45309' : '1px solid #fde68a',
                                        background: filterCaVang === 'an' ? '#b45309' : '#fffbeb',
                                        color: filterCaVang === 'an' ? '#fff' : '#b45309',
                                        cursor: 'pointer'
                                    }}
                                >
                                    <i className="fas fa-utensils" style={{ marginRight: 4 }}></i> Ca Ăn ({statsVangCa.anCount} phòng - {statsVangCa.totalAn} vắng)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setFilterCaVang('ngu')}
                                    style={{
                                        fontSize: '0.78rem',
                                        fontWeight: 700,
                                        padding: '4px 12px',
                                        borderRadius: 20,
                                        border: filterCaVang === 'ngu' ? '1.5px solid #6d28d9' : '1px solid #ddd6fe',
                                        background: filterCaVang === 'ngu' ? '#6d28d9' : '#f5f3ff',
                                        color: filterCaVang === 'ngu' ? '#fff' : '#6d28d9',
                                        cursor: 'pointer'
                                    }}
                                >
                                    <i className="fas fa-bed" style={{ marginRight: 4 }}></i> Ca Ngủ ({statsVangCa.nguCount} phòng - {statsVangCa.totalNgu} vắng)
                                </button>
                            </div>
                        </div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button className="bctruc-btn bctruc-btn-danger" onClick={exportLeaderReportPdf} style={{ height: 34, fontSize: '0.82rem' }}>
                                <i className="fas fa-file-invoice"></i> In báo cáo BGH
                            </button>
                        </div>
                    </div>
                )}

                {/* NỘI DUNG 1: PHẦN BẢNG CÔNG GIÁO VIÊN */}
                {activeSection === 'giao_vien' ? (
                    <div style={{ padding: '16px 20px' }}>
                        <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                            <div>
                                <h4 style={{ margin: 0, color: '#0f172a', fontWeight: 800, fontSize: '1rem' }}>
                                    <i className="fas fa-user-check" style={{ color: '#16a34a', marginRight: 8 }}></i>
                                    Bảng tổng hợp số ca trực của Giáo viên
                                </h4>
                                <div style={{ fontSize: '0.84rem', color: '#64748b', marginTop: 2 }}>
                                    Tổng cộng có <strong>{data.stats?.gvSummary?.length || 0} giáo viên</strong> đã thực hiện nhiệm vụ trực bán trú trong khoảng thời gian này
                                </div>
                            </div>
                            <button className="bctruc-btn bctruc-btn-excel" onClick={exportExcelDaily} style={{ height: 34, fontSize: '0.82rem' }}>
                                <i className="fas fa-file-excel"></i> Xuất Excel Bảng công
                            </button>
                        </div>

                        {(!data.stats?.gvSummary || data.stats.gvSummary.length === 0) ? (
                            <div className="bctruc-empty">
                                <i className="fas fa-user-clock"></i>
                                <h4>Chưa có dữ liệu ca trực giáo viên trong thời gian này</h4>
                            </div>
                        ) : (
                            <div style={{ overflowX: 'auto', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                                <table className="table table-hover" style={{ margin: 0 }}>
                                    <thead style={{ background: '#f8fafc' }}>
                                        <tr>
                                            <th style={{ width: 50, textAlign: 'center' }}>STT</th>
                                            <th style={{ minWidth: 200 }}>Họ và tên giáo viên</th>
                                            <th style={{ width: 130, textAlign: 'center', color: '#d97706' }}>
                                                <i className="fas fa-utensils" style={{ marginRight: 4 }}></i>Ca Ăn trưa
                                            </th>
                                            <th style={{ width: 130, textAlign: 'center', color: '#7c3aed' }}>
                                                <i className="fas fa-bed" style={{ marginRight: 4 }}></i>Ca Nghỉ trưa
                                            </th>
                                            <th style={{ width: 130, textAlign: 'center', color: '#0f766e' }}>
                                                <i className="fas fa-user-shield" style={{ marginRight: 4 }}></i>Giám sát
                                            </th>
                                            <th style={{ width: 120, textAlign: 'center', color: '#0284c7', fontWeight: 800 }}>
                                                <i className="fas fa-calculator" style={{ marginRight: 4 }}></i>Tổng ca
                                            </th>
                                            <th style={{ width: 180 }}>Đánh giá</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.stats.gvSummary.map((gv, idx) => (
                                            <tr key={gv.ho_ten || idx}>
                                                <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600 }}>{idx + 1}</td>
                                                <td style={{ fontWeight: 700, color: '#1e293b' }}>
                                                    <i className="fas fa-chalkboard-teacher" style={{ color: '#3b82f6', marginRight: 8 }}></i>
                                                    {gv.ho_ten}
                                                </td>
                                                <td style={{ textAlign: 'center', fontWeight: 700, color: '#b45309' }}>
                                                    {gv.so_ca_an || 0} ca
                                                </td>
                                                <td style={{ textAlign: 'center', fontWeight: 700, color: '#6d28d9' }}>
                                                    {gv.so_ca_ngu || 0} ca
                                                </td>
                                                <td style={{ textAlign: 'center', fontWeight: 700, color: '#0f766e' }}>
                                                    {gv.so_ca_giam_sat || 0} ca
                                                </td>
                                                <td style={{ textAlign: 'center' }}>
                                                    <span style={{
                                                        background: '#eff6ff',
                                                        color: '#1d4ed8',
                                                        fontWeight: 800,
                                                        padding: '3px 10px',
                                                        borderRadius: 6,
                                                        border: '1px solid #bfdbfe',
                                                        fontSize: '0.9rem'
                                                    }}>
                                                        {gv.tong_ca || 0} ca
                                                    </span>
                                                </td>
                                                <td>
                                                    <span style={{
                                                        color: '#16a34a',
                                                        fontSize: '0.82rem',
                                                        fontWeight: 600,
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: 4
                                                    }}>
                                                        <i className="fas fa-check-circle"></i> Đã hoàn thành nhiệm vụ
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                ) : activeSection === 'vi_pham' && allParsedViolations.length > 0 ? (
                    /* NỘI DUNG 2: PHẦN HỌC SINH VI PHẠM (HIỂN THỊ CẢ CARD THEO LỚP & BẢNG CHI TIẾT) */
                    <div style={{ padding: '16px 20px' }}>
                        <div style={{ marginBottom: 14, fontWeight: 700, color: '#1e293b', fontSize: '0.94rem' }}>
                            Danh sách học sinh vi phạm phân theo từng Lớp (Gửi Giáo viên Chủ nhiệm phối hợp phụ huynh):
                        </div>

                        {/* Grid các lớp có học sinh vi phạm */}
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                            gap: 14,
                            marginBottom: 20
                        }}>
                            {Object.entries(violationsByClass).map(([lopName, students]) => (
                                <div key={lopName} style={{
                                    background: '#fff',
                                    border: '1.5px solid #fecaca',
                                    borderRadius: 10,
                                    padding: '14px',
                                    boxShadow: '0 2px 6px rgba(220, 38, 38, 0.06)'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                            <span style={{
                                                background: '#dc2626',
                                                color: '#fff',
                                                fontWeight: 800,
                                                fontSize: '0.82rem',
                                                padding: '2px 8px',
                                                borderRadius: 4
                                            }}>
                                                Lớp {lopName}
                                            </span>
                                            <span style={{ fontSize: '0.82rem', color: '#7f1d1d', fontWeight: 600 }}>
                                                ({students.length} học sinh)
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', gap: 6 }}>
                                            <button
                                                className="bctruc-btn bctruc-btn-warning"
                                                onClick={() => exportGvcnReportPdf(lopName)}
                                                style={{ height: 28, fontSize: '0.74rem', padding: '0 8px' }}
                                                title="In biên bản A4 gửi GVCN lớp này"
                                            >
                                                <i className="fas fa-print"></i> In biên bản
                                            </button>
                                        </div>
                                    </div>

                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                        {students.map((st, i) => (
                                            <div key={i} style={{
                                                background: '#fef2f2',
                                                padding: '7px 10px',
                                                borderRadius: 6,
                                                border: '1px solid #fee2e2',
                                                fontSize: '0.84rem'
                                            }}>
                                                <div style={{ fontWeight: 700, color: '#991b1b', marginBottom: 2 }}>
                                                    {i + 1}. {st.raw}
                                                </div>
                                                <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                                                    <span><i className="far fa-calendar-alt"></i> {st.ngay_str}</span>
                                                    <span><i className="fas fa-door-open"></i> Phòng {st.ma_phong} ({st.ca_str})</span>
                                                    {st.thoi_gian_vi_pham && (
                                                        <span style={{ color: '#b91c1c', fontWeight: 700 }}>
                                                            <i className="far fa-clock"></i> Lúc {st.thoi_gian_vi_pham}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Bảng chi tiết toàn bộ vi phạm */}
                        <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '0.92rem', marginBottom: 10 }}>
                            Bảng danh sách chi tiết các trường hợp vi phạm:
                        </div>
                        <div style={{ overflowX: 'auto', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                            <table className="table table-hover" style={{ margin: 0 }}>
                                <thead style={{ background: '#f8fafc' }}>
                                    <tr>
                                        <th style={{ width: 45, textAlign: 'center' }}>STT</th>
                                        <th style={{ width: 75, textAlign: 'center' }}>Lớp</th>
                                        <th style={{ width: 90, textAlign: 'center' }}>Thời gian</th>
                                        <th style={{ width: 85, textAlign: 'center' }}>Phòng &amp; Ca</th>
                                        <th style={{ minWidth: 260 }}>Họ tên học sinh &amp; Chi tiết vi phạm cụ thể</th>
                                        <th style={{ width: 140 }}>Giáo viên trực</th>
                                        <th style={{ width: 160 }}>Đề xuất phối hợp</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {allParsedViolations.map((v, idx) => (
                                        <tr key={v.id || idx}>
                                            <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                                            <td style={{ textAlign: 'center' }}>
                                                <span style={{
                                                    background: '#dbeafe',
                                                    color: '#1e40af',
                                                    fontWeight: 800,
                                                    padding: '2px 7px',
                                                    borderRadius: 4,
                                                    fontSize: '0.8rem'
                                                }}>
                                                    {v.lop}
                                                </span>
                                            </td>
                                            <td style={{ textAlign: 'center', fontSize: '0.82rem' }}>
                                                <div style={{ fontWeight: 600 }}>{v.ngay_str}</div>
                                                {v.thoi_gian_vi_pham ? (
                                                    <div style={{ color: '#b91c1c', fontWeight: 700 }}>{v.thoi_gian_vi_pham}</div>
                                                ) : (
                                                    <div style={{ color: '#94a3b8' }}>{formatTime(v.created_at)}</div>
                                                )}
                                            </td>
                                            <td style={{ textAlign: 'center', fontSize: '0.84rem' }}>
                                                <div style={{ fontWeight: 700, color: '#1e3a8a' }}>Phòng {v.ma_phong}</div>
                                                <div style={{ color: '#64748b', fontSize: '0.78rem' }}>{v.ca_str}</div>
                                            </td>
                                            <td>
                                                <div style={{ fontWeight: 700, color: '#b91c1c', fontSize: '0.88rem' }}>
                                                    {v.raw}
                                                </div>
                                            </td>
                                            <td style={{ fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
                                                {v.ho_ten_gv}
                                            </td>
                                            <td style={{ fontSize: '0.84rem', color: '#475569' }}>
                                                {[v.tinh_hinh, v.ghi_chu].filter(Boolean).join(' - ') || 'Nhắc nhở, liên hệ phụ huynh'}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    /* NỘI DUNG 3: DANH SÁCH CHI TIẾT TẤT CẢ LƯỢT BÁO CÁO (ĂN, NGỦ, GIÁM SÁT) */
                    loading ? (
                        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#64748b' }}>
                            <i className="fas fa-spinner fa-spin" style={{ fontSize: '2rem', color: '#009CFF' }}></i>
                            <p style={{ marginTop: 12 }}>Đang tải báo cáo ca trực...</p>
                        </div>
                    ) : filteredRecords.length === 0 ? (
                        <div className="bctruc-empty">
                            <i className="fas fa-clipboard-list"></i>
                            <h4>Không có báo cáo nào trong khoảng thời gian này</h4>
                            <p style={{ fontSize: '0.88rem', color: '#64748b' }}>
                                Khi giáo viên gửi biểu mẫu Google Form, thông tin sẽ hiển thị tự động tại đây theo thời gian thực.
                            </p>
                        </div>
                    ) : (() => {
                        const isGiamSat = (r) => r.ca_truc === 2 || String(r.ca_truc).toLowerCase().includes('giám sát') || String(r.ca_truc).toLowerCase().includes('giamsat') || Boolean(r.vsat_thuc_pham) || (r.ghi_chu && r.ghi_chu.includes('VSATTP:'));
                        const isCaNgu = (r) => !isGiamSat(r) && (r.ca_truc === 1 || String(r.ca_truc).toLowerCase().includes('ngủ') || String(r.ca_truc).toLowerCase().includes('nghi') || String(r.ca_truc).toLowerCase().includes('nghỉ'));
                        const isCaAn = (r) => !isGiamSat(r) && !isCaNgu(r);

                        const anList = filteredRecords.filter(isCaAn);
                        const nguList = filteredRecords.filter(isCaNgu);
                        const giamSatList = filteredRecords.filter(isGiamSat);

                        const renderSubTable = (records, type) => {
                            if (!records || records.length === 0) {
                                return (
                                    <div style={{ padding: '16px 20px', color: '#94a3b8', fontStyle: 'italic', fontSize: '0.86rem', background: '#fafbfc', border: '1px solid #e2e8f0', borderTop: 'none', borderBottomLeftRadius: 8, borderBottomRightRadius: 8 }}>
                                        Chưa có báo cáo nào cho ca này trong khoảng thời gian được chọn.
                                    </div>
                                );
                            }

                            return (
                                <div className="bctruc-table-wrap" style={{ border: '1px solid #e2e8f0', borderTop: 'none', borderBottomLeftRadius: 8, borderBottomRightRadius: 8 }}>
                                    <table className="bctruc-table">
                                        <thead>
                                            <tr>
                                                <th style={{ width: 44, textAlign: 'center' }}>STT</th>
                                                <th style={{ width: 85, textAlign: 'center' }}>{viewMode === 'day' ? 'Giờ gửi' : 'Thời gian'}</th>
                                                <th style={{ width: 95, textAlign: 'center' }}>
                                                    {type === 'an' ? 'Phòng ăn' : type === 'ngu' ? 'Phòng ngủ' : 'Khu vực'}
                                                </th>
                                                {type !== 'giamsat' && <th style={{ width: 60, textAlign: 'center' }}>Sỉ số</th>}
                                                <th style={{ minWidth: 140 }}>
                                                    {type === 'giamsat' ? 'Cán bộ giám sát' : 'Giáo viên trực'}
                                                </th>
                                                {type === 'giamsat' ? (
                                                    <th style={{ minWidth: 220 }}>Ghi nhận Vệ sinh ATTP &amp; Bếp ăn</th>
                                                ) : (
                                                    <th style={{ minWidth: 200 }}>Học sinh vi phạm</th>
                                                )}
                                                {type !== 'giamsat' && (
                                                    <th style={{ minWidth: 170, color: '#be123c' }}>
                                                        <i className="fas fa-user-times" style={{ marginRight: 4 }}></i>HS Vắng
                                                    </th>
                                                )}
                                                <th style={{ width: 110 }}>Tình hình</th>
                                                {type !== 'giamsat' && <th style={{ minWidth: 140 }}>Ghi chú / Kiến nghị</th>}
                                                {isSuperAdmin && <th style={{ width: 78, textAlign: 'center' }}>Thao tác</th>}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {records.map((r, idx) => (
                                                <tr key={r.id}>
                                                    <td style={{ textAlign: 'center', color: '#94a3b8', fontWeight: 600 }}>{idx + 1}</td>

                                                    {/* Thời gian */}
                                                    <td style={{ textAlign: 'center' }}>
                                                        <div style={{ fontWeight: 700, color: '#334155', fontSize: '0.86rem' }}>
                                                            {formatTime(r.created_at)}
                                                        </div>
                                                        {viewMode !== 'day' && (
                                                            <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 2 }}>
                                                                {formatDateVN(r.ngay)}
                                                            </div>
                                                        )}
                                                    </td>

                                                    {/* Phòng */}
                                                    <td style={{ textAlign: 'center' }}>
                                                        <span className="bctruc-phong-pill" style={{ fontWeight: 800, color: '#1e3a8a' }}>
                                                            {r.ma_phong || (type === 'giamsat' ? 'Toàn trường' : '—')}
                                                        </span>
                                                    </td>

                                                    {/* Sỉ số */}
                                                    {type !== 'giamsat' && (
                                                        <td style={{ textAlign: 'center' }}>
                                                            {r.si_so ? (
                                                                <span className="bctruc-siso-pill">{r.si_so}</span>
                                                            ) : (
                                                                <span style={{ color: '#cbd5e1' }}>—</span>
                                                            )}
                                                            {r.so_hs_phep > 0 && (
                                                                <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 700, marginTop: 2 }}>
                                                                    <i className="fas fa-file-medical" style={{ marginRight: 2 }}></i>{r.so_hs_phep} phép
                                                                </div>
                                                            )}
                                                        </td>
                                                    )}

                                                    {/* Giáo viên / Cán bộ giám sát */}
                                                    <td>
                                                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.88rem' }}>
                                                            {r.ho_ten_gv}
                                                        </div>
                                                        <div style={{ marginTop: 3 }}>
                                                            {r.nguon === 'phan_mem' ? (
                                                                <span style={{
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: 4,
                                                                    padding: '2px 7px',
                                                                    borderRadius: 12,
                                                                    fontSize: '0.7rem',
                                                                    fontWeight: 600,
                                                                    background: '#ede9fe',
                                                                    color: '#6d28d9',
                                                                    border: '1px solid #ddd6fe'
                                                                }}>
                                                                    <i className="fas fa-mobile-alt"></i> Phần mềm
                                                                </span>
                                                            ) : (
                                                                <span style={{
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: 4,
                                                                    padding: '2px 7px',
                                                                    borderRadius: 12,
                                                                    fontSize: '0.7rem',
                                                                    fontWeight: 600,
                                                                    background: '#f0fdf4',
                                                                    color: '#15803d',
                                                                    border: '1px solid #bbf7d0'
                                                                }}>
                                                                    <i className="fab fa-google"></i> Google Form
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>

                                                    {/* Nội dung kiểm tra hoặc vi phạm */}
                                                    {type === 'giamsat' ? (
                                                        <td>
                                                            <span className="bctruc-attp-pill">
                                                                <i className="fas fa-shield-alt"></i> {r.vsat_thuc_pham || 'Đạt tiêu chuẩn, lưu mẫu thức ăn đầy đủ'}
                                                            </span>
                                                        </td>
                                                    ) : (
                                                        <td>
                                                            {r.hs_vi_pham ? (
                                                                <div className="bctruc-vp-cell-box">
                                                                    <div className="bctruc-vp-cell-header">
                                                                        <span><i className="fas fa-exclamation-circle"></i> {parseStudentViolations(r.hs_vi_pham, r).length} HS vi phạm</span>
                                                                        {r.created_at && <span>Lúc {formatTime(r.created_at)}</span>}
                                                                    </div>
                                                                    <div className="bctruc-vp-cell-list">
                                                                        {parseStudentViolations(r.hs_vi_pham, r).map((item, i) => (
                                                                            <div key={i} className="bctruc-vp-cell-item">
                                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2 }}>
                                                                                    {item.lop !== 'Chưa rõ lớp' && (
                                                                                        <span className="bctruc-vp-lop-badge">Lớp {item.lop}</span>
                                                                                    )}
                                                                                    {item.thoi_gian_vi_pham && (
                                                                                        <span className="bctruc-vp-time-badge">{item.thoi_gian_vi_pham}</span>
                                                                                    )}
                                                                                </div>
                                                                                <div style={{ color: '#991b1b', fontWeight: 600 }}>{item.raw}</div>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <span className="bctruc-status-normal">
                                                                    <i className="fas fa-check"></i> Bình thường
                                                                </span>
                                                            )}
                                                        </td>
                                                    )}

                                                    {/* Cột HS Vắng (chỉ Ca Ăn và Ca Ngủ) */}
                                                    {type !== 'giamsat' && (
                                                        <td>
                                                            {r.danh_sach_vang && r.danh_sach_vang.trim() ? (
                                                                <div className="bctruc-vang-cell-box">
                                                                    <div className="bctruc-vang-cell-header">
                                                                        <i className="fas fa-user-times"></i>
                                                                        <span>{countVang(r)} HS vắng</span>
                                                                        {r.so_hs_phep > 0 && (
                                                                            <span style={{ color: '#b45309', marginLeft: 6, fontWeight: 700 }}>
                                                                                • {r.so_hs_phep} phép
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="bctruc-vang-cell-list">
                                                                        {r.danh_sach_vang.split('\n').filter(Boolean).map((hs, i) => (
                                                                            <div key={i} className="bctruc-vang-cell-item">{hs.trim()}</div>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <span style={{ color: '#10b981', fontSize: '0.82rem', fontWeight: 600 }}>
                                                                    <i className="fas fa-check"></i> Đủ sĩ số
                                                                    {r.so_hs_phep > 0 && (
                                                                        <span style={{ color: '#b45309', marginLeft: 6, fontWeight: 700 }}>
                                                                            ({r.so_hs_phep} phép)
                                                                        </span>
                                                                    )}
                                                                </span>
                                                            )}
                                                        </td>
                                                    )}

                                                    {/* Tình hình chung */}
                                                    <td>
                                                        <span style={{ color: '#334155', fontSize: '0.85rem', fontWeight: 500 }}>
                                                            {r.tinh_hinh || 'Bình thường'}
                                                        </span>
                                                    </td>

                                                    {/* Ghi chú (Chỉ hiển thị ở Ca Ăn và Ca Ngủ, Ca Giám sát không có cột này) */}
                                                    {type !== 'giamsat' && (
                                                        <td>
                                                            {(() => {
                                                                const clean = (r.ghi_chu || '').replace(/^VSATTP:\s*[^|]*(\|\s*)?/i, '').trim();
                                                                return clean ? (
                                                                    <div className="bctruc-ghichu-text">
                                                                        <i className="far fa-comment-dots" style={{ marginRight: 4 }}></i>
                                                                        {clean}
                                                                    </div>
                                                                ) : (
                                                                    <span style={{ color: '#cbd5e1' }}>—</span>
                                                                );
                                                            })()}
                                                        </td>
                                                    )}

                                                    {/* Thao tác Chỉnh sửa / Xóa (Chỉ Super Admin) */}
                                                    {isSuperAdmin && (
                                                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                                                            <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
                                                                <button
                                                                    type="button"
                                                                    className="bctruc-btn-edit"
                                                                    title="Chỉnh sửa bản ghi báo cáo này (Super Admin)"
                                                                    onClick={() => handleEdit(r)}
                                                                >
                                                                    <i className="fas fa-edit"></i>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="bctruc-btn-del"
                                                                    title="Xóa bản ghi báo cáo này (Chỉ Super Admin)"
                                                                    onClick={() => handleDelete(r.id, r.ma_phong, r.ho_ten_gv, r.ca_truc)}
                                                                >
                                                                    <i className="fas fa-trash-alt"></i>
                                                                </button>
                                                            </div>
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            );
                        };

                        return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 22, padding: '16px 18px' }}>
                                {/* PHẦN HS VẮNG: chỉ hiển thị khi chọn tab hs_vang */}
                                {activeSection === 'hs_vang' && (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                                        {displayedAbsentRecords.length === 0 ? (
                                            <div className="bctruc-empty">
                                                <i className="fas fa-user-check"></i>
                                                <h4>Không có học sinh vắng trong khoảng thời gian này</h4>
                                                <p style={{ fontSize: '0.88rem', color: '#64748b' }}>Tất cả các phòng đều đủ sĩ số theo báo cáo của giáo viên.</p>
                                            </div>
                                        ) : (
                                            <div style={{ overflowX: 'auto', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                                                <table className="table table-hover" style={{ margin: 0 }}>
                                                    <thead style={{ background: '#fff1f2' }}>
                                                        <tr>
                                                            <th style={{ width: 45, textAlign: 'center' }}>STT</th>
                                                            <th style={{ width: 85, textAlign: 'center' }}>{viewMode === 'day' ? 'Giờ gửi' : 'Thời gian'}</th>
                                                            <th style={{ width: 75, textAlign: 'center' }}>Ca</th>
                                                            <th style={{ width: 90, textAlign: 'center' }}>Phòng</th>
                                                            <th style={{ width: 60, textAlign: 'center', color: '#be123c' }}>Số vắng</th>
                                                            <th style={{ minWidth: 160 }}>Giáo viên trực</th>
                                                            <th style={{ minWidth: 280, color: '#be123c' }}>Danh sách HS vắng (Báo cáo GV)</th>
                                                            {isSuperAdmin && <th style={{ width: 78, textAlign: 'center' }}>Thao tác</th>}
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {displayedAbsentRecords.map((r, idx) => {
                                                            const isAn = r.ca_truc === 0 || r.ca_truc === '0' || String(r.ca_truc).toLowerCase().includes('ăn');
                                                            const prevRecord = idx > 0 ? displayedAbsentRecords[idx - 1] : null;
                                                            const prevIsAn = prevRecord ? (prevRecord.ca_truc === 0 || prevRecord.ca_truc === '0' || String(prevRecord.ca_truc).toLowerCase().includes('ăn')) : null;
                                                            const showAnHeader = filterCaVang === 'all' && idx === 0 && isAn;
                                                            const showNguHeader = filterCaVang === 'all' && (!prevRecord && !isAn || (prevRecord && prevIsAn && !isAn));

                                                            return (
                                                                <Fragment key={r.id}>
                                                                    {showAnHeader && (
                                                                        <tr style={{ background: '#fffbeb', borderTop: '2px solid #fde68a', borderBottom: '1px solid #fef3c7' }}>
                                                                            <td colSpan={isSuperAdmin ? 8 : 7} style={{ padding: '8px 14px', fontWeight: 800, color: '#b45309', fontSize: '0.86rem' }}>
                                                                                <i className="fas fa-utensils" style={{ marginRight: 6 }}></i> CA ĂN TRƯA ({statsVangCa.anCount} phòng - {statsVangCa.totalAn} học sinh vắng)
                                                                            </td>
                                                                        </tr>
                                                                    )}
                                                                    {showNguHeader && (
                                                                        <tr style={{ background: '#f5f3ff', borderTop: '2px solid #ddd6fe', borderBottom: '1px solid #ede9fe' }}>
                                                                            <td colSpan={isSuperAdmin ? 8 : 7} style={{ padding: '8px 14px', fontWeight: 800, color: '#6d28d9', fontSize: '0.86rem' }}>
                                                                                <i className="fas fa-bed" style={{ marginRight: 6 }}></i> CA NGỦ TRƯA ({statsVangCa.nguCount} phòng - {statsVangCa.totalNgu} học sinh vắng)
                                                                            </td>
                                                                        </tr>
                                                                    )}
                                                                    <tr>
                                                                        <td style={{ textAlign: 'center', color: '#94a3b8', fontWeight: 600 }}>{idx + 1}</td>
                                                                        <td style={{ textAlign: 'center', fontSize: '0.84rem' }}>
                                                                            <div style={{ fontWeight: 700 }}>{formatTime(r.created_at)}</div>
                                                                            {viewMode !== 'day' && <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{formatDateVN(r.ngay)}</div>}
                                                                        </td>
                                                                        <td style={{ textAlign: 'center' }}>
                                                                            <span style={{
                                                                                background: isAn ? '#fffbeb' : '#f5f3ff',
                                                                                color: isAn ? '#b45309' : '#6d28d9',
                                                                                fontWeight: 700,
                                                                                padding: '2px 8px',
                                                                                borderRadius: 6,
                                                                                fontSize: '0.78rem',
                                                                                border: `1px solid ${isAn ? '#fde68a' : '#ddd6fe'}`
                                                                            }}>
                                                                                {isAn ? 'Ăn trưa' : 'Ngủ trưa'}
                                                                            </span>
                                                                        </td>
                                                                        <td style={{ textAlign: 'center' }}>
                                                                            <span className="bctruc-phong-pill" style={{ fontWeight: 800, color: '#1e3a8a' }}>{r.ma_phong}</span>
                                                                        </td>
                                                                        <td style={{ textAlign: 'center' }}>
                                                                            <span style={{
                                                                                background: '#fef2f2',
                                                                                color: '#be123c',
                                                                                fontWeight: 800,
                                                                                padding: '3px 10px',
                                                                                borderRadius: 6,
                                                                                border: '1px solid #fecaca',
                                                                                fontSize: '0.9rem'
                                                                            }}>
                                                                                {countVang(r)}
                                                                            </span>
                                                                        </td>
                                                                        <td style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                                                                            <div>{r.ho_ten_gv}</div>
                                                                            <div style={{ marginTop: 3 }}>
                                                                                {r.nguon === 'phan_mem' ? (
                                                                                    <span style={{
                                                                                        display: 'inline-flex',
                                                                                        alignItems: 'center',
                                                                                        gap: 4,
                                                                                        padding: '1px 6px',
                                                                                        borderRadius: 10,
                                                                                        fontSize: '0.68rem',
                                                                                        fontWeight: 600,
                                                                                        background: '#ede9fe',
                                                                                        color: '#6d28d9',
                                                                                        border: '1px solid #ddd6fe'
                                                                                    }}>
                                                                                        <i className="fas fa-mobile-alt"></i> App
                                                                                    </span>
                                                                                ) : (
                                                                                    <span style={{
                                                                                        display: 'inline-flex',
                                                                                        alignItems: 'center',
                                                                                        gap: 4,
                                                                                        padding: '1px 6px',
                                                                                        borderRadius: 10,
                                                                                        fontSize: '0.68rem',
                                                                                        fontWeight: 600,
                                                                                        background: '#f0fdf4',
                                                                                        color: '#15803d',
                                                                                        border: '1px solid #bbf7d0'
                                                                                    }}>
                                                                                        <i className="fab fa-google"></i> Form
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                        <td>
                                                                            <div className="bctruc-vang-cell-box">
                                                                                {r.danh_sach_vang.split('\n').filter(Boolean).map((hs, i) => (
                                                                                    <div key={i} className="bctruc-vang-cell-item">{hs.trim()}</div>
                                                                                ))}
                                                                            </div>
                                                                        </td>
                                                                        {isSuperAdmin && (
                                                                            <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                                                                                <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
                                                                                    <button
                                                                                        type="button"
                                                                                        className="bctruc-btn-edit"
                                                                                        title="Chỉnh sửa bản ghi báo cáo này (Super Admin)"
                                                                                        onClick={() => handleEdit(r)}
                                                                                    >
                                                                                        <i className="fas fa-edit"></i>
                                                                                    </button>
                                                                                    <button
                                                                                        type="button"
                                                                                        className="bctruc-btn-del"
                                                                                        title="Xóa bản ghi báo cáo này (Chỉ Super Admin)"
                                                                                        onClick={() => handleDelete(r.id, r.ma_phong, r.ho_ten_gv, r.ca_truc)}
                                                                                    >
                                                                                        <i className="fas fa-trash-alt"></i>
                                                                                    </button>
                                                                                </div>
                                                                            </td>
                                                                        )}
                                                                    </tr>
                                                                </Fragment>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* PHẦN 1: CA TRỰC ĂN */}
                                {(activeSection === 'all' || activeSection === 'ca_an') && (
                                    <div className="bctruc-section-block">
                                        <div className="bctruc-section-block-header theme-an">
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                                <i className="fas fa-utensils"></i>
                                                <span style={{ fontWeight: 800, fontSize: '0.94rem' }}>PHẦN 1: CA TRỰC ĂN</span>
                                                <span className="bctruc-sec-badge badge-an">{anList.length} phòng</span>
                                            </div>
                                        </div>
                                        {renderSubTable(anList, 'an')}
                                    </div>
                                )}

                                {/* PHẦN 2: CA TRỰC NGỦ */}
                                {(activeSection === 'all' || activeSection === 'ca_ngu') && (
                                    <div className="bctruc-section-block">
                                        <div className="bctruc-section-block-header theme-ngu">
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                                <i className="fas fa-bed"></i>
                                                <span style={{ fontWeight: 800, fontSize: '0.94rem' }}>PHẦN 2: CA TRỰC NGỦ (NGHỈ TRƯA)</span>
                                                <span className="bctruc-sec-badge badge-ngu">{nguList.length} phòng</span>
                                            </div>
                                        </div>
                                        {renderSubTable(nguList, 'ngu')}
                                    </div>
                                )}

                                {/* PHẦN 3: GIÁM SÁT BÁN TRÚ */}
                                {(activeSection === 'all' || activeSection === 'giam_sat') && (
                                    <div className="bctruc-section-block">
                                        <div className="bctruc-section-block-header theme-giamsat">
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                                <i className="fas fa-user-shield"></i>
                                                <span style={{ fontWeight: 800, fontSize: '0.94rem' }}>PHẦN 3: GIÁM SÁT BÁN TRÚ &amp; VỆ SINH ATTP</span>
                                                <span className="bctruc-sec-badge badge-giamsat">{giamSatList.length} lượt</span>
                                            </div>
                                        </div>
                                        {renderSubTable(giamSatList, 'giamsat')}
                                    </div>
                                )}

                                {/* Footer bảng web sạch sẽ, hiện đại */}
                                <div className="bctruc-table-footer-clean" style={{ borderRadius: 8 }}>
                                    <span>Tổng cộng hiển thị: <strong>{filteredRecords.length}</strong> lượt báo cáo</span>
                                    <span style={{ color: '#94a3b8' }}>Dữ liệu tự động phân loại rõ ràng theo 3 ca: Trực ăn, Trực ngủ và Giám sát</span>
                                </div>
                            </div>
                        );
                    })()
                )}
            </div>

                        {/* Modal Hướng dẫn Google Form */}
            {showGuide && (
                <div className="modal-overlay open" onClick={() => setShowGuide(false)}>
                    <div className="modal-box modal-lg" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title" style={{ margin: 0, fontSize: '1.05rem' }}>
                                <i className="fab fa-google" style={{ color: '#ea4335', marginRight: 8 }}></i>
                                Hướng dẫn tích hợp Google Form tự động gửi về Web
                            </h3>
                            <button className="modal-close" onClick={() => setShowGuide(false)}>
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                            <div style={{ lineHeight: 1.6, color: '#334155', fontSize: '0.9rem' }}>
                                <p>
                                    <strong>Cách hoạt động:</strong> Giáo viên điền biểu mẫu Google Form trên điện thoại (Google gánh toàn bộ tải miễn phí). Ngay khi giáo viên bấm gửi, Google Apps Script sẽ tự động bắn dữ liệu về trang web của bạn ngay lập tức!
                                </p>

                                <h4 style={{ fontSize: '0.95rem', color: '#0284c7', marginTop: 16 }}>Bước 1: Cấu trúc Form chia 2 phần (Trực ăn & Trực ngủ)</h4>
                                <div style={{
                                    background: '#f0fdf4',
                                    border: '1px solid #bbf7d0',
                                    padding: '8px 12px',
                                    borderRadius: 6,
                                    marginBottom: 10,
                                    fontSize: '0.86rem',
                                    color: '#166534',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8
                                }}>
                                    <i className="fas fa-check-circle" style={{ color: '#16a34a' }}></i>
                                    <span><strong>Đã hỗ trợ 100% Form 2 phần & Sheet 13 cột chuẩn:</strong> Hệ thống tự động nhận diện cả 2 nhánh (Trực ăn & Trực ngủ), tự động trích xuất Phòng ăn / Phòng ngủ, Họ tên GV, Sỉ số, Tình hình chung, HS vi phạm và Dấu thời gian.</span>
                                </div>

                                <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 8, border: '1px solid #e2e8f0', marginBottom: 12 }}>
                                    <div style={{ fontWeight: 700, color: '#1e3a8a', marginBottom: 4 }}>
                                        • Câu hỏi đầu: <code>Ca trực</code> (Hộp chọn/Trắc nghiệm: <em>Trực ăn</em> / <em>Trực ngủ</em>)
                                    </div>
                                    <div style={{ paddingLeft: 12, borderLeft: '3px solid #0284c7', marginBottom: 8, marginTop: 6 }}>
                                        <strong style={{ color: '#0369a1' }}>Phần 1 - Trực ăn:</strong>
                                        <div style={{ fontSize: '0.84rem', color: '#334155', marginTop: 2 }}>
                                            1. Họ và tên giáo viên &nbsp;|&nbsp; 2. Phòng ăn &nbsp;|&nbsp; 3. Tình hình chung &nbsp;|&nbsp; 4. Sỉ số &nbsp;|&nbsp; 5. Ghi chú/Góp ý
                                        </div>
                                    </div>
                                    <div style={{ paddingLeft: 12, borderLeft: '3px solid #8b5cf6' }}>
                                        <strong style={{ color: '#6d28d9' }}>Phần 2 - Trực ngủ:</strong>
                                        <div style={{ fontSize: '0.84rem', color: '#334155', marginTop: 2 }}>
                                            1. Họ và tên &nbsp;|&nbsp; 2. Phòng ngủ &nbsp;|&nbsp; 3. Sỉ số &nbsp;|&nbsp; 4. Tình hình chung &nbsp;|&nbsp; 5. Ghi nhận HS vi phạm nề nếp (Nếu có) &nbsp;|&nbsp; 6. Ghi chú/Góp ý
                                        </div>
                                    </div>
                                </div>

                                <h4 style={{ fontSize: '0.95rem', color: '#0284c7', marginTop: 16 }}>Bước 2: Dán mã Google Apps Script</h4>
                                <p>
                                    Trong giao diện sửa Google Form (hoặc Google Trang tính liên kết):
                                    <br />• Nếu từ <strong>Google Form</strong>: Bấm dấu <strong>3 chấm dọc (Góc trên bên phải)</strong> ➔ Chọn <strong>Trình chỉnh sửa tập lệnh (Apps Script)</strong>.
                                    <br />• Nếu từ <strong>Google Trang tính (Google Sheets)</strong>: Bấm menu <strong>Tiện ích mở rộng</strong> ➔ Chọn <strong>Apps Script</strong>.
                                </p>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#475569' }}>Mã nguồn Apps Script (Dùng chung cho cả Form & Sheet):</span>
                                    <button className="btn btn-sm btn-outline-primary" onClick={handleCopy}>
                                        <i className={`fas ${copySuccess ? 'fa-check' : 'fa-copy'}`}></i> {copySuccess ? 'Đã sao chép!' : 'Sao chép mã'}
                                    </button>
                                </div>
                                <pre className="bctruc-guide-code">{sampleScript}</pre>

                                <h4 style={{ fontSize: '0.95rem', color: '#0284c7', marginTop: 16 }}>Bước 3: Tạo Trình kích hoạt (Trigger)</h4>
                                <p>
                                    Ở cột bên trái của trang Apps Script, bấm vào biểu tượng <strong>Chiếc đồng hồ (Trình kích hoạt - Triggers)</strong>:
                                    <br />• Bấm <strong>Thêm trình kích hoạt (Add Trigger)</strong> ở góc dưới bên phải.
                                    <br />• <strong>Nếu dán trong Google Form:</strong> Chọn hàm <code>onFormSubmit</code>, Loại sự kiện: <em>Đang gửi biểu mẫu (On form submit)</em>.
                                    <br />• <strong>Nếu dán trong Google Sheet:</strong> Chọn hàm <code>onSheetSubmit</code>, Loại sự kiện: <em>Khi gửi biểu mẫu (On form submit)</em>.
                                    <br />• Bấm <strong>Lưu (Save)</strong> và cấp quyền Google là hoàn tất 100%!
                                </p>
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-primary" onClick={() => setShowGuide(false)}>Đã hiểu</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Chỉnh sửa Báo cáo trực cho Super Admin */}
            {editRecord && (
                <div className="modal-overlay open" onClick={() => !savingEdit && setEditRecord(null)}>
                    <div className="modal-box modal-lg" style={{ maxWidth: 740, borderRadius: 12, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
                        <form onSubmit={handleSaveEdit}>
                            <div className="modal-header" style={{ background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)', color: '#fff', padding: '16px 22px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem' }}>
                                        <i className="fas fa-edit"></i>
                                    </div>
                                    <div>
                                        <h3 className="modal-title" style={{ margin: 0, fontSize: '1.08rem', color: '#fff', fontWeight: 700 }}>
                                            Chỉnh sửa Báo cáo ca trực
                                        </h3>
                                        <div style={{ fontSize: '0.78rem', color: '#bfdbfe', marginTop: 2 }}>
                                            Quyền Super Admin • ID #{editRecord.id} • {editRecord.ma_phong}
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="modal-close"
                                    style={{ color: '#fff', opacity: 0.8 }}
                                    onClick={() => !savingEdit && setEditRecord(null)}
                                >
                                    &times;
                                </button>
                            </div>

                            <div className="modal-body" style={{ maxHeight: '72vh', overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
                                {/* Hàng 1: Ngày trực, Ca trực, Phòng */}
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-calendar-alt" style={{ marginRight: 6, color: '#2563eb' }}></i>Ngày báo cáo:
                                        </label>
                                        <input
                                            type="date"
                                            className="form-control"
                                            value={editForm.ngay}
                                            onChange={(e) => setEditForm({ ...editForm, ngay: e.target.value })}
                                            required
                                        />
                                    </div>

                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-clock" style={{ marginRight: 6, color: '#d97706' }}></i>Ca trực:
                                        </label>
                                        <select
                                            className="form-control form-select"
                                            value={editForm.ca_truc}
                                            onChange={(e) => setEditForm({ ...editForm, ca_truc: parseInt(e.target.value, 10) })}
                                        >
                                            <option value={0}>Ca Ăn trưa</option>
                                            <option value={1}>Ca Nghỉ trưa</option>
                                            <option value={2}>Ca Giám sát ATTP & Bếp ăn</option>
                                        </select>
                                    </div>

                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-door-open" style={{ marginRight: 6, color: '#10b981' }}></i>Mã phòng / Khu vực:
                                        </label>
                                        <input
                                            type="text"
                                            className="form-control"
                                            placeholder="VD: A20, E2, Toàn trường..."
                                            value={editForm.ma_phong}
                                            onChange={(e) => setEditForm({ ...editForm, ma_phong: e.target.value })}
                                            required
                                        />
                                    </div>
                                </div>

                                {/* Hàng 2: Họ tên GV trực, Sĩ số, Số HS phép, Số HS vắng */}
                                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: 14 }}>
                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-user-tie" style={{ marginRight: 6, color: '#7c3aed' }}></i>Giáo viên / Cán bộ trực:
                                        </label>
                                        <input
                                            type="text"
                                            className="form-control"
                                            placeholder="Nhập họ và tên giáo viên..."
                                            value={editForm.ho_ten_gv}
                                            onChange={(e) => setEditForm({ ...editForm, ho_ten_gv: e.target.value })}
                                            required
                                        />
                                    </div>

                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-users" style={{ marginRight: 6, color: '#0284c7' }}></i>Sĩ số:
                                        </label>
                                        <input
                                            type="text"
                                            className="form-control"
                                            placeholder="VD: 55/56"
                                            value={editForm.si_so}
                                            onChange={(e) => setEditForm({ ...editForm, si_so: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#b45309', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-file-medical" style={{ marginRight: 6, color: '#b45309' }}></i>HS phép:
                                        </label>
                                        <input
                                            type="number"
                                            min="0"
                                            className="form-control"
                                            value={editForm.so_hs_phep !== undefined ? editForm.so_hs_phep : 0}
                                            onChange={(e) => setEditForm({ ...editForm, so_hs_phep: parseInt(e.target.value, 10) || 0 })}
                                        />
                                    </div>

                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#be123c', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-user-times" style={{ marginRight: 6, color: '#be123c' }}></i>Số HS vắng:
                                        </label>
                                        <input
                                            type="number"
                                            min="0"
                                            className="form-control"
                                            value={editForm.so_hs_vang}
                                            onChange={(e) => setEditForm({ ...editForm, so_hs_vang: parseInt(e.target.value, 10) || 0 })}
                                        />
                                    </div>
                                </div>

                                {/* Danh sách học sinh vắng */}
                                <div className="form-group" style={{ margin: 0 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#be123c', margin: 0 }}>
                                            <i className="fas fa-list-ol" style={{ marginRight: 6 }}></i>Chi tiết Học sinh vắng (mỗi dòng 1 học sinh hoặc họ tên, lớp, lý do):
                                        </label>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-outline-secondary"
                                            style={{ fontSize: '0.74rem', padding: '1px 8px', borderRadius: 4 }}
                                            onClick={handleRecountVangFromText}
                                            title="Đếm số dòng để tự cập nhật Số HS vắng"
                                        >
                                            <i className="fas fa-calculator" style={{ marginRight: 4 }}></i>Tự đếm số vắng
                                        </button>
                                    </div>
                                    <textarea
                                        className="form-control"
                                        rows={3}
                                        placeholder="VD:&#10;Nguyễn Văn A - 10A1 (có phép)&#10;Trần Thị B - 10A2 (không phép)"
                                        value={editForm.danh_sach_vang}
                                        onChange={(e) => setEditForm({ ...editForm, danh_sach_vang: e.target.value })}
                                    />
                                </div>

                                {/* Học sinh vi phạm */}
                                <div className="form-group" style={{ margin: 0 }}>
                                    <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#b91c1c', marginBottom: 5, display: 'block' }}>
                                        <i className="fas fa-exclamation-triangle" style={{ marginRight: 6 }}></i>Học sinh vi phạm nề nếp / kỷ luật:
                                    </label>
                                    <textarea
                                        className="form-control"
                                        rows={2}
                                        placeholder="Nhập học sinh và hành vi vi phạm nếu có..."
                                        value={editForm.hs_vi_pham}
                                        onChange={(e) => setEditForm({ ...editForm, hs_vi_pham: e.target.value })}
                                    />
                                </div>

                                {/* Tình hình chung & Ghi chú */}
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-clipboard-check" style={{ marginRight: 6, color: '#10b981' }}></i>Tình hình nề nếp chung:
                                        </label>
                                        <input
                                            type="text"
                                            className="form-control"
                                            placeholder="VD: Bình thường, ổn định..."
                                            value={editForm.tinh_hinh}
                                            onChange={(e) => setEditForm({ ...editForm, tinh_hinh: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-group" style={{ margin: 0 }}>
                                        <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 5, display: 'block' }}>
                                            <i className="fas fa-comment-dots" style={{ marginRight: 6, color: '#6366f1' }}></i>Ghi chú / Kiến nghị:
                                        </label>
                                        <input
                                            type="text"
                                            className="form-control"
                                            placeholder="Ghi chú thêm nếu có..."
                                            value={editForm.ghi_chu}
                                            onChange={(e) => setEditForm({ ...editForm, ghi_chu: e.target.value })}
                                        />
                                    </div>
                                </div>

                                {/* VSAT Thực phẩm (Ca giám sát) */}
                                <div className="form-group" style={{ margin: 0 }}>
                                    <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#047857', marginBottom: 5, display: 'block' }}>
                                        <i className="fas fa-shield-alt" style={{ marginRight: 6, color: '#047857' }}></i>Ghi nhận Vệ sinh ATTP &amp; Bếp ăn (Ca giám sát):
                                    </label>
                                    <textarea
                                        className="form-control"
                                        rows={2}
                                        placeholder="VD: Đạt tiêu chuẩn, thức ăn đảm bảo nóng sốt, lưu mẫu đúng quy trình..."
                                        value={editForm.vsat_thuc_pham}
                                        onChange={(e) => setEditForm({ ...editForm, vsat_thuc_pham: e.target.value })}
                                    />
                                </div>
                            </div>

                            <div className="modal-footer" style={{ padding: '12px 24px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={() => setEditRecord(null)}
                                    disabled={savingEdit}
                                >
                                    Hủy
                                </button>
                                <button
                                    type="submit"
                                    className="btn btn-primary"
                                    style={{ minWidth: 120, background: '#2563eb', borderColor: '#2563eb' }}
                                    disabled={savingEdit}
                                >
                                    {savingEdit ? (
                                        <>
                                            <i className="fas fa-spinner fa-spin" style={{ marginRight: 6 }}></i>Đang lưu...
                                        </>
                                    ) : (
                                        <>
                                            <i className="fas fa-save" style={{ marginRight: 6 }}></i>Lưu thay đổi
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Hộp thoại xác nhận xóa ConfirmDialog (Không bị trình duyệt chặn như window.confirm) */}
            <ConfirmDialog
                open={Boolean(confirmDel)}
                title={confirmDel?.title || 'Xác nhận xóa'}
                message={confirmDel?.message || ''}
                confirmText="Xác nhận xóa"
                cancelText="Hủy"
                variant="danger"
                onConfirm={doDelete}
                onCancel={() => setConfirmDel(null)}
            />
        </div>
    );
}
