import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import api from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { useAlert } from '../../hooks/useAlert.jsx';
import { exportYTeExcel, exportYTePDF } from '../../utils/yTeExport';
import '../../styles/admin.css';

// Trích xuất ID giáo viên từ chuỗi QR (VD: "GV: GV016", "GV016", "GV: 16", "16")
function parseTeacherIdFromQr(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;
  const gvMatch = txt.match(/gv\s*[:#-]?\s*(?:gv)?0*(\d{1,5})\b/i);
  if (gvMatch) {
    const id = parseInt(gvMatch[1], 10);
    return Number.isInteger(id) && id > 0 ? id : null;
  }
  if (/^\d{1,5}$/.test(txt)) {
    const id = parseInt(txt, 10);
    return Number.isInteger(id) && id > 0 ? id : null;
  }
  return null;
}

// Phát âm thanh phản hồi khi quét QR (WebAudio)
function playQrBeep(type = 'success') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = type === 'success' ? 'sine' : 'triangle';
    osc.frequency.value = type === 'success' ? 880 : (type === 'info' ? 660 : 320);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // ignore audio errors
  }
}

// Chuyển YYYY-MM-DD → DD/MM/YYYY
const fmtDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const shiftDate = (baseIso, days) => {
  if (!baseIso) return '';
  const d = new Date(baseIso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const todayVN = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const DOW_NAMES = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

export default function DiemDanhGV() {
  const { user, systemStatus } = useAuth();
  const { showAlert, AlertUI } = useAlert();

  // Chỉ Admin, Super Admin và Quản lý mới được vào điểm danh GV (Học vụ không được phép)
  const isAllowed = Boolean(user && (user.is_admin || user.is_superuser || user.is_quan_ly) && !user.is_hoc_vu);

  const [date, setDate] = useState(todayVN);
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState([]);
  const [specialDutyList, setSpecialDutyList] = useState([]);
  const [yTeSaving, setYTeSaving] = useState(false);
  const [yTeExporting, setYTeExporting] = useState(false);
  const [yTeExportStart, setYTeExportStart] = useState(() => `${todayVN().slice(0, 7)}-01`);
  const [yTeExportEnd, setYTeExportEnd] = useState(() => todayVN());
  const [filterCa, setFilterCa] = useState('all'); // 'all', '0' (Ăn), '1' (Ngủ), 'y_te' (Y tế)
  const [filterStatus, setFilterStatus] = useState('all'); // 'all', 'comat', 'vang', 'thay'
  const [searchTerm, setSearchTerm] = useState('');
  
  // Quick Action confirming
  const [confirmAllOpen, setConfirmAllOpen] = useState(false);
  const [confirmAllSaving, setConfirmAllSaving] = useState(false);

  // ─── QR Scanner Điểm danh Giáo viên ───
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrTargetCa, setQrTargetCa] = useState('0'); // '0' (Ca Ăn) hoặc '1' (Ca Ngủ)
  const [qrCameraError, setQrCameraError] = useState('');
  const [qrManualInput, setQrManualInput] = useState('');
  const [qrLastFeedback, setQrLastFeedback] = useState(null); // { type: 'success'|'info'|'warning'|'error', text, time }
  const [qrHistory, setQrHistory] = useState([]);
  const [qrFacingMode, setQrFacingMode] = useState('environment');
  const qrScannerRef = useRef(null);
  const lastScannedRef = useRef({ code: '', ts: 0 });
  const qrProcessRef = useRef(null);

  // Fetch duty schedule for selected date
  const loadDayData = useCallback(async (selectedDate, silent = false) => {
    if (!isAllowed) return;
    if (!silent) setLoading(true);
    try {
      const res = await api.get(`/api/lichtruc/day/?ngay=${selectedDate}`);
      if (res.data?.ok) {
        setRecords(res.data.records || []);
        const spList = Array.isArray(res.data.special_duty_attendance)
          ? res.data.special_duty_attendance
          : (res.data.y_te_attendance ? [res.data.y_te_attendance] : []);
        setSpecialDutyList(spList);
      }
    } catch (err) {
      showAlert('Lỗi tải dữ liệu lịch trực: ' + (err.response?.data?.error || err.message), 'danger');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showAlert, isAllowed]);

  useEffect(() => {
    if (!isAllowed) return;
    loadDayData(date);
    if (date && date.length >= 7) {
      const [yStr, mStr] = date.split('-');
      const yNum = parseInt(yStr, 10);
      const mNum = parseInt(mStr, 10);
      if (yNum && mNum) {
        const lastD = new Date(yNum, mNum, 0).getDate();
        const capEnd = `${yStr}-${mStr}-${String(lastD).padStart(2, '0')}`;
        const today = todayVN();
        setYTeExportStart(`${yStr}-${mStr}-01`);
        setYTeExportEnd(capEnd > today && date.slice(0, 7) === today.slice(0, 7) ? today : capEnd);
      }
    }
  }, [date, loadDayData, isAllowed]);

  // Day label (e.g. Thứ Hai, 14/09/2026)
  const dayOfWeekLabel = useMemo(() => {
    if (!date) return '';
    try {
      const d = new Date(date + 'T00:00:00');
      const dow = DOW_NAMES[d.getDay()] || '';
      return `${dow}, ${fmtDate(date)}`;
    } catch {
      return fmtDate(date);
    }
  }, [date]);

  const isFutureDate = date > todayVN();

  // Navigation handlers
  const handlePrevDay = () => setDate(d => shiftDate(d, -1));
  const handleNextDay = () => {
    const next = shiftDate(date, 1);
    if (next > todayVN()) {
      showAlert('Không thể chuyển sang ngày chưa đến trong tương lai!', 'warning');
      return;
    }
    setDate(next);
  };
  const handleToday = () => setDate(todayVN());

  // Quick attendance toggle for one record
  const handleToggleStatus = async (record, newStatus) => {
    if (date > todayVN()) {
      showAlert('Không thể điểm danh cho ngày chưa đến trong tương lai!', 'warning');
      return;
    }
    try {
      // Optimistic update
      setRecords(prev => prev.map(r => r.id === record.id ? { ...r, xac_nhan_truc: newStatus } : r));

      const res = await api.post('/api/lichtruc/diem-danh/', {
        id: record.id,
        xac_nhan_truc: newStatus,
      });
      if (!res.data?.ok) {
        // Rollback
        loadDayData(date, true);
        showAlert(res.data?.error || 'Lỗi cập nhật điểm danh', 'danger');
      } else if (Array.isArray(res.data?.synced_ids) && res.data.synced_ids.length > 1) {
        const syncedSet = new Set(res.data.synced_ids);
        setRecords(prev => prev.map(r => syncedSet.has(r.id) ? { ...r, xac_nhan_truc: newStatus } : r));
      }
    } catch (err) {
      loadDayData(date, true);
      showAlert('Lỗi cập nhật điểm danh: ' + (err.response?.data?.error || err.message), 'danger');
    }
  };

  // Toggle điểm danh Y tế (Cô Mai Quỳnh Châu) hoặc Thiết bị điện (Thầy Trần Nhật Tân)
  const handleToggleSpecialDuty = async (targetItem, newCoMat, options = {}) => {
    if (date > todayVN()) {
      showAlert('Không thể điểm danh cho ngày chưa đến trong tương lai!', 'warning');
      return;
    }
    const loai = targetItem?.loai_cong_tac === 'thiet_bi' ? 'thiet_bi' : 'y_te';
    setYTeSaving(true);
    const prevList = specialDutyList;
    try {
      if (!options.clear) {
        setSpecialDutyList((prev) =>
          prev.map((sp) =>
            sp.loai_cong_tac === loai
              ? { ...sp, exists_in_db: true, co_mat: newCoMat }
              : sp
          )
        );
      }
      const res = await api.post('/api/lichtruc/y-te/diem-danh/', {
        ngay: date,
        loai_cong_tac: loai,
        co_mat: newCoMat,
        clear: Boolean(options.clear),
      });
      if (res.data?.ok) {
        const updated = res.data.item || res.data.y_te_attendance;
        if (updated) {
          setSpecialDutyList((prev) =>
            prev.map((sp) => (sp.loai_cong_tac === loai ? updated : sp))
          );
        }
        showAlert(res.data.message || 'Đã cập nhật điểm danh!', 'success');
      } else {
        setSpecialDutyList(prevList);
        showAlert(res.data?.error || 'Lỗi cập nhật điểm danh', 'danger');
      }
    } catch (err) {
      setSpecialDutyList(prevList);
      showAlert('Lỗi cập nhật điểm danh: ' + (err.response?.data?.error || err.message), 'danger');
    } finally {
      setYTeSaving(false);
    }
  };

  // Xuất Bảng chấm công Công tác Y tế và Công tác Thiết bị điện (bố cục giống bảng công GV, không cột Thành tiền)
  const handleExportYTe = async (format = 'excel') => {
    if (!yTeExportStart || !yTeExportEnd || yTeExportStart > yTeExportEnd) {
      showAlert('Vui lòng chọn khoảng ngày hợp lệ (Từ ngày <= Đến ngày)', 'warning');
      return;
    }
    setYTeExporting(true);
    try {
      const res = await api.get(`/api/baocao/y-te-chi-tiet/?tu_ngay=${yTeExportStart}&den_ngay=${yTeExportEnd}`);
      if (!res.data?.ok) {
        showAlert(res.data?.error || 'Không lấy được dữ liệu công Y tế & Thiết bị điện', 'danger');
        return;
      }
      const args = {
        tuNgay: yTeExportStart,
        denNgay: yTeExportEnd,
        yTeWorkDays: res.data.yTeWorkDays || res.data.workDays || [],
        yTeList: res.data.yTeList || [],
        systemStatus,
        quanLyName: res.data.quan_ly_name || '',
        keToanName: res.data.ke_toan_name || '',
        nguoiLap: user?.fullname?.trim() || user?.username || res.data.ke_toan_name || '',
        nguoiLapRole: (user?.role === 'ke_toan' || user?.is_ke_toan) ? 'KẾ TOÁN' : 'NGƯỜI LẬP BẢNG',
      };
      if (format === 'pdf') {
        exportYTePDF(args);
      } else {
        exportYTeExcel(args);
      }
    } catch (err) {
      showAlert('Lỗi xuất bảng chấm công: ' + (err.response?.data?.error || err.message), 'danger');
    } finally {
      setYTeExporting(false);
    }
  };

  // Quick attendance: All present
  const handleMarkAllPresent = async () => {
    if (date > todayVN()) {
      showAlert('Không thể điểm danh cho ngày chưa đến trong tương lai!', 'warning');
      return;
    }
    setConfirmAllSaving(true);
    try {
      const payload = {
        ngay: date,
        xac_nhan_truc: true,
      };
      if (filterCa === 'y_te') {
        payload.loai_truc = 'y_te';
      } else if (filterCa !== 'all') {
        payload.loai_truc = parseInt(filterCa, 10);
      }
      const res = await api.post('/api/lichtruc/diem-danh-all/', payload);
      if (res.data?.ok) {
        showAlert(res.data.message || `Đã điểm danh Có mặt thành công!`, 'success');
        await loadDayData(date, true);
        setConfirmAllOpen(false);
      }
    } catch (err) {
      showAlert('Lỗi: ' + (err.response?.data?.error || err.message), 'danger');
    } finally {
      setConfirmAllSaving(false);
    }
  };

  // Danh sách dòng Y tế & Thiết bị điện hiển thị theo bộ lọc
  const visibleSpecialRows = useMemo(() => {
    if (!Array.isArray(specialDutyList) || specialDutyList.length === 0) return [];
    if (filterCa === '0' || filterCa === '1') return [];

    return specialDutyList.filter((sp) => {
      const isActiveDay = Boolean(sp.has_boarding || sp.exists_in_db);
      if (filterCa === 'all' && !isActiveDay) return false;

      const isComat = sp.co_mat !== false;
      if (filterStatus === 'comat' && !isComat) return false;
      if (filterStatus === 'vang' && isComat) return false;
      if (filterStatus === 'thay') return false;

      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const hay = `${sp.ho_ten || ''} ${sp.nhiem_vu_label || ''} ${sp.loai_cong_tac === 'thiet_bi' ? 'thiet bi dien' : 'y te cham soc'}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [specialDutyList, filterCa, filterStatus, searchTerm]);

  // Filtered records
  const filteredRecords = useMemo(() => {
    if (filterCa === 'y_te') return [];
    return records.filter(r => {
      // Filter ca (Ăn / Ngủ)
      if (filterCa !== 'all' && r.loai_truc !== parseInt(filterCa, 10)) {
        return false;
      }

      const isSubstituted = Boolean(r.ma_gv_truc_thay_id || (r.ten_gv_truc_thay && r.ten_gv_truc_thay.trim()));
      const isComat = r.xac_nhan_truc !== false;

      // Filter status
      if (filterStatus === 'comat' && !isComat) return false;
      if (filterStatus === 'vang' && isComat) return false;
      if (filterStatus === 'thay' && !isSubstituted) return false;

      // Search term (Room, Teacher name, Substitute name)
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const phongMatch = r.ma_phong_id?.toLowerCase().includes(term);
        const gvMatch = r.giao_vien?.ho_ten?.toLowerCase().includes(term);
        const gvThayMatch = r.giao_vien_truc_thay?.ho_ten?.toLowerCase().includes(term);
        const tenNgoaiMatch = r.ten_gv_truc_thay?.toLowerCase().includes(term);
        if (!phongMatch && !gvMatch && !gvThayMatch && !tenNgoaiMatch) return false;
      }

      return true;
    });
  }, [records, filterCa, filterStatus, searchTerm]);

  // KPI calculations
  const stats = useMemo(() => {
    const activeSpecial = (specialDutyList || []).filter(sp => sp.has_boarding || sp.exists_in_db);
    const spComat = activeSpecial.filter(sp => sp.co_mat !== false).length;
    const spVang = activeSpecial.filter(sp => sp.co_mat === false).length;
    const total = records.length + activeSpecial.length;
    const comat = records.filter(r => r.xac_nhan_truc !== false).length + spComat;
    const vang = records.filter(r => r.xac_nhan_truc === false).length + spVang;
    const thay = records.filter(r => Boolean(r.ma_gv_truc_thay_id || (r.ten_gv_truc_thay && r.ten_gv_truc_thay.trim()))).length;
    return { total, comat, vang, thay };
  }, [records, specialDutyList]);



  // Xử lý điểm danh GV khi quét được mã QR (chỉ điểm danh Ca Ăn hoặc Ca Ngủ)
  const handleQrDecoded = useCallback(async (rawText) => {
    const cleanText = String(rawText || '').trim();
    if (!cleanText) return;

    const dedupeKey = `${qrTargetCa}::${cleanText}`;
    const now = Date.now();
    if (lastScannedRef.current.code === dedupeKey && now - lastScannedRef.current.ts < 2500) {
      return;
    }
    lastScannedRef.current = { code: dedupeKey, ts: now };

    const timeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const targetCaNum = qrTargetCa === '1' ? 1 : 0;
    const targetCaLabel = targetCaNum === 0 ? 'Ca Ăn' : 'Ca Ngủ';
    const pushFeedback = (type, text) => {
      playQrBeep(type === 'success' ? 'success' : (type === 'info' ? 'info' : 'warning'));
      const item = { type, text, time: timeStr, code: cleanText };
      setQrLastFeedback(item);
      setQrHistory((prev) => [item, ...prev].slice(0, 8));
    };

    if (date > todayVN()) {
      pushFeedback('warning', 'Không thể điểm danh cho ngày trong tương lai!');
      return;
    }

    const gvId = parseTeacherIdFromQr(cleanText);
    if (!gvId) {
      pushFeedback('error', `Mã QR không hợp lệ: "${cleanText}" (cần mã dạng GV: GV0xx)`);
      return;
    }

    const matchedRecords = records.filter((r) => {
      if (r.loai_truc !== targetCaNum) return false;
      const activeGvId = Number(r.ma_gv_truc_thay_id || r.ma_gv_id);
      return activeGvId === gvId;
    });

    if (matchedRecords.length === 0) {
      const otherCaNum = targetCaNum === 0 ? 1 : 0;
      const hasOtherCa = records.some((r) => r.loai_truc === otherCaNum && Number(r.ma_gv_truc_thay_id || r.ma_gv_id) === gvId);
      const hintStr = hasOtherCa ? ` (GV này có lịch ở: ${otherCaNum === 0 ? 'Ca Ăn' : 'Ca Ngủ'})` : '';
      pushFeedback('warning', `⚠️ Mã GV${String(gvId).padStart(3, '0')} không có lịch trực ${targetCaLabel} ngày ${fmtDate(date)}${hintStr}.`);
      return;
    }

    try {
      const updatedDetails = [];
      let anyNewlyMarked = false;
      let teacherName = `GV${String(gvId).padStart(3, '0')}`;

      for (const rec of matchedRecords) {
        teacherName = rec.ma_gv_truc_thay_id
          ? (rec.giao_vien_truc_thay?.ho_ten || teacherName)
          : (rec.giao_vien?.ho_ten || teacherName);
        const roomLabel = rec.ma_phong_id || '';
        updatedDetails.push(`${targetCaLabel}${roomLabel ? ` (${roomLabel})` : ''}`);

        if (rec.xac_nhan_truc !== true) {
          anyNewlyMarked = true;
          const res = await api.post('/api/lichtruc/diem-danh/', { id: rec.id, xac_nhan_truc: true });
          if (res.data?.ok) {
            const syncedSet = new Set(Array.isArray(res.data?.synced_ids) ? res.data.synced_ids : [rec.id]);
            setRecords((prev) => prev.map((r) => (syncedSet.has(r.id) ? { ...r, xac_nhan_truc: true } : r)));
          }
        }
      }

      const uniqueDetails = [...new Set(updatedDetails)].join(', ');
      if (anyNewlyMarked) {
        pushFeedback('success', `✅ Đã điểm danh Có mặt: ${teacherName} — ${uniqueDetails}`);
      } else {
        pushFeedback('info', `ℹ️ ${teacherName} (${uniqueDetails}) đã được điểm danh Có mặt trước đó.`);
      }
    } catch (err) {
      pushFeedback('error', `Lỗi điểm danh QR: ${err.response?.data?.error || err.message}`);
    }
  }, [date, records, qrTargetCa]);

  useEffect(() => {
    qrProcessRef.current = handleQrDecoded;
  }, [handleQrDecoded]);

  // Khởi chạy / dừng Camera quét QR khi mở/đóng Modal
  useEffect(() => {
    if (!qrModalOpen) return undefined;
    let isCancelled = false;
    let scannerInstance = null;

    const startCamera = async () => {
      setQrCameraError('');
      try {
        await new Promise((r) => setTimeout(r, 120));
        if (isCancelled) return;
        const el = document.getElementById('gv-qr-reader');
        if (!el) return;
        scannerInstance = new Html5Qrcode('gv-qr-reader');
        qrScannerRef.current = scannerInstance;
        await scannerInstance.start(
          { facingMode: qrFacingMode },
          { fps: 10, qrbox: { width: 230, height: 230 } },
          (decodedText) => {
            if (qrProcessRef.current) qrProcessRef.current(decodedText);
          },
          () => {}
        );
      } catch (err) {
        if (!isCancelled) {
          setQrCameraError(
            'Không thể mở camera (chưa cấp quyền hoặc thiết bị không có camera). Bạn vẫn có thể dùng máy quét cầm tay hoặc nhập mã GV bên dưới.'
          );
          console.warn('QR Camera error:', err);
        }
      }
    };

    startCamera();

    return () => {
      isCancelled = true;
      const inst = scannerInstance || qrScannerRef.current;
      qrScannerRef.current = null;
      if (inst) {
        inst.stop().then(() => inst.clear()).catch(() => {});
      }
    };
  }, [qrModalOpen, qrFacingMode]);

  if (user && !isAllowed) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="diemdanh-gv-page" style={{ paddingBottom: 60 }}>
      {AlertUI}

      {/* ─── HEADER ─── */}
      <div className="page-header" style={{ marginBottom: 20 }}>
        <div className="page-header-left">
          <div className="breadcrumb">
            <Link to="/">Dashboard</Link>
            <span className="breadcrumb-sep"><i className="fas fa-chevron-right"></i></span>
            <span style={{ color: 'var(--text-muted)' }}>Điểm danh</span>
            <span className="breadcrumb-sep"><i className="fas fa-chevron-right"></i></span>
            <span>Điểm danh Giáo viên</span>
          </div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <i className="fas fa-user-check" style={{ color: 'var(--primary)' }}></i>
            Điểm danh Giáo viên trực
          </h2>
          <p style={{ color: '#64748b', margin: '4px 0 0' }}>
            Quản lý điểm danh ca trực bán trú hàng ngày, xác nhận có mặt / vắng của giáo viên.
          </p>
        </div>

        <div className="page-header-actions" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <Link
            to="/lich-truc-admin"
            className="btn btn-ghost"
            style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem' }}
            title="Đến Phân công theo ngày để điều động trực thay"
          >
            <i className="fas fa-calendar-check" style={{ color: 'var(--primary)' }}></i>
            <span>Phân công theo Ngày</span>
          </Link>

          <button
            className="btn btn-primary"
            onClick={() => {
              if (filterCa === '0' || filterCa === '1') {
                setQrTargetCa(filterCa);
              } else {
                const now = new Date();
                const mins = now.getHours() * 60 + now.getMinutes();
                setQrTargetCa(mins >= 12 * 60 + 15 ? '1' : '0');
              }
              setQrLastFeedback(null);
              setQrModalOpen(true);
            }}
            disabled={loading || isFutureDate}
            title={isFutureDate ? 'Không thể điểm danh ngày chưa đến' : 'Mở camera quét mã QR trên thẻ giáo viên để điểm danh nhanh'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: isFutureDate ? '#94a3b8' : 'linear-gradient(135deg, #4338ca, #1e1b4b)',
              border: 'none',
              boxShadow: isFutureDate ? 'none' : '0 2px 6px rgba(67,56,202,0.32)',
              cursor: isFutureDate ? 'not-allowed' : 'pointer',
              opacity: isFutureDate ? 0.6 : 1,
            }}
          >
            <i className="fas fa-qrcode"></i>
            <span>Quét mã QR GV</span>
          </button>

          <button
            className="btn btn-primary"
            onClick={() => setConfirmAllOpen(true)}
            disabled={loading || (filterCa !== 'y_te' && records.length === 0) || isFutureDate}
            title={isFutureDate ? "Không thể điểm danh ngày chưa đến" : ""}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: isFutureDate ? '#94a3b8' : 'linear-gradient(135deg, #0284c7, #0ea5e9)',
              border: 'none',
              boxShadow: isFutureDate ? 'none' : '0 2px 6px rgba(14,165,233,0.3)',
              cursor: isFutureDate ? 'not-allowed' : 'pointer',
              opacity: isFutureDate ? 0.6 : 1
            }}
          >
            <i className="fas fa-check-double"></i>
            <span>Điểm danh tất cả có mặt</span>
          </button>
        </div>
      </div>

      {/* ─── DATE NAVIGATION & TOOLBAR ─── */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 12,
          padding: '14px 18px',
          boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
          border: '1px solid #e2e8f0',
          marginBottom: 20,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
        }}
      >
        {/* Date Navigator */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-ghost btn-sm"
            onClick={handlePrevDay}
            title="Ngày trước"
            style={{ width: 36, height: 36, padding: 0, borderRadius: 8, display: 'grid', placeItems: 'center' }}
          >
            <i className="fas fa-chevron-left"></i>
          </button>

          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <i className="fas fa-calendar-day" style={{ position: 'absolute', left: 12, color: 'var(--primary)', pointerEvents: 'none' }}></i>
            <input
              type="date"
              className="form-control"
              value={date}
              max={todayVN()}
              onChange={e => {
                if (!e.target.value) return;
                if (e.target.value > todayVN()) {
                  showAlert('Không thể chọn ngày trong tương lai! Chỉ thao tác với ngày hiện tại và quá khứ.', 'warning');
                  return;
                }
                setDate(e.target.value);
              }}
              style={{ paddingLeft: 34, fontWeight: 600, fontSize: '0.95rem', height: 38, width: 160 }}
            />
          </div>

          <button
            className="btn btn-ghost btn-sm"
            onClick={handleNextDay}
            disabled={date >= todayVN()}
            title={date >= todayVN() ? "Không thể chuyển sang ngày tương lai" : "Ngày sau"}
            style={{ width: 36, height: 36, padding: 0, borderRadius: 8, display: 'grid', placeItems: 'center', opacity: date >= todayVN() ? 0.4 : 1, cursor: date >= todayVN() ? 'not-allowed' : 'pointer' }}
          >
            <i className="fas fa-chevron-right"></i>
          </button>

          <button
            className={`btn btn-sm ${date === todayVN() ? 'btn-primary' : 'btn-ghost'}`}
            onClick={handleToday}
            style={{ height: 38, borderRadius: 8, fontWeight: 600 }}
          >
            Hôm nay
          </button>

          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#1e293b', marginLeft: 6 }}>
            {dayOfWeekLabel}
          </div>
        </div>

        {/* Search input */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 220, maxWidth: 360 }}>
          <div style={{ position: 'relative', width: '100%' }}>
            <i className="fas fa-search" style={{ position: 'absolute', left: 12, top: 12, color: '#94a3b8' }}></i>
            <input
              type="text"
              className="form-control"
              placeholder="Tìm theo phòng, tên GV..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={{ paddingLeft: 34, height: 38, borderRadius: 8 }}
            />
          </div>
        </div>
      </div>

      {/* Warning banner when isFutureDate */}
      {isFutureDate && (
        <div style={{
          background: '#fffbeb',
          border: '1px solid #fde68a',
          color: '#92400e',
          padding: '12px 18px',
          borderRadius: 10,
          marginBottom: 20,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          fontSize: '0.9rem',
          fontWeight: 600
        }}>
          <i className="fas fa-lock" style={{ fontSize: '1.2rem', color: '#d97706' }}></i>
          <span>Bạn đang xem ngày trong tương lai ({fmtDate(date)}). Không được phép thao tác điểm danh cho những ngày chưa đến.</span>
        </div>
      )}

      {/* ─── KPI SUMMARY CARDS ─── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 20 }}>
        {/* Card 1: Tổng ca */}
        <div style={{ background: '#fff', borderRadius: 12, padding: '16px 20px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ width: 48, height: 48, borderRadius: 10, background: '#eff6ff', color: '#2563eb', display: 'grid', placeItems: 'center', fontSize: '1.3rem' }}>
            <i className="fas fa-clipboard-list"></i>
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Tổng lượt trực</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#1e293b' }}>{stats.total}</div>
          </div>
        </div>

        {/* Card 2: Có mặt */}
        <div style={{ background: '#fff', borderRadius: 12, padding: '16px 20px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ width: 48, height: 48, borderRadius: 10, background: '#f0fdf4', color: '#16a34a', display: 'grid', placeItems: 'center', fontSize: '1.3rem' }}>
            <i className="fas fa-check-circle"></i>
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Đã có mặt</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#16a34a' }}>{stats.comat}</div>
          </div>
        </div>

        {/* Card 3: Vắng */}
        <div style={{ background: '#fff', borderRadius: 12, padding: '16px 20px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ width: 48, height: 48, borderRadius: 10, background: '#fef2f2', color: '#dc2626', display: 'grid', placeItems: 'center', fontSize: '1.3rem' }}>
            <i className="fas fa-times-circle"></i>
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Vắng trực</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#dc2626' }}>{stats.vang}</div>
          </div>
        </div>

        {/* Card 4: Trực thay */}
        <div style={{ background: '#fff', borderRadius: 12, padding: '16px 20px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ width: 48, height: 48, borderRadius: 10, background: '#fffbeb', color: '#d97706', display: 'grid', placeItems: 'center', fontSize: '1.3rem' }}>
            <i className="fas fa-exchange-alt"></i>
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Có trực thay</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#d97706' }}>{stats.thay}</div>
          </div>
        </div>
      </div>

      {/* ─── FILTER TABS & SUB-FILTERS ─── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        {/* Ca Trực Filter Tabs */}
        <div style={{ display: 'flex', gap: 8, background: '#e2e8f0', padding: 4, borderRadius: 10 }}>
          <button
            onClick={() => setFilterCa('all')}
            style={{
              border: 'none',
              padding: '6px 14px',
              borderRadius: 8,
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              background: filterCa === 'all' ? '#fff' : 'transparent',
              color: filterCa === 'all' ? '#0f172a' : '#64748b',
              boxShadow: filterCa === 'all' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            Tất cả các ca
          </button>
          <button
            onClick={() => setFilterCa('0')}
            style={{
              border: 'none',
              padding: '6px 14px',
              borderRadius: 8,
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: filterCa === '0' ? '#fff' : 'transparent',
              color: filterCa === '0' ? '#2563eb' : '#64748b',
              boxShadow: filterCa === '0' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <i className="fas fa-utensils"></i>
            Ca Ăn
          </button>
          <button
            onClick={() => setFilterCa('1')}
            style={{
              border: 'none',
              padding: '6px 14px',
              borderRadius: 8,
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: filterCa === '1' ? '#fff' : 'transparent',
              color: filterCa === '1' ? '#16a34a' : '#64748b',
              boxShadow: filterCa === '1' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <i className="fas fa-bed"></i>
            Ca Ngủ
          </button>
          <button
            onClick={() => setFilterCa('y_te')}
            style={{
              border: 'none',
              padding: '6px 14px',
              borderRadius: 8,
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: filterCa === 'y_te' ? '#fff' : 'transparent',
              color: filterCa === 'y_te' ? '#0f766e' : '#64748b',
              boxShadow: filterCa === 'y_te' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <i className="fas fa-briefcase-medical"></i>
            Y tế &amp; Thiết bị
          </button>
        </div>

        {/* Trạng thái filter buttons */}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600, marginRight: 4 }}>Trạng thái:</span>
          {[
            { id: 'all', label: 'Tất cả' },
            { id: 'comat', label: 'Có mặt', icon: 'fa-check-circle', color: '#16a34a' },
            { id: 'vang', label: 'Vắng', icon: 'fa-times-circle', color: '#dc2626' },
            { id: 'thay', label: 'Trực thay', icon: 'fa-exchange-alt', color: '#d97706' },
          ].map(btn => (
            <button
              key={btn.id}
              onClick={() => setFilterStatus(btn.id)}
              style={{
                border: '1px solid',
                borderColor: filterStatus === btn.id ? (btn.color || '#2563eb') : '#cbd5e1',
                background: filterStatus === btn.id ? (btn.color ? `${btn.color}15` : '#eff6ff') : '#fff',
                color: filterStatus === btn.id ? (btn.color || '#2563eb') : '#475569',
                padding: '5px 10px',
                borderRadius: 6,
                fontSize: '0.78rem',
                fontWeight: filterStatus === btn.id ? 700 : 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              {btn.icon && <i className={`fas ${btn.icon}`}></i>}
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* ─── THANH CÔNG CỤ XUẤT TÍNH CÔNG Y TẾ & LINK KẾ TOÁN (Khi chọn tab Y tế) ─── */}
      {filterCa === 'y_te' && (
        <div
          style={{
            background: 'linear-gradient(135deg, #f0fdfa 0%, #ffffff 100%)',
            borderRadius: 12,
            border: '1px solid #99f6e4',
            padding: '14px 18px',
            marginBottom: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#0f766e', fontSize: '0.95rem' }}>
              <i className="fas fa-notes-medical"></i>
              <span>Công tác Y tế (Cô Mai Quỳnh Châu — 70k) &amp; Công tác Thiết bị điện (Thầy Trần Nhật Tân — 100k)</span>
            </div>
            <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: 3 }}>
              Tách riêng với nhiệm vụ trực phòng / giám sát; dữ liệu CSDL tự động đồng bộ sang cột <strong>Y tế (70k)</strong> và <strong>Trực thiết bị (100k)</strong> trong Thống kê chi trả.
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="date"
              className="form-control"
              value={yTeExportStart}
              onChange={(e) => setYTeExportStart(e.target.value)}
              style={{ height: 34, fontSize: '0.82rem', width: 140 }}
              title="Từ ngày xuất công Y tế"
            />
            <span style={{ color: '#64748b', fontWeight: 600 }}>→</span>
            <input
              type="date"
              className="form-control"
              value={yTeExportEnd}
              onChange={(e) => setYTeExportEnd(e.target.value)}
              style={{ height: 34, fontSize: '0.82rem', width: 140 }}
              title="Đến ngày xuất công Y tế"
            />
            <button
              type="button"
              onClick={() => handleExportYTe('excel')}
              disabled={yTeExporting}
              className="btn btn-sm"
              style={{
                background: '#059669',
                color: '#fff',
                border: 'none',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 34,
                padding: '0 12px',
              }}
            >
              <i className={`fas ${yTeExporting ? 'fa-spinner fa-spin' : 'fa-file-excel'}`}></i>
              Xuất công Y tế (Excel)
            </button>
            <button
              type="button"
              onClick={() => handleExportYTe('pdf')}
              disabled={yTeExporting}
              className="btn btn-sm"
              style={{
                background: '#dc2626',
                color: '#fff',
                border: 'none',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 34,
                padding: '0 12px',
              }}
            >
              <i className={`fas ${yTeExporting ? 'fa-spinner fa-spin' : 'fa-file-pdf'}`}></i>
              Xuất công Y tế (PDF)
            </button>
          </div>
        </div>
      )}

      {/* ─── DUTY LIST TABLE / CARDS ─── */}
      <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 1px 4px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#64748b' }}>
            <i className="fas fa-spinner fa-spin" style={{ fontSize: '1.8rem', color: 'var(--primary)', marginBottom: 12 }}></i>
            <div style={{ fontWeight: 600 }}>Đang tải lịch trực ngày {fmtDate(date)}...</div>
          </div>
        ) : (filteredRecords.length === 0 && visibleSpecialRows.length === 0) ? (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8' }}>
            <i className="fas fa-calendar-times" style={{ fontSize: '2.5rem', marginBottom: 12, color: '#cbd5e1' }}></i>
            <div style={{ fontSize: '1rem', fontWeight: 600, color: '#64748b' }}>Không có ca trực nào phù hợp</div>
            <div style={{ fontSize: '0.85rem', marginTop: 4 }}>
              {records.length === 0
                ? `Ngày ${fmtDate(date)} chưa có lịch phân công trực hoặc đang là ngày nghỉ bán trú.`
                : 'Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm.'}
            </div>
            {records.length === 0 && (
              <Link to="/lich-truc-admin" className="btn btn-sm btn-ghost" style={{ marginTop: 14 }}>
                <i className="fas fa-calendar-check" style={{ marginRight: 6 }}></i>
                Đi đến trang Phân công theo Ngày
              </Link>
            )}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <th style={{ padding: '12px 16px', textAlign: 'left', width: 100 }}>Phòng</th>
                  <th style={{ padding: '12px 16px', textAlign: 'left', width: 160 }}>Ca & Nhiệm vụ</th>
                  <th style={{ padding: '12px 16px', textAlign: 'left' }}>Người trực thực tế</th>
                  <th style={{ padding: '12px 16px', textAlign: 'center', width: 240 }}>Trạng thái Điểm danh</th>
                </tr>
              </thead>
              <tbody>
                {visibleSpecialRows.map((sp) => {
                  const isTb = sp.loai_cong_tac === 'thiet_bi';
                  const isComat = sp.co_mat !== false;
                  const isNonBoardingEmpty = !sp.has_boarding && !sp.exists_in_db;
                  const accent = isTb ? '#0369a1' : '#0f766e';
                  const badgeBg = isTb ? '#e0f2fe' : '#ccfbf1';
                  const badgeBorder = isTb ? '#bae6fd' : '#99f6e4';
                  return (
                    <tr
                      key={`special-${sp.loai_cong_tac}`}
                      style={{
                        borderBottom: `1px solid ${badgeBg}`,
                        background: isNonBoardingEmpty
                          ? '#f8fafc'
                          : (isComat ? (isTb ? '#f0f9ff' : '#f0fdfa') : '#fef2f240'),
                        transition: 'background 0.15s ease',
                      }}
                    >
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{
                            width: 32,
                            height: 32,
                            borderRadius: 8,
                            background: badgeBg,
                            color: accent,
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 800,
                            fontSize: '0.85rem',
                          }}>
                            <i className={`fas ${isTb ? 'fa-bolt' : 'fa-briefcase-medical'}`}></i>
                          </span>
                          <span style={{ fontWeight: 800, fontSize: '0.88rem', color: accent }}>
                            {isTb ? 'THIẾT BỊ' : 'Y TẾ'}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span
                            style={{
                              alignSelf: 'flex-start',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              background: badgeBg,
                              color: accent,
                              border: `1px solid ${badgeBorder}`,
                            }}
                          >
                            <i className={`fas ${isTb ? 'fa-bolt' : 'fa-briefcase-medical'}`}></i>
                            {isTb ? 'Thiết bị điện (100k/ngày)' : 'Công tác Y tế (70k/ngày)'}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}>
                            <i className="fas fa-database" style={{ color: accent }}></i>
                            {isTb ? 'Đồng bộ cột Trực thiết bị' : 'Đồng bộ cột Y tế • Tách GS'}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 800, fontSize: '0.96rem', color: '#0f172a' }}>
                              {sp.ho_ten}
                            </span>
                            <span
                              style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: 4,
                                background: isNonBoardingEmpty
                                  ? '#e2e8f0'
                                  : (sp.exists_in_db ? '#d1fae5' : '#e0f2fe'),
                                color: isNonBoardingEmpty
                                  ? '#475569'
                                  : (sp.exists_in_db ? '#065f46' : '#0369a1'),
                              }}
                            >
                              {isNonBoardingEmpty
                                ? 'Chưa có lịch bán trú ngày này'
                                : (sp.exists_in_db ? 'Đã chấm công' : 'Mặc định theo ngày bán trú')}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>
                            {isTb ? 'Trực thiết bị điện, điều chỉnh máy lạnh hàng ngày' : 'Chăm sóc Y tế bán trú'}
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle', textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                          <div style={{ display: 'inline-flex', gap: 6, background: '#f1f5f9', padding: 4, borderRadius: 8 }}>
                            <button
                              onClick={() => handleToggleSpecialDuty(sp, true)}
                              disabled={isFutureDate || yTeSaving}
                              title={isFutureDate ? "Không thể điểm danh ngày chưa đến" : "Xác nhận Có mặt"}
                              style={{
                                border: 'none',
                                padding: '6px 14px',
                                borderRadius: 6,
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                cursor: isFutureDate ? 'not-allowed' : 'pointer',
                                opacity: isFutureDate ? 0.5 : 1,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                background: (!isNonBoardingEmpty && isComat) ? (isTb ? '#0284c7' : '#0d9488') : 'transparent',
                                color: (!isNonBoardingEmpty && isComat) ? '#ffffff' : '#64748b',
                                boxShadow: (!isNonBoardingEmpty && isComat) ? '0 1px 4px rgba(13,148,136,0.35)' : 'none',
                                transition: 'all 0.15s ease',
                              }}
                            >
                              <i className="fas fa-check-circle"></i>
                              Có mặt
                            </button>
                            <button
                              onClick={() => handleToggleSpecialDuty(sp, false)}
                              disabled={isFutureDate || yTeSaving}
                              title={isFutureDate ? "Không thể điểm danh ngày chưa đến" : "Đánh dấu Vắng"}
                              style={{
                                border: 'none',
                                padding: '6px 14px',
                                borderRadius: 6,
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                cursor: isFutureDate ? 'not-allowed' : 'pointer',
                                opacity: isFutureDate ? 0.5 : 1,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                background: (!isNonBoardingEmpty && !isComat) ? '#dc2626' : 'transparent',
                                color: (!isNonBoardingEmpty && !isComat) ? '#ffffff' : '#64748b',
                                boxShadow: (!isNonBoardingEmpty && !isComat) ? '0 1px 4px rgba(220,38,38,0.35)' : 'none',
                                transition: 'all 0.15s ease',
                              }}
                            >
                              <i className="fas fa-times-circle"></i>
                              Vắng
                            </button>
                          </div>
                          {!sp.has_boarding && sp.exists_in_db && !isFutureDate && (
                            <button
                              type="button"
                              onClick={() => handleToggleSpecialDuty(sp, false, { clear: true })}
                              disabled={yTeSaving}
                              title="Xóa ghi nhận thủ công cho ngày không bán trú"
                              style={{
                                border: '1px solid #cbd5e1',
                                background: '#fff',
                                color: '#64748b',
                                borderRadius: 6,
                                padding: '5px 8px',
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                              }}
                            >
                              Hủy
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredRecords.map((item) => {
                  const isCaAn = item.loai_truc === 0;
                  const isDiemDanh = item.nhiem_vu === 0;
                  const isComat = item.xac_nhan_truc !== false;

                  // Trực thay
                  const hasGvThay = Boolean(item.ma_gv_truc_thay_id);
                  const hasNgoaiThay = Boolean(item.ten_gv_truc_thay && item.ten_gv_truc_thay.trim());
                  const hasSubstitute = hasGvThay || hasNgoaiThay;

                  // Tên người trực thực tế (Primary display name)
                  const isNgoai = Boolean(!hasGvThay && hasNgoaiThay);
                  const actualName = hasGvThay
                    ? (item.giao_vien_truc_thay?.ho_ten || (hasNgoaiThay ? item.ten_gv_truc_thay.trim() : `GV #${item.ma_gv_truc_thay_id}`))
                    : hasNgoaiThay
                    ? item.ten_gv_truc_thay.trim()
                    : (item.giao_vien?.ho_ten || `GV #${item.ma_gv_id}`);

                  // Tên GV ban đầu được phân công
                  const originalTeacherName = item.giao_vien?.ho_ten || `GV #${item.ma_gv_id}`;

                  return (
                    <tr
                      key={item.id}
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        background: isComat ? '#ffffff' : '#fef2f220',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                      onMouseLeave={e => e.currentTarget.style.background = isComat ? '#ffffff' : '#fef2f220'}
                    >
                      {/* Phòng */}
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{
                            width: 32,
                            height: 32,
                            borderRadius: 8,
                            background: isCaAn ? '#eff6ff' : '#f0fdf4',
                            color: isCaAn ? '#2563eb' : '#16a34a',
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 800,
                            fontSize: '0.85rem'
                          }}>
                            <i className="fas fa-door-open"></i>
                          </span>
                          <span style={{ fontWeight: 800, fontSize: '0.95rem', color: '#1e293b' }}>
                            {item.ma_phong_id}
                          </span>
                        </div>
                      </td>

                      {/* Ca & Nhiệm vụ */}
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {/* Ca badge */}
                          <span
                            style={{
                              alignSelf: 'flex-start',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              background: isCaAn ? '#eff6ff' : '#f0fdf4',
                              color: isCaAn ? '#1d4ed8' : '#15803d',
                              border: `1px solid ${isCaAn ? '#bfdbfe' : '#bbf7d0'}`,
                            }}
                          >
                            <i className={`fas ${isCaAn ? 'fa-utensils' : 'fa-bed'}`}></i>
                            {isCaAn ? 'Ca Ăn' : 'Ca Ngủ'}
                          </span>

                          {/* Nhiệm vụ badge */}
                          <span style={{ fontSize: '0.75rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}>
                            <i className={`fas ${isDiemDanh ? 'fa-clipboard-check' : 'fa-eye'}`} style={{ color: isDiemDanh ? '#2563eb' : '#16a34a' }}></i>
                            {isDiemDanh ? 'Điểm danh' : 'Giám sát'}
                          </span>
                        </div>
                      </td>

                      {/* Người trực thực tế (RULE: Nếu trực thay, CHỈ hiện người trực thay, làm rõ thay ai) */}
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle' }}>
                        {hasSubstitute ? (
                          <div>
                            {/* Tên người trực thay (Primary) */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 800, fontSize: '1rem', color: '#b45309' }}>
                                {actualName}
                              </span>

                              {isNgoai ? (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    background: '#fef3c7',
                                    color: '#92400e',
                                    border: '1px solid #fde68a',
                                  }}
                                >
                                  <i className="fas fa-user-tag"></i>
                                  Ngoài DS
                                </span>
                              ) : (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    background: '#fffbeb',
                                    color: '#b45309',
                                    border: '1px solid #fde68a',
                                  }}
                                >
                                  <i className="fas fa-exchange-alt"></i>
                                  Trực thay
                                </span>
                              )}
                            </div>

                            {/* Dòng làm rõ: thay cho ai */}
                            <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 3, display: 'flex', alignItems: 'center', gap: 5 }}>
                              <i className="fas fa-exchange-alt" style={{ color: '#d97706', fontSize: '0.7rem' }}></i>
                              <span>Trực thay cho: <strong>{originalTeacherName}</strong></span>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#1e293b' }}>
                              {actualName}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: 2 }}>
                              Giáo viên chính thức
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Trạng thái Điểm danh (1-touch Toggle Buttons) */}
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle', textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: 6, background: '#f1f5f9', padding: 4, borderRadius: 8 }}>
                          {/* Nút Có mặt */}
                          <button
                            onClick={() => handleToggleStatus(item, true)}
                            disabled={isFutureDate}
                            title={isFutureDate ? "Không thể điểm danh ngày chưa đến" : "Xác nhận Có mặt"}
                            style={{
                              border: 'none',
                              padding: '6px 14px',
                              borderRadius: 6,
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              cursor: isFutureDate ? 'not-allowed' : 'pointer',
                              opacity: isFutureDate ? 0.5 : 1,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              background: isComat ? '#16a34a' : 'transparent',
                              color: isComat ? '#ffffff' : '#64748b',
                              boxShadow: isComat ? '0 1px 4px rgba(22,163,74,0.35)' : 'none',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <i className="fas fa-check-circle"></i>
                            Có mặt
                          </button>

                          {/* Nút Vắng */}
                          <button
                            onClick={() => handleToggleStatus(item, false)}
                            disabled={isFutureDate}
                            title={isFutureDate ? "Không thể điểm danh ngày chưa đến" : "Đánh dấu Vắng trực"}
                            style={{
                              border: 'none',
                              padding: '6px 14px',
                              borderRadius: 6,
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              cursor: isFutureDate ? 'not-allowed' : 'pointer',
                              opacity: isFutureDate ? 0.5 : 1,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              background: !isComat ? '#dc2626' : 'transparent',
                              color: !isComat ? '#ffffff' : '#64748b',
                              boxShadow: !isComat ? '0 1px 4px rgba(220,38,38,0.35)' : 'none',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <i className="fas fa-times-circle"></i>
                            Vắng
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>



      {/* ─── MODAL QUÉT MÃ QR ĐIỂM DANH GIÁO VIÊN ─── */}
      {qrModalOpen && (
        <div className="modal-overlay open" onClick={() => setQrModalOpen(false)}>
          <div className="modal-box" style={{ maxWidth: 520, width: '95%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <i className="fas fa-qrcode" style={{ color: '#4338ca' }}></i>
                Quét mã QR Điểm danh GV ({fmtDate(date)})
              </div>
              <button className="modal-close" onClick={() => setQrModalOpen(false)}>
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* BẮT BUỘC CHỌN CA TRỰC TRƯỚC KHI QUÉT (CHỈ CA ĂN HOẶC CA NGỦ) */}
              <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 10, padding: '10px 12px' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: 8 }}>
                  <i className="fas fa-clock" style={{ color: '#4338ca', marginRight: 6 }}></i>
                  Chọn ca cần điểm danh khi quét QR:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                  {[
                    { key: '0', label: 'Ca Ăn', icon: 'fa-utensils', activeBg: '#ea580c' },
                    { key: '1', label: 'Ca Ngủ', icon: 'fa-bed', activeBg: '#4338ca' },
                  ].map((opt) => {
                    const active = qrTargetCa === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setQrTargetCa(opt.key);
                          setQrLastFeedback(null);
                        }}
                        style={{
                          padding: '9px 8px',
                          borderRadius: 8,
                          border: active ? `2px solid ${opt.activeBg}` : '1.5px solid #cbd5e1',
                          background: active ? opt.activeBg : '#ffffff',
                          color: active ? '#ffffff' : '#334155',
                          fontWeight: 700,
                          fontSize: '0.84rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <i className={`fas ${opt.icon}`}></i>
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Khung Camera QR */}
              <div
                style={{
                  background: '#0f172a',
                  borderRadius: 12,
                  overflow: 'hidden',
                  position: 'relative',
                  minHeight: 240,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div id="gv-qr-reader" style={{ width: '100%' }} />
                {qrCameraError && (
                  <div style={{ padding: 20, textAlign: 'center', color: '#fde68a', fontSize: '0.86rem', lineHeight: 1.5 }}>
                    <i className="fas fa-video-slash fa-2x" style={{ marginBottom: 8, display: 'block' }}></i>
                    {qrCameraError}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
                  <i className="fas fa-info-circle"></i> Đưa mã QR trên Thẻ Bán Trú GV vào khung hình
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setQrFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
                  style={{ fontSize: '0.78rem', gap: 5 }}
                >
                  <i className="fas fa-sync-alt"></i> Đổi Camera ({qrFacingMode === 'environment' ? 'Sau' : 'Trước'})
                </button>
              </div>

              {/* Ô nhập tay / máy quét QR USB */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (qrManualInput.trim()) {
                    handleQrDecoded(qrManualInput.trim());
                    setQrManualInput('');
                  }
                }}
                style={{ display: 'flex', gap: 8 }}
              >
                <input
                  type="text"
                  className="form-control"
                  value={qrManualInput}
                  onChange={(e) => setQrManualInput(e.target.value)}
                  placeholder="Hoặc quét bằng máy cầm tay / nhập mã GV (VD: GV016)..."
                  style={{ flex: 1 }}
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ background: '#4338ca', borderColor: '#4338ca', whiteSpace: 'nowrap' }}
                >
                  <i className="fas fa-check"></i> Xác nhận
                </button>
              </form>

              {/* Kết quả quét gần nhất */}
              {qrLastFeedback && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: 10,
                    fontSize: '0.88rem',
                    fontWeight: 600,
                    background:
                      qrLastFeedback.type === 'success'
                        ? '#f0fdf4'
                        : qrLastFeedback.type === 'info'
                          ? '#eff6ff'
                          : qrLastFeedback.type === 'warning'
                            ? '#fffbeb'
                            : '#fef2f2',
                    border: `1px solid ${
                      qrLastFeedback.type === 'success'
                        ? '#86efac'
                        : qrLastFeedback.type === 'info'
                          ? '#93c5fd'
                          : qrLastFeedback.type === 'warning'
                            ? '#fcd34d'
                            : '#fca5a5'
                    }`,
                    color:
                      qrLastFeedback.type === 'success'
                        ? '#166534'
                        : qrLastFeedback.type === 'info'
                          ? '#1e40af'
                          : qrLastFeedback.type === 'warning'
                            ? '#92400e'
                            : '#991b1b',
                  }}
                >
                  <div>{qrLastFeedback.text}</div>
                  <div style={{ fontSize: '0.74rem', opacity: 0.75, marginTop: 2 }}>Lúc {qrLastFeedback.time}</div>
                </div>
              )}

              {/* Lịch sử vừa quét */}
              {qrHistory.length > 1 && (
                <div style={{ maxHeight: 130, overflowY: 'auto', borderTop: '1px solid #e2e8f0', paddingTop: 8 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: 4 }}>
                    LỊCH SỬ VỪA QUÉT ({qrHistory.length})
                  </div>
                  {qrHistory.slice(1).map((h, idx) => (
                    <div key={idx} style={{ fontSize: '0.78rem', color: '#475569', padding: '2px 0', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.text}</span>
                      <span style={{ color: '#94a3b8', flexShrink: 0 }}>{h.time}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setQrModalOpen(false)}>
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL CONFIRM: ĐIỂM DANH TẤT CẢ CÓ MẶT ─── */}
      {confirmAllOpen && (
        <div className="modal-overlay open" onClick={() => !confirmAllSaving && setConfirmAllOpen(false)}>
          <div className="modal-box" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <i className="fas fa-check-double" style={{ color: '#16a34a' }}></i>
                Xác nhận điểm danh tất cả
              </div>
              <button className="modal-close" onClick={() => !confirmAllSaving && setConfirmAllOpen(false)}>
                <i className="fas fa-times"></i>
              </button>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, color: '#334155' }}>
                Bạn có chắc chắn muốn điểm danh <strong>Có mặt</strong> cho toàn bộ giáo viên trực{' '}
                {filterCa === 'all' ? 'tất cả các ca' : (filterCa === '0' ? 'Ca Ăn' : (filterCa === '1' ? 'Ca Ngủ' : 'Y tế & Thiết bị điện (Cô Châu, Thầy Tân)'))} trong ngày{' '}
                <strong>{fmtDate(date)}</strong>?
              </p>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmAllOpen(false)}
                disabled={confirmAllSaving}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleMarkAllPresent}
                disabled={confirmAllSaving}
                style={{ background: '#16a34a', borderColor: '#16a34a', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                {confirmAllSaving && <i className="fas fa-spinner fa-spin"></i>}
                <span>Đồng ý có mặt tất cả</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
