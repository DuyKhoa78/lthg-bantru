import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import html2canvas from 'html2canvas';
import api from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { useAlert } from '../../hooks/useAlert.jsx';
import { resolveSchoolInfo } from '../../utils/schoolInfo';
import { escapeHtml, formatDateFileTag } from '../../utils/stringUtils';
import ConfirmDialog from '../../components/ConfirmDialog';
import '../../styles/admin.css';
import './ThucDon.css';

const p2 = (n) => String(n).padStart(2, '0');

const toDateStr = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}`;
};

const parseIsoLocal = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
};

const getMondayIso = (isoOrDate) => {
  const d = typeof isoOrDate === 'string' ? parseIsoLocal(isoOrDate) : new Date(isoOrDate);
  const dow = d.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff);
  return toDateStr(d);
};

const addDaysIso = (iso, days) => {
  const d = parseIsoLocal(iso);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
};

const fmtDM = (iso) => {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
};

const fmtDMY = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const fmtDMYDot = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
};

const DEFAULT_PRINT_NOTE =
  'Trong trường hợp có sự thay đổi thực đơn do nguồn cung thực phẩm bị ảnh hưởng bởi yếu tố bất khả kháng, Nhà trường sẽ thông báo kịp thời đến Quý phụ huynh và các em học sinh về các món ăn được phục vụ thay thế. Rất mong Quý phụ huynh và các em học sinh thông cảm.';

const fmtWeekRange = (mondayIso) => {
  if (!mondayIso) return '';
  const fri = addDaysIso(mondayIso, 4);
  return `${fmtDM(mondayIso)} – ${fmtDMY(fri)}`;
};

const getThuLabel = (iso) => {
  if (!iso) return '';
  const dow = parseIsoLocal(iso).getDay();
  const map = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  return map[dow] || '';
};

const normalizeKey = (val) =>
  String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();

const matchThuOffset = (text) => {
  const k = normalizeKey(text);
  if (!k) return -1;
  if (k.includes('thu 2') || k.includes('thu hai') || /\bt2\b/.test(k) || k === '2') return 0;
  if (k.includes('thu 3') || k.includes('thu ba') || /\bt3\b/.test(k) || k === '3') return 1;
  if (k.includes('thu 4') || k.includes('thu tu') || /\bt4\b/.test(k) || k === '4') return 2;
  if (k.includes('thu 5') || k.includes('thu nam') || /\bt5\b/.test(k) || k === '5') return 3;
  if (k.includes('thu 6') || k.includes('thu sau') || /\bt6\b/.test(k) || k === '6') return 4;
  return -1;
};

const parseExcelDateCell = (val, fallbackMonday, thuVal = '') => {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return toDateStr(val);
  }
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${p2(parsed.m)}-${p2(parsed.d)}`;
    }
  }
  const s = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // DD/MM/YYYY hoặc D/M/YY trong chuỗi (VD: "Thứ 2 (23/11/2026)" hoặc "23/11/2026")
  const dmyFull = s.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (dmyFull) {
    const dd = dmyFull[1].padStart(2, '0');
    const mm = dmyFull[2].padStart(2, '0');
    const yyyy = dmyFull[3].length === 2 ? `20${dmyFull[3]}` : dmyFull[3];
    return `${yyyy}-${mm}-${dd}`;
  }

  // DD/MM không có năm -> lấy năm từ fallbackMonday
  const dmyShort = s.match(/(\d{1,2})[/-](\d{1,2})/);
  if (dmyShort && fallbackMonday) {
    const year = fallbackMonday.slice(0, 4);
    const dd = dmyShort[1].padStart(2, '0');
    const mm = dmyShort[2].padStart(2, '0');
    return `${year}-${mm}-${dd}`;
  }

  const offset = matchThuOffset(thuVal || s);
  if (offset >= 0 && fallbackMonday) {
    return addDaysIso(fallbackMonday, offset);
  }
  return null;
};

const detectLoaiBuaClient = (rawLoai, ngayIso, monCanh, monXao) => {
  const k = normalizeKey(rawLoai);
  if (
    k === 'mon_nuoc' ||
    k.includes('khong com') ||
    k.includes('khong an com') ||
    k.includes('mon nuoc') ||
    k.includes('bun') ||
    k.includes('banh canh') ||
    k.includes('pho') ||
    k.includes('hu tieu') ||
    k.includes('doi vi')
  ) {
    return 'mon_nuoc';
  }
  if (k === 'com' || k.includes('an com') || k.includes('bua com')) {
    return 'com';
  }
  if (!k && ngayIso && parseIsoLocal(ngayIso).getDay() === 4 && !String(monCanh || '').trim() && !String(monXao || '').trim()) {
    return 'mon_nuoc';
  }
  return 'com';
};

/**
 * Đọc bảng tính Excel (hỗ trợ cả bảng dọc theo từng ngày và bảng ngang cột Thứ 2 – Thứ 6)
 */
const parseExcelSheetToMenus = (rows, fallbackMonday) => {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  // 1. Thử nhận diện bảng DỌC (bỏ qua các ô tiêu đề/hướng dẫn gộp ô dài > 55 ký tự)
  let verticalHeaderIdx = -1;
  let colMap = {};
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const candidateMap = {};
    const keys = (rows[i] || []).map((v) => {
      const raw = String(v ?? '').trim();
      if (!raw || raw.length > 55) return '';
      return normalizeKey(raw);
    });
    keys.forEach((k, idx) => {
      if (!k) return;
      if (k.includes('ngay') && candidateMap.ngay === undefined) candidateMap.ngay = idx;
      else if ((k === 'thu' || k.includes('thu trong tuan')) && candidateMap.thu === undefined) candidateMap.thu = idx;
      else if (k.includes('loai') && candidateMap.loai_bua === undefined) candidateMap.loai_bua = idx;
      else if ((k.includes('mon chinh') || k.includes('mon 1') || k.includes('mon man')) && candidateMap.mon_man === undefined) candidateMap.mon_man = idx;
      else if ((k.includes('mon phu') || k.includes('mon 2')) && candidateMap.mon_phu === undefined) candidateMap.mon_phu = idx;
      else if (k.includes('canh') && candidateMap.mon_canh === undefined) candidateMap.mon_canh = idx;
      else if ((k.includes('xao') || k.includes('rau')) && candidateMap.mon_xao === undefined) candidateMap.mon_xao = idx;
      else if (k.includes('ghi chu') && candidateMap.ghi_chu === undefined) candidateMap.ghi_chu = idx;
    });
    if (candidateMap.mon_man !== undefined && Object.keys(candidateMap).length >= 2) {
      verticalHeaderIdx = i;
      colMap = candidateMap;
      break;
    }
  }

  if (verticalHeaderIdx >= 0 && colMap.mon_man !== undefined) {
    const result = [];
    for (let r = verticalHeaderIdx + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const rawNgay = colMap.ngay !== undefined ? row[colMap.ngay] : '';
      const rawThu = colMap.thu !== undefined ? row[colMap.thu] : '';
      const ngay = parseExcelDateCell(rawNgay, fallbackMonday, rawThu);
      if (!ngay) continue;

      const monMan = String(colMap.mon_man !== undefined ? (row[colMap.mon_man] ?? '') : '').trim();
      const monPhu = String(colMap.mon_phu !== undefined ? (row[colMap.mon_phu] ?? '') : '').trim();
      const monCanh = String(colMap.mon_canh !== undefined ? (row[colMap.mon_canh] ?? '') : '').trim();
      const monXao = String(colMap.mon_xao !== undefined ? (row[colMap.mon_xao] ?? '') : '').trim();
      const ghiChu = String(colMap.ghi_chu !== undefined ? (row[colMap.ghi_chu] ?? '') : '').trim();
      const rawLoai = colMap.loai_bua !== undefined ? row[colMap.loai_bua] : '';
      const loaiBua = detectLoaiBuaClient(rawLoai, ngay, monCanh, monXao);

      if (monMan || monPhu || monCanh || monXao || ghiChu) {
        result.push({
          ngay,
          loai_bua: loaiBua,
          mon_man: monMan,
          mon_phu: monPhu,
          mon_canh: loaiBua === 'mon_nuoc' ? '' : monCanh,
          mon_xao: loaiBua === 'mon_nuoc' ? '' : monXao,
          ghi_chu: ghiChu,
        });
      }
    }
    if (result.length > 0) return result;
  }

  // 2. Fallback: Thử nhận diện bảng NGANG (các cột là Thứ 2..Thứ 6, các hàng là Món chính / Món phụ / Món canh / Món xào)
  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const row = rows[i] || [];
    const dayCols = [];
    row.forEach((cell, cIdx) => {
      const off = matchThuOffset(cell);
      if (off >= 0) {
        const parsedDate = parseExcelDateCell(cell, fallbackMonday, cell);
        if (parsedDate) {
          dayCols.push({ col: cIdx, ngay: parsedDate });
        }
      }
    });

    if (dayCols.length >= 2) {
      const byDate = {};
      dayCols.forEach(({ ngay }) => {
        byDate[ngay] = { ngay, loai_bua: '', mon_man: '', mon_phu: '', mon_canh: '', mon_xao: '', ghi_chu: '' };
      });

      for (let r = i + 1; r < rows.length; r++) {
        const cur = rows[r] || [];
        const labelKey = normalizeKey(cur[0] || cur[1]);
        let field = null;
        if (labelKey.includes('loai')) field = 'loai_bua';
        else if (labelKey.includes('mon chinh') || labelKey.includes('mon 1') || labelKey.includes('mon man')) field = 'mon_man';
        else if (labelKey.includes('mon phu') || labelKey.includes('mon 2')) field = 'mon_phu';
        else if (labelKey.includes('canh')) field = 'mon_canh';
        else if (labelKey.includes('xao') || labelKey.includes('rau')) field = 'mon_xao';
        else if (labelKey.includes('ghi chu')) field = 'ghi_chu';
        if (!field) continue;

        dayCols.forEach(({ col, ngay }) => {
          const val = String(cur[col] ?? '').trim();
          if (val) {
            byDate[ngay][field] = byDate[ngay][field] ? `${byDate[ngay][field]}, ${val}` : val;
          }
        });
      }

      return Object.values(byDate)
        .map((item) => {
          const loaiBua = detectLoaiBuaClient(item.loai_bua, item.ngay, item.mon_canh, item.mon_xao);
          return {
            ...item,
            loai_bua: loaiBua,
            mon_canh: loaiBua === 'mon_nuoc' ? '' : item.mon_canh,
            mon_xao: loaiBua === 'mon_nuoc' ? '' : item.mon_xao,
          };
        })
        .filter((x) => x.mon_man || x.mon_phu || x.mon_canh || x.mon_xao || x.ghi_chu);
    }
  }

  return [];
};

const THU_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6'];
const THU_FULL = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu'];

const EMPTY_DAY_FORM = {
  ngay: '',
  thu_label: '',
  loai_bua: 'com',
  mon_man: '',
  mon_phu: '',
  mon_canh: '',
  mon_xao: '',
  ghi_chu: '',
  existing_image: null,
  remove_image: false,
};

export default function ThucDon() {
  const { user, systemStatus } = useAuth();
  const { showAlert, AlertUI } = useAlert();
  const [searchParams, setSearchParams] = useSearchParams();

  const todayIso = useMemo(() => toDateStr(new Date()), []);
  const currentMondayIso = useMemo(() => getMondayIso(todayIso), [todayIso]);

  const initialMonday = useMemo(() => {
    const q = searchParams.get('tuan');
    if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) {
      return getMondayIso(q);
    }
    return currentMondayIso;
  }, [searchParams, currentMondayIso]);

  const [weekMonday, setWeekMonday] = useState(initialMonday);
  const [loading, setLoading] = useState(true);
  const [weekData, setWeekData] = useState(null);

  // Admin: Modal thêm/sửa 1 ngày
  const [dayModalOpen, setDayModalOpen] = useState(false);
  const [dayForm, setDayForm] = useState(EMPTY_DAY_FORM);
  const [dayImageFile, setDayImageFile] = useState(null);
  const [dayImagePreview, setDayImagePreview] = useState(null);
  const [savingDay, setSavingDay] = useState(false);
  const dayFileInputRef = useRef(null);

  // Admin: Modal nhập nhanh cả tuần
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkDays, setBulkDays] = useState([]);
  const [bulkTitle, setBulkTitle] = useState('');
  const [bulkNote, setBulkNote] = useState('');
  const [savingBulk, setSavingBulk] = useState(false);

  // Admin: Modal ảnh thực đơn chung cả tuần
  const [weekImgModalOpen, setWeekImgModalOpen] = useState(false);
  const [weekImgForm, setWeekImgForm] = useState({
    tieu_de: '',
    ghi_chu: '',
    existing_image: null,
    remove_image: false,
  });
  const [weekImageFile, setWeekImageFile] = useState(null);
  const [weekImagePreview, setWeekImagePreview] = useState(null);
  const [savingWeekImg, setSavingWeekImg] = useState(false);
  const weekFileInputRef = useRef(null);

  // Admin: Modal Import Excel
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [excelFileName, setExcelFileName] = useState('');
  const [excelPreviewItems, setExcelPreviewItems] = useState([]);
  const [excelOverwrite, setExcelOverwrite] = useState(true);
  const [excelError, setExcelError] = useState('');
  const [importingExcel, setImportingExcel] = useState(false);
  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const excelFileInputRef = useRef(null);

  // Confirm dialogs
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [copyConfirmOpen, setCopyConfirmOpen] = useState(false);
  const [copyOverwrite, setCopyOverwrite] = useState(false);
  const [copying, setCopying] = useState(false);

  // Lightbox xem ảnh phóng to
  const [lightbox, setLightbox] = useState(null);

  // Modal Xem trước & In / Xuất ảnh Thực đơn nằm ngang có watermark logo trường
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printIncludeFri, setPrintIncludeFri] = useState(false);
  const [printShowSign, setPrintShowSign] = useState(true);
  const [printNote, setPrintNote] = useState(DEFAULT_PRINT_NOTE);
  const [exportingImg, setExportingImg] = useState(false);
  const printSheetRef = useRef(null);

  const canEdit = Boolean(weekData?.can_edit ?? (user?.is_admin || user?.is_superuser || user?.can_quan_tri));

  const fetchWeekMenu = useCallback(async (mondayIso) => {
    setLoading(true);
    try {
      const res = await api.get(`/api/thuc-don/tuan?tuan=${mondayIso}`);
      if (res.data?.ok) {
        setWeekData(res.data);
      } else {
        showAlert(res.data?.error || 'Không thể tải dữ liệu thực đơn');
      }
    } catch (err) {
      showAlert(err.response?.data?.error || 'Lỗi kết nối máy chủ khi tải thực đơn');
    } finally {
      setLoading(false);
    }
  }, [showAlert]);

  useEffect(() => {
    fetchWeekMenu(weekMonday);
  }, [weekMonday, fetchWeekMenu]);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  useEffect(() => {
    return () => {
      if (dayImagePreview && dayImagePreview.startsWith('blob:')) {
        URL.revokeObjectURL(dayImagePreview);
      }
    };
  }, [dayImagePreview]);

  useEffect(() => {
    return () => {
      if (weekImagePreview && weekImagePreview.startsWith('blob:')) {
        URL.revokeObjectURL(weekImagePreview);
      }
    };
  }, [weekImagePreview]);

  const changeWeek = (nextMonday) => {
    const normalized = getMondayIso(nextMonday);
    setWeekMonday(normalized);
    setSearchParams({ tuan: normalized }, { replace: true });
  };

  // ── Mở modal thêm/sửa 1 ngày ──
  const openDayModal = (dayObj) => {
    const m = dayObj.menu || {};
    const defaultLoai = dayObj.thu_index === 3 ? 'mon_nuoc' : 'com';
    setDayForm({
      ngay: dayObj.ngay,
      thu_label: dayObj.thu_label,
      loai_bua: m.loai_bua || defaultLoai,
      mon_man: m.mon_man || '',
      mon_phu: m.mon_phu || '',
      mon_canh: m.mon_canh || '',
      mon_xao: m.mon_xao || '',
      ghi_chu: m.ghi_chu || '',
      existing_image: m.hinh_anh || null,
      remove_image: false,
    });
    setDayImageFile(null);
    setDayImagePreview(m.hinh_anh || null);
    setDayModalOpen(true);
  };

  const handleSelectDayFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showAlert('Vui lòng chọn file hình ảnh hợp lệ (JPG, PNG, WebP).', 'warning');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showAlert('Dung lượng ảnh tối đa là 10MB.', 'warning');
      return;
    }
    setDayImageFile(file);
    setDayImagePreview(URL.createObjectURL(file));
    setDayForm((prev) => ({ ...prev, remove_image: false }));
  };

  const handleSaveDay = async (e) => {
    e.preventDefault();
    const isNoRice = dayForm.loai_bua === 'mon_nuoc';
    const hasText = Boolean(
      dayForm.mon_man.trim() ||
      dayForm.mon_phu.trim() ||
      (!isNoRice && (dayForm.mon_canh.trim() || dayForm.mon_xao.trim())) ||
      dayForm.ghi_chu.trim()
    );
    const willHaveImage = Boolean(dayImageFile || (dayForm.existing_image && !dayForm.remove_image));
    if (!hasText && !willHaveImage) {
      showAlert('Vui lòng nhập ít nhất một món ăn, ghi chú hoặc chọn hình ảnh thực đơn.', 'warning');
      return;
    }

    setSavingDay(true);
    try {
      const fd = new FormData();
      fd.append('ngay', dayForm.ngay);
      fd.append('loai_bua', dayForm.loai_bua);
      fd.append('mon_man', dayForm.mon_man);
      fd.append('mon_phu', dayForm.mon_phu);
      fd.append('mon_canh', isNoRice ? '' : dayForm.mon_canh);
      fd.append('mon_xao', isNoRice ? '' : dayForm.mon_xao);
      fd.append('ghi_chu', dayForm.ghi_chu);
      fd.append('remove_image', dayForm.remove_image ? 'true' : 'false');
      if (dayImageFile) {
        fd.append('image', dayImageFile);
      }

      const res = await api.post('/api/thuc-don/ngay/save', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (res.data?.ok) {
        setDayModalOpen(false);
        await fetchWeekMenu(weekMonday);
        showAlert(`Đã lưu thực đơn ${dayForm.thu_label} (${fmtDM(dayForm.ngay)})!`, 'success');
      } else {
        showAlert(res.data?.error || 'Lưu thực đơn thất bại');
      }
    } catch (err) {
      showAlert(err.response?.data?.error || 'Không thể lưu thực đơn ngày');
    } finally {
      setSavingDay(false);
    }
  };

  // ── Xóa thực đơn 1 ngày ──
  const handleConfirmDeleteDay = async () => {
    if (!deleteTarget) return;
    try {
      const res = await api.post('/api/thuc-don/ngay/delete', { ngay: deleteTarget.ngay });
      if (res.data?.ok) {
        setDeleteTarget(null);
        await fetchWeekMenu(weekMonday);
        showAlert(`Đã xóa thực đơn ${deleteTarget.thu_label} (${fmtDM(deleteTarget.ngay)})`, 'success');
      } else {
        showAlert(res.data?.error || 'Xóa thất bại');
      }
    } catch (err) {
      showAlert(err.response?.data?.error || 'Không thể xóa thực đơn');
    }
  };

  // ── Mở modal nhập nhanh cả tuần ──
  const openBulkModal = () => {
    const daysSrc = weekData?.days || Array.from({ length: 5 }, (_, idx) => ({
      ngay: addDaysIso(weekMonday, idx),
      thu_index: idx,
      thu_label: THU_FULL[idx],
      menu: null,
    }));
    setBulkDays(
      daysSrc.map((d) => ({
        ngay: d.ngay,
        thu_index: d.thu_index,
        thu_label: d.thu_label,
        loai_bua: d.menu?.loai_bua || (d.thu_index === 3 ? 'mon_nuoc' : 'com'),
        mon_man: d.menu?.mon_man || '',
        mon_phu: d.menu?.mon_phu || '',
        mon_canh: d.menu?.mon_canh || '',
        mon_xao: d.menu?.mon_xao || '',
        ghi_chu: d.menu?.ghi_chu || '',
      }))
    );
    setBulkTitle(weekData?.week_menu?.tieu_de || `Thực đơn tuần ${fmtWeekRange(weekMonday)}`);
    setBulkNote(weekData?.week_menu?.ghi_chu || '');
    setBulkModalOpen(true);
  };

  const updateBulkField = (idx, field, val) => {
    setBulkDays((prev) => prev.map((item, i) => (i === idx ? { ...item, [field]: val } : item)));
  };

  const handleSaveBulk = async (e) => {
    e.preventDefault();
    setSavingBulk(true);
    try {
      const res = await api.post('/api/thuc-don/tuan/save-bulk', {
        tuan: weekMonday,
        tieu_de: bulkTitle,
        ghi_chu: bulkNote,
        days: bulkDays,
      });
      if (res.data?.ok) {
        setBulkModalOpen(false);
        await fetchWeekMenu(weekMonday);
        showAlert(res.data.message || 'Đã lưu thực đơn cả tuần!', 'success');
      } else {
        showAlert(res.data?.error || 'Lưu thực đơn tuần thất bại');
      }
    } catch (err) {
      showAlert(err.response?.data?.error || 'Lỗi lưu thực đơn cả tuần');
    } finally {
      setSavingBulk(false);
    }
  };

  // ── Modal Import Excel ──
  const openExcelModal = () => {
    setExcelFileName('');
    setExcelPreviewItems([]);
    setExcelOverwrite(true);
    setExcelError('');
    setExcelModalOpen(true);
  };

  const handleDownloadTemplate = async () => {
    setDownloadingTpl(true);
    try {
      const res = await api.get(`/api/thuc-don/excel-template?tuan=${weekMonday}`, {
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Mau_Thuc_Don_Ban_Tru_Tuan_${formatDateFileTag(weekMonday)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showAlert(err.response?.data?.error || 'Không thể tải file Excel mẫu');
    } finally {
      setDownloadingTpl(false);
    }
  };

  const handleSelectExcelFile = async (file) => {
    if (!file) return;
    setExcelError('');
    setExcelFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        setExcelError('File Excel không có sheet dữ liệu nào.');
        setExcelPreviewItems([]);
        return;
      }
      const sheet = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      const parsed = parseExcelSheetToMenus(rows, weekMonday);
      if (parsed.length === 0) {
        setExcelError('Không đọc được dòng thực đơn hợp lệ. Hãy kiểm tra tên cột (Ngày/Thứ, Món chính, Món phụ, Món canh, Món xào) hoặc tải file mẫu để nhập đúng chuẩn.');
        setExcelPreviewItems([]);
        return;
      }
      setExcelPreviewItems(parsed);
    } catch (err) {
      console.error('Parse Excel error:', err);
      setExcelError('Không thể đọc file Excel. Vui lòng chọn file .xlsx, .xls hoặc .csv hợp lệ.');
      setExcelPreviewItems([]);
    }
  };

  const togglePreviewLoaiBua = (idx) => {
    setExcelPreviewItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const nextLoai = item.loai_bua === 'mon_nuoc' ? 'com' : 'mon_nuoc';
        return {
          ...item,
          loai_bua: nextLoai,
          mon_canh: nextLoai === 'mon_nuoc' ? '' : item.mon_canh,
          mon_xao: nextLoai === 'mon_nuoc' ? '' : item.mon_xao,
        };
      })
    );
  };

  const removePreviewRow = (idx) => {
    setExcelPreviewItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleConfirmImportExcel = async () => {
    if (excelPreviewItems.length === 0) return;
    setImportingExcel(true);
    try {
      const res = await api.post('/api/thuc-don/import-excel', {
        tuan: weekMonday,
        overwrite: excelOverwrite,
        items: excelPreviewItems,
      });
      if (res.data?.ok) {
        setExcelModalOpen(false);
        const weeks = res.data.weeks_affected || [];
        if (weeks.length > 0 && !weeks.includes(weekMonday)) {
          changeWeek(weeks[0]);
        } else {
          await fetchWeekMenu(weekMonday);
        }
        showAlert(res.data.message || 'Import thực đơn thành công!', 'success');
      } else {
        showAlert(res.data?.error || 'Import thực đơn thất bại');
      }
    } catch (err) {
      showAlert(err.response?.data?.error || 'Lỗi khi import thực đơn từ Excel');
    } finally {
      setImportingExcel(false);
    }
  };

  // ── Mở modal ảnh thực đơn tuần ──
  const openWeekImageModal = () => {
    const wm = weekData?.week_menu || {};
    setWeekImgForm({
      tieu_de: wm.tieu_de || `Thực đơn tuần ${fmtWeekRange(weekMonday)}`,
      ghi_chu: wm.ghi_chu || '',
      existing_image: wm.hinh_anh || null,
      remove_image: false,
    });
    setWeekImageFile(null);
    setWeekImagePreview(wm.hinh_anh || null);
    setWeekImgModalOpen(true);
  };

  const handleSelectWeekFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showAlert('Vui lòng chọn file hình ảnh hợp lệ (JPG, PNG, WebP).', 'warning');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showAlert('Dung lượng ảnh tối đa là 10MB.', 'warning');
      return;
    }
    setWeekImageFile(file);
    setWeekImagePreview(URL.createObjectURL(file));
    setWeekImgForm((prev) => ({ ...prev, remove_image: false }));
  };

  const handleSaveWeekImage = async (e) => {
    e.preventDefault();
    setSavingWeekImg(true);
    try {
      const fd = new FormData();
      fd.append('tuan', weekMonday);
      fd.append('tieu_de', weekImgForm.tieu_de);
      fd.append('ghi_chu', weekImgForm.ghi_chu);
      fd.append('remove_image', weekImgForm.remove_image ? 'true' : 'false');
      if (weekImageFile) {
        fd.append('image', weekImageFile);
      }

      const res = await api.post('/api/thuc-don/tuan/upload-image', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (res.data?.ok) {
        setWeekImgModalOpen(false);
        await fetchWeekMenu(weekMonday);
        showAlert(res.data.message || 'Đã cập nhật ảnh thực đơn tuần!', 'success');
      } else {
        showAlert(res.data?.error || 'Lưu ảnh thực đơn tuần thất bại');
      }
    } catch (err) {
      showAlert(err.response?.data?.error || 'Không thể tải ảnh thực đơn tuần');
    } finally {
      setSavingWeekImg(false);
    }
  };

  // ── Sao chép tuần trước ──
  const handleCopyPrevWeek = async () => {
    setCopying(true);
    try {
      const res = await api.post('/api/thuc-don/tuan/copy-prev', {
        tuan: weekMonday,
        overwrite: copyOverwrite,
      });
      setCopyConfirmOpen(false);
      if (res.data?.ok) {
        await fetchWeekMenu(weekMonday);
        showAlert(res.data.message, 'success');
      } else {
        showAlert(res.data?.error || 'Không thể sao chép thực đơn tuần trước');
      }
    } catch (err) {
      setCopyConfirmOpen(false);
      showAlert(err.response?.data?.error || 'Lỗi sao chép thực đơn tuần trước', 'warning');
    } finally {
      setCopying(false);
    }
  };

  const visibleDays = useMemo(() => {
    if (!weekData?.days) return [];
    return weekData.days.filter((d) => {
      if (d.thu_index < 4) return true;
      return canEdit || weekData.show_t6 || d.has_content || d.has_duty;
    });
  }, [weekData, canEdit]);

  const filledDaysCount = useMemo(
    () => (weekData?.days || []).filter((d) => d.has_content).length,
    [weekData]
  );

  const myDutyLabels = useMemo(() => {
    if (!weekData?.days) return [];
    return weekData.days
      .filter((d) => d.has_duty)
      .map((d) => `${THU_SHORT[d.thu_index]} (${fmtDM(d.ngay)})`);
  }, [weekData]);

  const isCurrentWeek = weekMonday === currentMondayIso;
  const weekMenu = weekData?.week_menu || null;
  const canViewWeek = weekData?.can_view_week !== false;

  // Thông tin trường theo mốc ngày của tuần đang xem (từ 01/12/2026: Trường THCS và THPT Lê Thị Hồng Gấm, PHT: Huỳnh Đức Vịnh)
  const schoolInfo = useMemo(() => {
    const si = weekData?.school_info;
    if (si) {
      return {
        isNewPeriod: Boolean(si.is_new_period),
        namHoc: si.nam_hoc || systemStatus?.nam_hoc || '2026-2027',
        soGD: si.so_gd || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH',
        tenTruong: si.ten_truong || 'Trường THCS và THPT Lê Thị Hồng Gấm',
        tenTruongUpper: si.ten_truong_upper || 'TRƯỜNG THCS VÀ THPT LÊ THỊ HỒNG GẤM',
        chucVuKy: si.chuc_vu_ky || 'Phó Hiệu Trưởng',
        chucVuKyUpper: si.chuc_vu_ky_upper || 'PHÓ HIỆU TRƯỞNG',
        nguoiKy: si.nguoi_ky || 'Huỳnh Đức Vịnh',
        diaChi: si.dia_chi_truong || '147 Pasteur, Phường Xuân Hòa, TP. Hồ Chí Minh',
        maSoThue: si.ma_so_thue || '0305777633',
      };
    }
    return resolveSchoolInfo(systemStatus, addDaysIso(weekMonday, 4));
  }, [weekData, systemStatus, weekMonday]);

  const logoUrl = useMemo(() => {
    const base = import.meta.env.BASE_URL || '/';
    return `${window.location.origin}${base.endsWith('/') ? base : `${base}/`}logo.png`;
  }, []);

  const openPrintModal = () => {
    const friDay = (weekData?.days || []).find((d) => d.thu_index === 4);
    const hasFri = Boolean(weekData?.show_t6 || friDay?.has_content);
    setPrintIncludeFri(hasFri);
    setPrintShowSign(true);
    setPrintNote(weekMenu?.ghi_chu || DEFAULT_PRINT_NOTE);
    setPrintModalOpen(true);
  };

  const printDays = useMemo(() => {
    const all = weekData?.days || [];
    return all.filter((d) => d.thu_index < 4 || printIncludeFri);
  }, [weekData, printIncludeFri]);

  const printDateRangeLabel = useMemo(() => {
    if (printDays.length === 0) return `Từ ngày ${fmtDMYDot(weekMonday)} đến ngày ${fmtDMYDot(addDaysIso(weekMonday, 3))}`;
    const first = printDays[0].ngay;
    const last = printDays[printDays.length - 1].ngay;
    return `Từ ngày ${fmtDMYDot(first)} đến ngày ${fmtDMYDot(last)}`;
  }, [printDays, weekMonday]);

  const handlePrintLandscape = () => {
    const w = window.open('', '_blank', 'width=1180,height=780');
    if (!w) {
      showAlert('Trình duyệt đã chặn cửa sổ in popup. Vui lòng cho phép popup cho trang web này!', 'warning');
      return;
    }

    const now = new Date();
    const signDateText = `TP. Hồ Chí Minh, ngày ${p2(now.getDate())} tháng ${p2(now.getMonth() + 1)} năm ${now.getFullYear()}`;

    const rowsHtml = printDays.map((day) => {
      const m = day.menu || {};
      const isNoRice = m.loai_bua === 'mon_nuoc' || (!day.has_content && day.thu_index === 3);
      if (isNoRice) {
        const dishes = [m.mon_man, m.mon_phu].filter(Boolean).map((s) => escapeHtml(s)).join('<br>');
        return `
          <tr>
            <td class="col-thu">${escapeHtml(day.thu_label)}</td>
            <td class="col-ngay">${fmtDMY(day.ngay)}</td>
            <td colspan="4" class="col-norice">${dishes || '&nbsp;'}</td>
            <td class="col-note">${escapeHtml(m.ghi_chu || '')}</td>
          </tr>`;
      }
      return `
        <tr>
          <td class="col-thu">${escapeHtml(day.thu_label)}</td>
          <td class="col-ngay">${fmtDMY(day.ngay)}</td>
          <td>${escapeHtml(m.mon_man || '')}</td>
          <td>${escapeHtml(m.mon_phu || '')}</td>
          <td>${escapeHtml(m.mon_xao || '')}</td>
          <td>${escapeHtml(m.mon_canh || '')}</td>
          <td class="col-note">${escapeHtml(m.ghi_chu || '')}</td>
        </tr>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<title>Danh_Sach_Thuc_Don_Ban_Tru_Tuan_${formatDateFileTag(weekMonday)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm 12mm; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; background: #ffffff;
    font-family: "Times New Roman", "Be Vietnam Pro", Arial, serif;
    color: #111827;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .sheet {
    position: relative;
    width: 100%;
    min-height: 185mm;
    padding: 4mm 2mm;
    overflow: hidden;
  }
  .watermark {
    position: absolute;
    top: 56%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 280px;
    height: 280px;
    opacity: 0.11;
    z-index: 0;
    pointer-events: none;
    object-fit: contain;
  }
  .content { position: relative; z-index: 1; }
  .top-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    margin-bottom: 6px;
  }
  .school-left {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .school-logo {
    width: 56px;
    height: 56px;
    object-fit: contain;
    flex-shrink: 0;
  }
  .school-sogd {
    font-size: 9.5pt;
    font-weight: 700;
    color: #1e3a8a;
    text-transform: uppercase;
    letter-spacing: 0.2px;
  }
  .school-name {
    font-size: 12pt;
    font-weight: 800;
    color: #1d4ed8;
    text-transform: uppercase;
    margin-top: 1px;
  }
  .school-meta {
    font-size: 9.5pt;
    color: #1f2937;
    margin-top: 2px;
    line-height: 1.35;
  }
  .school-right {
    text-align: right;
    font-size: 9.5pt;
    color: #1e3a8a;
    line-height: 1.45;
  }
  .school-right .dept {
    font-weight: 800;
    font-size: 10.5pt;
    text-transform: uppercase;
  }
  .title-block {
    text-align: center;
    margin: 8px 0 12px;
  }
  .title-block h1 {
    margin: 0;
    font-size: 19pt;
    font-weight: 800;
    color: #dc2626;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .title-block .date-sub {
    margin-top: 3px;
    font-size: 11.5pt;
    font-style: italic;
    font-weight: 600;
    color: #111827;
  }
  table.menu-table {
    width: 100%;
    border-collapse: collapse;
    background: transparent;
    margin-top: 8px;
  }
  table.menu-table th {
    background: #e11d1d !important;
    color: #ffffff !important;
    font-weight: 700;
    font-size: 11pt;
    padding: 8px 8px;
    border: 1px solid #1f2937;
    text-align: center;
  }
  table.menu-table td {
    border: 1px solid #1f2937;
    padding: 13px 10px;
    font-size: 11pt;
    text-align: center;
    vertical-align: middle;
    background: transparent;
    line-height: 1.45;
    white-space: pre-line;
  }
  table.menu-table td.col-thu { width: 9%; font-weight: 600; white-space: nowrap; }
  table.menu-table td.col-ngay { width: 10%; white-space: nowrap; }
  table.menu-table td.col-norice { font-weight: 700; font-size: 12pt; color: #111827; }
  table.menu-table td.col-note { width: 11%; font-size: 10pt; font-style: italic; }
  .note-block {
    margin-top: 12px;
    font-size: 10pt;
    line-height: 1.5;
  }
  .note-block .note-title {
    font-weight: 700;
    text-decoration: underline;
    margin-bottom: 3px;
  }
  .note-block .note-body {
    font-style: italic;
    color: #1f2937;
  }
  .sig-row {
    display: flex;
    justify-content: flex-end;
    margin-top: 16px;
    padding-right: 24px;
  }
  .sig-box {
    text-align: center;
    min-width: 240px;
  }
  .sig-date { font-style: italic; font-size: 10pt; margin-bottom: 3px; }
  .sig-role { font-weight: 800; font-size: 11pt; text-transform: uppercase; }
  .sig-space { height: 54px; }
  .sig-name { font-weight: 800; font-size: 11.5pt; }
</style>
</head>
<body>
  <div class="sheet">
    <img src="${logoUrl}" alt="Watermark Logo" class="watermark" />
    <div class="content">
      <div class="top-header">
        <div class="school-left">
          <img src="${logoUrl}" alt="Logo trường" class="school-logo" />
          <div>
            <div class="school-sogd">${escapeHtml(schoolInfo.soGD)}</div>
            <div class="school-name">${escapeHtml(schoolInfo.tenTruongUpper)}</div>
            <div class="school-meta">
              Địa chỉ: ${escapeHtml(schoolInfo.diaChi)}
              ${schoolInfo.maSoThue ? `<br/>Mã số thuế: ${escapeHtml(schoolInfo.maSoThue)}` : ''}
            </div>
          </div>
        </div>
        <div class="school-right">
          <div class="dept">BỘ PHẬN QUẢN LÝ BÁN TRÚ</div>
          <div>Năm học: <strong>${escapeHtml(schoolInfo.namHoc)}</strong></div>
        </div>
      </div>

      <div class="title-block">
        <h1>DANH SÁCH THỰC ĐƠN BÁN TRÚ</h1>
        <div class="date-sub">${escapeHtml(printDateRangeLabel)}</div>
      </div>

      <table class="menu-table">
        <thead>
          <tr>
            <th>Thứ</th>
            <th>Ngày</th>
            <th>Món chính</th>
            <th>Món phụ</th>
            <th>Món xào</th>
            <th>Món canh</th>
            <th>Ghi chú</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      ${printNote.trim() ? `
      <div class="note-block">
        <div class="note-title">Ghi chú :</div>
        <div class="note-body">${escapeHtml(printNote.trim()).replace(/\n/g, '<br/>')}</div>
      </div>` : ''}

      ${printShowSign ? `
      <div class="sig-row">
        <div class="sig-box">
          <div class="sig-date">${escapeHtml(signDateText)}</div>
          <div class="sig-role">${escapeHtml(schoolInfo.chucVuKyUpper)}</div>
          <div class="sig-space"></div>
          <div class="sig-name">${escapeHtml(schoolInfo.nguoiKy)}</div>
        </div>
      </div>` : ''}
    </div>
  </div>
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 250);
    };
  </script>
</body>
</html>`;

    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  const handleDownloadMenuImage = async () => {
    if (!printSheetRef.current) return;
    setExportingImg(true);
    try {
      const canvas = await html2canvas(printSheetRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `Danh_Sach_Thuc_Don_Ban_Tru_Tuan_${formatDateFileTag(weekMonday)}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showAlert('Đã tải ảnh thực đơn nằm ngang có watermark logo trường!', 'success');
    } catch (err) {
      console.error('Export menu PNG error:', err);
      showAlert('Không thể xuất ảnh thực đơn. Bạn có thể dùng nút "In / Lưu PDF (A4 ngang)".');
    } finally {
      setExportingImg(false);
    }
  };

  return (
    <div className="td-page">
      {AlertUI}

      {/* ── Page Header (Gọn 1 hàng) ── */}
      <div className="page-header td-header-compact">
        <div className="page-header-left td-header-left">
          <div className="breadcrumb td-breadcrumb-compact">
            <Link to="/">Dashboard</Link>
            <span className="breadcrumb-sep"><i className="fas fa-chevron-right"></i></span>
            <span>Thực đơn bán trú</span>
          </div>
          <div className="td-title-row">
            <h2>
              <i className="fas fa-utensils" style={{ color: '#ea580c' }}></i>
              Thực đơn Bán trú
            </h2>
            <span className="td-title-hint">
              {canEdit
                ? 'Món chính • Món phụ • Món xào • Món canh (Thứ 5 đổi vị)'
                : 'Thực đơn bữa trưa hàng tuần cho GV trực bán trú'}
            </span>
          </div>
        </div>

        <div className="td-actions-bar">
          {!loading && canViewWeek && (
            <button
              type="button"
              className="btn btn-sm td-btn-print"
              onClick={openPrintModal}
              title="Xem trước, in A4 ngang hoặc tải ảnh thực đơn có watermark logo trường"
            >
              <i className="fas fa-print"></i> In thực đơn
            </button>
          )}
          {canEdit && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={openBulkModal}
                title="Nhập nhanh thực đơn cả tuần"
              >
                <i className="fas fa-edit"></i> Nhập tuần
              </button>
              <button
                type="button"
                className="btn btn-sm td-btn-soft-green"
                onClick={openExcelModal}
                title="Import thực đơn từ file Excel"
              >
                <i className="fas fa-file-excel"></i> Import Excel
              </button>
              <button
                type="button"
                className="btn btn-sm td-btn-soft-amber"
                onClick={openWeekImageModal}
                title="Tải ảnh bảng thực đơn tuần"
              >
                <i className="fas fa-image"></i> Ảnh tuần
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => { setCopyOverwrite(false); setCopyConfirmOpen(true); }}
                title="Sao chép thực đơn từ tuần liền trước sang tuần này"
              >
                <i className="fas fa-copy"></i> Copy tuần trước
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Week Navigation Bar (Gọn) ── */}
      <div className="td-week-bar">
        <div className="td-week-nav">
          <button
            type="button"
            className="btn btn-ghost btn-sm td-nav-btn"
            onClick={() => changeWeek(addDaysIso(weekMonday, -7))}
            title="Tuần trước"
          >
            <i className="fas fa-chevron-left"></i> Tuần trước
          </button>

          <div className="td-week-label-wrap">
            <i className="fas fa-calendar-week"></i>
            <span className="td-week-range">Tuần {fmtWeekRange(weekMonday)}</span>
            {isCurrentWeek && <span className="td-badge-current">Tuần này</span>}
          </div>

          <button
            type="button"
            className="btn btn-ghost btn-sm td-nav-btn"
            onClick={() => changeWeek(addDaysIso(weekMonday, 7))}
            title="Tuần sau"
          >
            Tuần sau <i className="fas fa-chevron-right"></i>
          </button>

          {!isCurrentWeek && (
            <button
              type="button"
              className="btn btn-outline btn-sm td-nav-btn"
              onClick={() => changeWeek(currentMondayIso)}
            >
              <i className="fas fa-calendar-day"></i> Tuần này
            </button>
          )}
        </div>

        {!loading && canViewWeek && (
          <div className="td-week-meta-pills">
            <span className="td-meta-pill info">
              <i className="fas fa-clipboard-list"></i>
              <strong>{filledDaysCount}/{visibleDays.length}</strong> ngày có thực đơn
            </span>
            {myDutyLabels.length > 0 && (
              <span className="td-meta-pill duty">
                <i className="fas fa-user-check"></i>
                Trực: <strong>{myDutyLabels.join(', ')}</strong>
              </span>
            )}
          </div>
        )}
      </div>

      {/* ── Main Content ── */}
      {loading ? (
        <div className="td-loading-box">
          <i className="fas fa-circle-notch fa-spin"></i>
          <p>Đang tải thực đơn tuần...</p>
        </div>
      ) : !canViewWeek ? (
        <div className="td-restricted-card">
          <div className="td-restricted-icon">
            <i className="fas fa-calendar-times"></i>
          </div>
          <h3>Tuần này Thầy/Cô không có lịch phân công trực</h3>
          <p>
            Thực đơn bán trú của mỗi tuần chỉ hiển thị cho các Giáo viên có lịch phân công trực trong tuần tương ứng.
          </p>
          <div className="td-restricted-actions">
            {weekData?.nearest_duty_week && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => changeWeek(weekData.nearest_duty_week)}
              >
                <i className="fas fa-calendar-check"></i>
                Đến tuần có lịch trực gần nhất ({fmtWeekRange(weekData.nearest_duty_week)})
              </button>
            )}
            <Link to="/lich-truc" className="btn btn-ghost">
              <i className="fas fa-calendar-alt"></i> Xem Lịch trực GV
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* ── Ảnh Thực Đơn Chung Cả Tuần (Poster) ── */}
          {(weekMenu?.hinh_anh || weekMenu?.tieu_de || weekMenu?.ghi_chu) ? (
            <div className="td-week-poster-card">
              <div className="td-week-poster-header">
                <div className="td-week-poster-title-group">
                  <div className="td-poster-icon">
                    <i className="fas fa-book-open"></i>
                  </div>
                  <div>
                    <h3>{weekMenu.tieu_de || `Bảng thực đơn tuần ${fmtWeekRange(weekMonday)}`}</h3>
                    {weekMenu.ghi_chu && <p className="td-week-poster-note">{weekMenu.ghi_chu}</p>}
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={openWeekImageModal}
                  >
                    <i className="fas fa-pen"></i> Sửa ảnh / ghi chú tuần
                  </button>
                )}
              </div>

              {weekMenu.hinh_anh && (
                <div
                  className="td-week-poster-img-wrap"
                  onClick={() => setLightbox({
                    src: weekMenu.hinh_anh,
                    title: weekMenu.tieu_de || `Thực đơn tuần ${fmtWeekRange(weekMonday)}`,
                    subtitle: weekMenu.ghi_chu || '',
                  })}
                  title="Bấm để phóng to ảnh thực đơn tuần"
                >
                  <img src={weekMenu.hinh_anh} alt="Ảnh thực đơn tuần" className="td-week-poster-img" />
                  <div className="td-img-zoom-badge">
                    <i className="fas fa-search-plus"></i> Bấm để phóng to
                  </div>
                </div>
              )}
            </div>
          ) : (canEdit && filledDaysCount === 0) ? (
            <div className="td-upload-prompt-bar">
              <div className="td-upload-prompt-left">
                <i className="fas fa-lightbulb"></i>
                <span>Tuần này chưa có thực đơn — chọn <strong>Import Excel</strong>, <strong>Nhập tuần</strong> hoặc <strong>Copy tuần trước</strong> để tạo nhanh.</span>
              </div>
            </div>
          ) : null}

          {/* ── Lưới Thực Đơn Từng Ngày (T2 – T6) ── */}
          {filledDaysCount === 0 && !weekMenu?.hinh_anh && !canEdit ? (
            <div className="td-empty-week-viewer">
              <div className="td-empty-icon">
                <i className="fas fa-utensils"></i>
              </div>
              <h3>Chưa có thực đơn cho tuần {fmtWeekRange(weekMonday)}</h3>
              <p>Ban Quản Lý chưa cập nhật thực đơn bữa trưa cho tuần này. Thầy/Cô vui lòng quay lại sau!</p>
            </div>
          ) : (
            <div className="td-days-grid">
              {visibleDays.map((day) => {
                const m = day.menu;
                const isNoRice = m ? m.loai_bua === 'mon_nuoc' : day.thu_index === 3;
                const shiftLabels = [];
                if (day.duty_shifts?.some((s) => s.loai_truc === 0)) shiftLabels.push('Trực Ăn');
                if (day.duty_shifts?.some((s) => s.loai_truc === 1)) shiftLabels.push('Trực Ngủ');

                return (
                  <div
                    key={day.ngay}
                    className={`td-day-card ${day.is_today ? 'is-today' : ''} ${day.has_duty ? 'has-duty' : ''} ${isNoRice && day.has_content ? 'is-no-rice' : ''} ${!day.has_content ? 'is-empty' : ''}`}
                  >
                    <div className="td-day-card-header">
                      <div className="td-day-date-group">
                        <span className="td-day-thu">{day.thu_label}</span>
                        <span className="td-day-date">{fmtDMY(day.ngay)}</span>
                      </div>

                      <div className="td-day-badges">
                        {day.is_today && (
                          <span className="td-pill-today">
                            <i className="fas fa-star"></i> Hôm nay
                          </span>
                        )}
                        {isNoRice && (day.has_content || day.thu_index === 3) && (
                          <span className="td-pill-norice" title="Ngày ăn bún, bánh canh, phở... không ăn cơm">
                            <i className="fas fa-utensils"></i> Không ăn cơm
                          </span>
                        )}
                        {day.has_duty && (
                          <span className="td-pill-duty" title={`Ca trực của bạn: ${shiftLabels.join(' & ')}`}>
                            <i className="fas fa-user-check"></i> {shiftLabels.join(' & ') || 'Có trực'}
                          </span>
                        )}
                        {day.thu_index === 4 && !weekData?.show_t6 && canEdit && (
                          <span className="td-pill-muted">T6 tùy chọn</span>
                        )}
                      </div>
                    </div>

                    <div className="td-day-card-body">
                      {!day.has_content ? (
                        <div className="td-day-empty-content">
                          <i className="fas fa-concierge-bell"></i>
                          <span>
                            {day.thu_index === 3
                              ? 'Thứ 5 (Bún, bánh canh... • Chưa cập nhật)'
                              : 'Chưa cập nhật thực đơn'}
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm td-btn-add-day"
                              onClick={() => openDayModal(day)}
                            >
                              <i className="fas fa-plus"></i> Thêm thực đơn
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="td-dishes-list">
                            {isNoRice ? (
                              <>
                                {m.mon_man && (
                                  <div className="td-dish-row dish-norice-1">
                                    <div className="td-dish-icon"><i className="fas fa-utensils"></i></div>
                                    <div className="td-dish-info">
                                      <span className="td-dish-label">
                                        {m.mon_phu ? 'Món 1 (Không ăn cơm)' : 'Món ăn (Không ăn cơm)'}
                                      </span>
                                      <div className="td-dish-value">{m.mon_man}</div>
                                    </div>
                                  </div>
                                )}
                                {m.mon_phu && (
                                  <div className="td-dish-row dish-norice-2">
                                    <div className="td-dish-icon"><i className="fas fa-concierge-bell"></i></div>
                                    <div className="td-dish-info">
                                      <span className="td-dish-label">Món 2 (Không ăn cơm)</span>
                                      <div className="td-dish-value">{m.mon_phu}</div>
                                    </div>
                                  </div>
                                )}
                              </>
                            ) : (
                              <>
                                {m.mon_man && (
                                  <div className="td-dish-row dish-man">
                                    <div className="td-dish-icon"><i className="fas fa-drumstick-bite"></i></div>
                                    <div className="td-dish-info">
                                      <span className="td-dish-label">Món chính</span>
                                      <div className="td-dish-value">{m.mon_man}</div>
                                    </div>
                                  </div>
                                )}

                                {m.mon_phu && (
                                  <div className="td-dish-row dish-phu">
                                    <div className="td-dish-icon"><i className="fas fa-egg"></i></div>
                                    <div className="td-dish-info">
                                      <span className="td-dish-label">Món phụ</span>
                                      <div className="td-dish-value">{m.mon_phu}</div>
                                    </div>
                                  </div>
                                )}

                                {m.mon_canh && (
                                  <div className="td-dish-row dish-canh">
                                    <div className="td-dish-icon"><i className="fas fa-mug-hot"></i></div>
                                    <div className="td-dish-info">
                                      <span className="td-dish-label">Món canh</span>
                                      <div className="td-dish-value">{m.mon_canh}</div>
                                    </div>
                                  </div>
                                )}

                                {m.mon_xao && (
                                  <div className="td-dish-row dish-xao">
                                    <div className="td-dish-icon"><i className="fas fa-leaf"></i></div>
                                    <div className="td-dish-info">
                                      <span className="td-dish-label">Món xào</span>
                                      <div className="td-dish-value">{m.mon_xao}</div>
                                    </div>
                                  </div>
                                )}
                              </>
                            )}

                            {m.ghi_chu && (
                              <div className="td-dish-note">
                                <i className="fas fa-sticky-note"></i>
                                <span>{m.ghi_chu}</span>
                              </div>
                            )}
                          </div>

                          {m.hinh_anh && (
                            <div
                              className="td-day-img-thumb-wrap"
                              onClick={() => setLightbox({
                                src: m.hinh_anh,
                                title: `Thực đơn ${day.thu_label}, ${fmtDMY(day.ngay)}`,
                                subtitle: m.mon_man || '',
                              })}
                              title="Bấm để xem ảnh phóng to"
                            >
                              <img src={m.hinh_anh} alt={`Thực đơn ${day.ngay}`} className="td-day-img-thumb" />
                              <span className="td-thumb-zoom-pill">
                                <i className="fas fa-expand-alt"></i> Xem ảnh
                              </span>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {canEdit && day.has_content && (
                      <div className="td-day-card-footer">
                        <span className="td-updated-by">
                          {m?.nguoi_cap_nhat_ten ? `Cập nhật: ${m.nguoi_cap_nhat_ten}` : ''}
                        </span>
                        <div className="td-card-actions">
                          <button
                            type="button"
                            className="btn-icon edit"
                            title="Chỉnh sửa thực đơn ngày này"
                            onClick={() => openDayModal(day)}
                          >
                            <i className="fas fa-pen"></i>
                          </button>
                          <button
                            type="button"
                            className="btn-icon delete"
                            title="Xóa thực đơn ngày này"
                            onClick={() => setDeleteTarget({ ngay: day.ngay, thu_label: day.thu_label })}
                          >
                            <i className="fas fa-trash"></i>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ═══════════════════════════════════════════════════════
          MODAL 1: THÊM / SỬA THỰC ĐƠN 1 NGÀY (ADMIN ONLY)
         ═══════════════════════════════════════════════════════ */}
      {dayModalOpen && canEdit && (
        <div className="modal-overlay open" onClick={(e) => { if (e.target === e.currentTarget && !savingDay) setDayModalOpen(false); }}>
          <div className="modal-box modal-lg td-modal-box">
            <div className="modal-header td-modal-header">
              <div className="modal-title">
                <i className="fas fa-utensils" style={{ color: '#ea580c', marginRight: 8 }}></i>
                Thực đơn {dayForm.thu_label} ({fmtDMY(dayForm.ngay)})
              </div>
              <button
                type="button"
                className="td-modal-close"
                onClick={() => !savingDay && setDayModalOpen(false)}
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handleSaveDay}>
              <div className="modal-body td-modal-body">
                {/* Chọn loại bữa: Cơm / Không ăn cơm */}
                <div className="td-meal-type-switcher">
                  <button
                    type="button"
                    className={`td-meal-type-btn ${dayForm.loai_bua !== 'mon_nuoc' ? 'active-com' : ''}`}
                    onClick={() => setDayForm((prev) => ({ ...prev, loai_bua: 'com' }))}
                  >
                    <i className="fas fa-drumstick-bite"></i>
                    <span>Bữa cơm (Chính, Phụ, Canh, Xào)</span>
                  </button>
                  <button
                    type="button"
                    className={`td-meal-type-btn ${dayForm.loai_bua === 'mon_nuoc' ? 'active-norice' : ''}`}
                    onClick={() => setDayForm((prev) => ({ ...prev, loai_bua: 'mon_nuoc' }))}
                  >
                    <i className="fas fa-utensils"></i>
                    <span>Không ăn cơm (Bún, bánh canh... 1–2 món)</span>
                  </button>
                </div>

                {dayForm.loai_bua === 'mon_nuoc' ? (
                  <div className="td-form-grid">
                    <div className="form-group">
                      <label className="form-label td-form-label">
                        <i className="fas fa-utensils" style={{ color: '#7c3aed' }}></i> Món 1 (Không ăn cơm)
                      </label>
                      <textarea
                        className="form-control td-textarea"
                        rows={2}
                        placeholder="VD: Bún bò Huế, Bánh canh cua, Hủ tiếu Nam Vang..."
                        value={dayForm.mon_man}
                        onChange={(e) => setDayForm({ ...dayForm, mon_man: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label td-form-label">
                        <i className="fas fa-concierge-bell" style={{ color: '#0d9488' }}></i> Món 2 (Tùy chọn — bỏ trống nếu chỉ 1 món)
                      </label>
                      <textarea
                        className="form-control td-textarea"
                        rows={2}
                        placeholder="VD: Bánh canh giò heo, Mì Quảng, Phở gà..."
                        value={dayForm.mon_phu}
                        onChange={(e) => setDayForm({ ...dayForm, mon_phu: e.target.value })}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="td-form-grid">
                    <div className="form-group">
                      <label className="form-label td-form-label">
                        <i className="fas fa-drumstick-bite" style={{ color: '#ea580c' }}></i> Món chính
                      </label>
                      <textarea
                        className="form-control td-textarea"
                        rows={2}
                        placeholder="VD: Thịt kho trứng cút, Cá basa kho tộ..."
                        value={dayForm.mon_man}
                        onChange={(e) => setDayForm({ ...dayForm, mon_man: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label td-form-label">
                        <i className="fas fa-egg" style={{ color: '#d97706' }}></i> Món phụ
                      </label>
                      <textarea
                        className="form-control td-textarea"
                        rows={2}
                        placeholder="VD: Chả cá chiên, Trứng chiên thịt bằm, Đậu hũ..."
                        value={dayForm.mon_phu}
                        onChange={(e) => setDayForm({ ...dayForm, mon_phu: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label td-form-label">
                        <i className="fas fa-mug-hot" style={{ color: '#0284c7' }}></i> Món canh
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="VD: Canh chua cá lóc, Canh bí đỏ thịt bằm..."
                        value={dayForm.mon_canh}
                        onChange={(e) => setDayForm({ ...dayForm, mon_canh: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label td-form-label">
                        <i className="fas fa-leaf" style={{ color: '#16a34a' }}></i> Món xào
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="VD: Cải thìa xào tỏi, Đậu que xào cà rốt..."
                        value={dayForm.mon_xao}
                        onChange={(e) => setDayForm({ ...dayForm, mon_xao: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                <div className="form-group" style={{ marginTop: 12 }}>
                  <label className="form-label td-form-label">
                    <i className="fas fa-sticky-note" style={{ color: '#64748b' }}></i> Ghi chú thêm (tùy chọn)
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="VD: Có suất ăn chay riêng, lưu ý học sinh dị ứng hải sản..."
                    value={dayForm.ghi_chu}
                    onChange={(e) => setDayForm({ ...dayForm, ghi_chu: e.target.value })}
                  />
                </div>

                {/* Upload ảnh thực đơn ngày */}
                <div className="form-group" style={{ marginTop: 14 }}>
                  <label className="form-label td-form-label">
                    <i className="fas fa-camera" style={{ color: '#d97706' }}></i> Ảnh thực đơn ngày (tùy chọn)
                  </label>

                  <input
                    ref={dayFileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      handleSelectDayFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />

                  {dayImagePreview ? (
                    <div className="td-upload-preview-box">
                      <img src={dayImagePreview} alt="Xem trước ảnh thực đơn" className="td-upload-preview-img" />
                      <div className="td-upload-preview-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => dayFileInputRef.current?.click()}
                        >
                          <i className="fas fa-sync-alt"></i> Đổi ảnh
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => {
                            setDayImageFile(null);
                            setDayImagePreview(null);
                            setDayForm((prev) => ({ ...prev, remove_image: true }));
                          }}
                        >
                          <i className="fas fa-trash"></i> Xóa ảnh
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="td-dropzone"
                      onClick={() => dayFileInputRef.current?.click()}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleSelectDayFile(e.dataTransfer.files?.[0]);
                      }}
                    >
                      <i className="fas fa-cloud-upload-alt"></i>
                      <span>Bấm để chọn ảnh hoặc kéo thả ảnh thực đơn vào đây</span>
                      <small>Hỗ trợ JPG, PNG, WebP (tự động tối ưu dung lượng)</small>
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-footer td-modal-footer">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setDayModalOpen(false)}
                  disabled={savingDay}
                >
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingDay}>
                  <i className={`fas ${savingDay ? 'fa-spinner fa-spin' : 'fa-save'}`}></i>
                  {savingDay ? 'Đang lưu...' : 'Lưu thực đơn'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════
          MODAL 2: NHẬP NHANH THỰC ĐƠN CẢ TUẦN (ADMIN ONLY)
         ═══════════════════════════════════════════════════════ */}
      {bulkModalOpen && canEdit && (
        <div className="modal-overlay open" onClick={(e) => { if (e.target === e.currentTarget && !savingBulk) setBulkModalOpen(false); }}>
          <div className="modal-box td-bulk-modal-box">
            <div className="modal-header td-modal-header">
              <div className="modal-title">
                <i className="fas fa-calendar-week" style={{ color: '#0284c7', marginRight: 8 }}></i>
                Nhập nhanh thực đơn cả tuần ({fmtWeekRange(weekMonday)})
              </div>
              <button
                type="button"
                className="td-modal-close"
                onClick={() => !savingBulk && setBulkModalOpen(false)}
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handleSaveBulk}>
              <div className="modal-body td-modal-body">
                <div className="td-form-grid" style={{ marginBottom: 16 }}>
                  <div className="form-group">
                    <label className="form-label td-form-label">Tiêu đề tuần (tùy chọn)</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder={`Thực đơn tuần ${fmtWeekRange(weekMonday)}`}
                      value={bulkTitle}
                      onChange={(e) => setBulkTitle(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label td-form-label">Ghi chú chung cả tuần (tùy chọn)</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="VD: Khẩu phần đảm bảo dinh dưỡng & VSATTP..."
                      value={bulkNote}
                      onChange={(e) => setBulkNote(e.target.value)}
                    />
                  </div>
                </div>

                <div className="td-bulk-days-list">
                  {bulkDays.map((d, idx) => {
                    const isNoRice = d.loai_bua === 'mon_nuoc';
                    return (
                      <div key={d.ngay} className={`td-bulk-day-row ${isNoRice ? 'is-norice' : ''}`}>
                        <div className="td-bulk-day-head">
                          <div className="td-bulk-day-title-left">
                            <strong>{d.thu_label}</strong>
                            <span>{fmtDMY(d.ngay)}</span>
                          </div>
                          <div className="td-bulk-type-toggle">
                            <button
                              type="button"
                              className={!isNoRice ? 'active-com' : ''}
                              onClick={() => updateBulkField(idx, 'loai_bua', 'com')}
                            >
                              Bữa cơm
                            </button>
                            <button
                              type="button"
                              className={isNoRice ? 'active-norice' : ''}
                              onClick={() => updateBulkField(idx, 'loai_bua', 'mon_nuoc')}
                            >
                              Không ăn cơm (Bún, bánh canh...)
                            </button>
                          </div>
                        </div>

                        {isNoRice ? (
                          <div className="td-bulk-day-inputs">
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Món 1 (VD: Bún bò Huế, Bánh canh cua...)"
                              value={d.mon_man}
                              onChange={(e) => updateBulkField(idx, 'mon_man', e.target.value)}
                            />
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Món 2 (tùy chọn — bỏ trống nếu chỉ 1 món)"
                              value={d.mon_phu}
                              onChange={(e) => updateBulkField(idx, 'mon_phu', e.target.value)}
                            />
                            <input
                              type="text"
                              className="form-control td-bulk-note-input"
                              placeholder="Ghi chú ngày (nếu có)"
                              value={d.ghi_chu}
                              onChange={(e) => updateBulkField(idx, 'ghi_chu', e.target.value)}
                            />
                          </div>
                        ) : (
                          <div className="td-bulk-day-inputs">
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Món chính"
                              value={d.mon_man}
                              onChange={(e) => updateBulkField(idx, 'mon_man', e.target.value)}
                            />
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Món phụ"
                              value={d.mon_phu}
                              onChange={(e) => updateBulkField(idx, 'mon_phu', e.target.value)}
                            />
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Món canh"
                              value={d.mon_canh}
                              onChange={(e) => updateBulkField(idx, 'mon_canh', e.target.value)}
                            />
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Món xào"
                              value={d.mon_xao}
                              onChange={(e) => updateBulkField(idx, 'mon_xao', e.target.value)}
                            />
                            <input
                              type="text"
                              className="form-control td-bulk-note-input"
                              placeholder="Ghi chú ngày (nếu có)"
                              value={d.ghi_chu}
                              onChange={(e) => updateBulkField(idx, 'ghi_chu', e.target.value)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="modal-footer td-modal-footer">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setBulkModalOpen(false)}
                  disabled={savingBulk}
                >
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingBulk}>
                  <i className={`fas ${savingBulk ? 'fa-spinner fa-spin' : 'fa-save'}`}></i>
                  {savingBulk ? 'Đang lưu...' : 'Lưu toàn bộ tuần'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════
          MODAL 3: IMPORT THỰC ĐƠN TỪ FILE EXCEL (ADMIN ONLY)
         ═══════════════════════════════════════════════════════ */}
      {excelModalOpen && canEdit && (
        <div className="modal-overlay open" onClick={(e) => { if (e.target === e.currentTarget && !importingExcel) setExcelModalOpen(false); }}>
          <div className="modal-box td-bulk-modal-box">
            <div className="modal-header td-modal-header">
              <div className="modal-title">
                <i className="fas fa-file-excel" style={{ color: '#16a34a', marginRight: 8 }}></i>
                Import Thực đơn từ File Excel
              </div>
              <button
                type="button"
                className="td-modal-close"
                onClick={() => !importingExcel && setExcelModalOpen(false)}
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="modal-body td-modal-body">
              <div className="td-excel-guide-bar">
                <div className="td-excel-guide-text">
                  <strong>Hướng dẫn nhanh:</strong> Hỗ trợ file <code>.xlsx</code>, <code>.xls</code>, <code>.csv</code> theo mẫu dọc (các cột: <em>Ngày, Thứ, Loại bữa, Món chính/Món 1, Món phụ/Món 2, Món canh, Món xào, Ghi chú</em>) hoặc bảng ngang (cột Thứ 2 – Thứ 6). Riêng Thứ 5 tự nhận chế độ <strong>Không ăn cơm</strong>.
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={handleDownloadTemplate}
                  disabled={downloadingTpl}
                >
                  <i className={`fas ${downloadingTpl ? 'fa-spinner fa-spin' : 'fa-download'}`}></i>
                  {downloadingTpl ? 'Đang tạo...' : 'Tải file mẫu Excel'}
                </button>
              </div>

              <input
                ref={excelFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                style={{ display: 'none' }}
                onChange={(e) => {
                  handleSelectExcelFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              <div
                className="td-dropzone td-excel-dropzone"
                onClick={() => excelFileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleSelectExcelFile(e.dataTransfer.files?.[0]);
                }}
              >
                <i className="fas fa-file-excel"></i>
                <span>
                  {excelFileName
                    ? `Đã chọn: ${excelFileName} (bấm để chọn file khác)`
                    : 'Bấm để chọn file Excel hoặc kéo thả file vào đây'}
                </span>
                <small>Đọc và xem trước dữ liệu ngay trước khi lưu vào hệ thống</small>
              </div>

              {excelError && (
                <div className="td-excel-error">
                  <i className="fas fa-exclamation-triangle"></i>
                  <span>{excelError}</span>
                </div>
              )}

              {excelPreviewItems.length > 0 && (
                <div className="td-excel-preview-section">
                  <div className="td-excel-preview-head">
                    <strong>
                      <i className="fas fa-table"></i> Xem trước dữ liệu ({excelPreviewItems.length} ngày)
                    </strong>
                    <label className="td-inline-check">
                      <input
                        type="checkbox"
                        checked={excelOverwrite}
                        onChange={(e) => setExcelOverwrite(e.target.checked)}
                      />
                      <span>Ghi đè ngày đã có thực đơn</span>
                    </label>
                  </div>

                  <div className="table-scroll td-excel-table-wrap">
                    <table className="data-table td-excel-table">
                      <thead>
                        <tr>
                          <th>Ngày / Thứ</th>
                          <th>Loại bữa</th>
                          <th>Món chính / Món 1</th>
                          <th>Món phụ / Món 2</th>
                          <th>Món canh</th>
                          <th>Món xào</th>
                          <th>Ghi chú</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {excelPreviewItems.map((item, idx) => {
                          const isNoRice = item.loai_bua === 'mon_nuoc';
                          return (
                            <tr key={`${item.ngay}_${idx}`} className={isNoRice ? 'td-row-norice' : ''}>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                <strong>{getThuLabel(item.ngay)}</strong>
                                <div style={{ fontSize: '0.76rem', color: '#64748b' }}>{fmtDMY(item.ngay)}</div>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className={`td-preview-type-pill ${isNoRice ? 'norice' : 'com'}`}
                                  onClick={() => togglePreviewLoaiBua(idx)}
                                  title="Bấm để chuyển đổi giữa Cơm và Không ăn cơm"
                                >
                                  {isNoRice ? 'Không cơm' : 'Bữa cơm'}
                                </button>
                              </td>
                              <td>{item.mon_man || '—'}</td>
                              <td>{item.mon_phu || '—'}</td>
                              <td>{isNoRice ? <span style={{ color: '#94a3b8' }}>—</span> : (item.mon_canh || '—')}</td>
                              <td>{isNoRice ? <span style={{ color: '#94a3b8' }}>—</span> : (item.mon_xao || '—')}</td>
                              <td>{item.ghi_chu || ''}</td>
                              <td>
                                <button
                                  type="button"
                                  className="btn-icon delete"
                                  title="Bỏ dòng này"
                                  onClick={() => removePreviewRow(idx)}
                                >
                                  <i className="fas fa-times"></i>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="modal-footer td-modal-footer">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setExcelModalOpen(false)}
                disabled={importingExcel}
              >
                Đóng
              </button>
              <button
                type="button"
                className="btn btn-success"
                disabled={importingExcel || excelPreviewItems.length === 0}
                onClick={handleConfirmImportExcel}
              >
                <i className={`fas ${importingExcel ? 'fa-spinner fa-spin' : 'fa-check'}`}></i>
                {importingExcel
                  ? 'Đang import...'
                  : `Import ${excelPreviewItems.length} ngày vào hệ thống`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════
          MODAL 4: TẢI ẢNH THỰC ĐƠN CHUNG CẢ TUẦN (ADMIN ONLY)
         ═══════════════════════════════════════════════════════ */}
      {weekImgModalOpen && canEdit && (
        <div className="modal-overlay open" onClick={(e) => { if (e.target === e.currentTarget && !savingWeekImg) setWeekImgModalOpen(false); }}>
          <div className="modal-box modal-lg td-modal-box">
            <div className="modal-header td-modal-header">
              <div className="modal-title">
                <i className="fas fa-image" style={{ color: '#d97706', marginRight: 8 }}></i>
                Ảnh & Thông tin Thực đơn Tuần ({fmtWeekRange(weekMonday)})
              </div>
              <button
                type="button"
                className="td-modal-close"
                onClick={() => !savingWeekImg && setWeekImgModalOpen(false)}
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handleSaveWeekImage}>
              <div className="modal-body td-modal-body">
                <div className="form-group">
                  <label className="form-label td-form-label">Tiêu đề thực đơn tuần</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder={`VD: Thực đơn tuần ${fmtWeekRange(weekMonday)}`}
                    value={weekImgForm.tieu_de}
                    onChange={(e) => setWeekImgForm({ ...weekImgForm, tieu_de: e.target.value })}
                  />
                </div>

                <div className="form-group" style={{ marginTop: 12 }}>
                  <label className="form-label td-form-label">Ghi chú chung tuần (tùy chọn)</label>
                  <textarea
                    className="form-control td-textarea"
                    rows={2}
                    placeholder="VD: Thực đơn áp dụng từ Thứ 2 đến Thứ 6..."
                    value={weekImgForm.ghi_chu}
                    onChange={(e) => setWeekImgForm({ ...weekImgForm, ghi_chu: e.target.value })}
                  />
                </div>

                <div className="form-group" style={{ marginTop: 14 }}>
                  <label className="form-label td-form-label">
                    <i className="fas fa-cloud-upload-alt" style={{ color: '#d97706' }}></i> Ảnh bảng thực đơn tuần
                  </label>

                  <input
                    ref={weekFileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      handleSelectWeekFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />

                  {weekImagePreview ? (
                    <div className="td-upload-preview-box">
                      <img src={weekImagePreview} alt="Ảnh thực đơn tuần" className="td-upload-preview-img tall" />
                      <div className="td-upload-preview-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => weekFileInputRef.current?.click()}
                        >
                          <i className="fas fa-sync-alt"></i> Chọn ảnh khác
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => {
                            setWeekImageFile(null);
                            setWeekImagePreview(null);
                            setWeekImgForm((prev) => ({ ...prev, remove_image: true }));
                          }}
                        >
                          <i className="fas fa-trash"></i> Xóa ảnh
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="td-dropzone"
                      onClick={() => weekFileInputRef.current?.click()}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleSelectWeekFile(e.dataTransfer.files?.[0]);
                      }}
                    >
                      <i className="fas fa-images"></i>
                      <span>Bấm để chọn ảnh hoặc kéo thả ảnh bảng thực đơn cả tuần vào đây</span>
                      <small>Ảnh sẽ hiển thị sắc nét cho tất cả GV có phân công trực trong tuần này</small>
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-footer td-modal-footer">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setWeekImgModalOpen(false)}
                  disabled={savingWeekImg}
                >
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingWeekImg}>
                  <i className={`fas ${savingWeekImg ? 'fa-spinner fa-spin' : 'fa-save'}`}></i>
                  {savingWeekImg ? 'Đang lưu...' : 'Lưu thực đơn tuần'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════
          MODAL 5: SAO CHÉP THỰC ĐƠN TUẦN TRƯỚC
         ═══════════════════════════════════════════════════════ */}
      {copyConfirmOpen && canEdit && (
        <div className="modal-overlay open" onClick={(e) => { if (e.target === e.currentTarget && !copying) setCopyConfirmOpen(false); }}>
          <div className="modal-box" style={{ maxWidth: 460 }}>
            <div className="modal-header td-modal-header">
              <div className="modal-title">
                <i className="fas fa-copy" style={{ color: '#0284c7', marginRight: 8 }}></i>
                Sao chép thực đơn từ tuần trước
              </div>
              <button type="button" className="td-modal-close" onClick={() => !copying && setCopyConfirmOpen(false)}>
                <i className="fas fa-times"></i>
              </button>
            </div>
            <div className="modal-body td-modal-body">
              <p style={{ margin: '0 0 12px', color: '#334155', lineHeight: 1.6 }}>
                Sao chép thực đơn từ tuần <strong>{fmtWeekRange(addDaysIso(weekMonday, -7))}</strong> sang tuần <strong>{fmtWeekRange(weekMonday)}</strong>?
              </p>
              <label className="td-checkbox-row">
                <input
                  type="checkbox"
                  checked={copyOverwrite}
                  onChange={(e) => setCopyOverwrite(e.target.checked)}
                />
                <span>Ghi đè lên các ngày đã có thực đơn trong tuần này</span>
              </label>
            </div>
            <div className="modal-footer td-modal-footer">
              <button type="button" className="btn btn-ghost" onClick={() => setCopyConfirmOpen(false)} disabled={copying}>
                Hủy
              </button>
              <button type="button" className="btn btn-primary" onClick={handleCopyPrevWeek} disabled={copying}>
                <i className={`fas ${copying ? 'fa-spinner fa-spin' : 'fa-copy'}`}></i>
                {copying ? 'Đang sao chép...' : 'Sao chép ngay'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════
          MODAL 6: XEM TRƯỚC & IN / XUẤT ẢNH THỰC ĐƠN NẰM NGANG (WATERMARK LOGO)
         ═══════════════════════════════════════════════════════ */}
      {printModalOpen && (
        <div className="modal-overlay open" onClick={(e) => { if (e.target === e.currentTarget && !exportingImg) setPrintModalOpen(false); }}>
          <div className="modal-box td-print-modal-box">
            <div className="modal-header td-modal-header">
              <div className="modal-title">
                <i className="fas fa-print" style={{ color: '#dc2626', marginRight: 8 }}></i>
                Xem trước & In Thực đơn Bán trú (Khổ ngang — Watermark Logo Trường)
              </div>
              <button
                type="button"
                className="td-modal-close"
                onClick={() => !exportingImg && setPrintModalOpen(false)}
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="modal-body td-modal-body">
              {/* Thanh tùy chọn nhanh trước khi in / tải ảnh */}
              <div className="td-print-controls">
                <div className="td-print-toggles">
                  <label className="td-inline-check">
                    <input
                      type="checkbox"
                      checked={printIncludeFri}
                      onChange={(e) => setPrintIncludeFri(e.target.checked)}
                    />
                    <span>Hiển thị Thứ Sáu</span>
                  </label>
                  <label className="td-inline-check">
                    <input
                      type="checkbox"
                      checked={printShowSign}
                      onChange={(e) => setPrintShowSign(e.target.checked)}
                    />
                    <span>Hiển thị chữ ký ({schoolInfo.chucVuKy} – {schoolInfo.nguoiKy})</span>
                  </label>
                </div>

                <div className="td-print-note-edit">
                  <label>Ghi chú cuối bảng:</label>
                  <input
                    type="text"
                    className="form-control"
                    value={printNote}
                    onChange={(e) => setPrintNote(e.target.value)}
                    placeholder="Nhập ghi chú hiển thị bên dưới bảng thực đơn..."
                  />
                </div>
              </div>

              {/* Tờ Thực đơn nằm ngang đúng chuẩn để xem trước & xuất ảnh PNG */}
              <div className="td-print-scroll-wrap">
                <div className="td-print-sheet" ref={printSheetRef}>
                  <img
                    src={logoUrl}
                    alt="Watermark Logo Trường"
                    className="td-print-watermark"
                    crossOrigin="anonymous"
                  />

                  <div className="td-print-sheet-inner">
                    {/* Header thông tin nhà trường */}
                    <div className="td-ps-top-header">
                      <div className="td-ps-school-left">
                        <img
                          src={logoUrl}
                          alt="Logo Trường"
                          className="td-ps-logo"
                          crossOrigin="anonymous"
                        />
                        <div>
                          <div className="td-ps-sogd">{schoolInfo.soGD}</div>
                          <div className="td-ps-school-name">{schoolInfo.tenTruongUpper}</div>
                          <div className="td-ps-school-meta">
                            <div>Địa chỉ: {schoolInfo.diaChi}</div>
                            {schoolInfo.maSoThue && <div>Mã số thuế: {schoolInfo.maSoThue}</div>}
                          </div>
                        </div>
                      </div>
                      <div className="td-ps-school-right">
                        <div className="td-ps-dept">BỘ PHẬN QUẢN LÝ BÁN TRÚ</div>
                        <div>Năm học: <strong>{schoolInfo.namHoc}</strong></div>
                      </div>
                    </div>

                    {/* Tiêu đề chính màu đỏ */}
                    <div className="td-ps-title-block">
                      <h2>DANH SÁCH THỰC ĐƠN BÁN TRÚ</h2>
                      <div className="td-ps-date-range">{printDateRangeLabel}</div>
                    </div>

                    {/* Bảng Thực đơn 7 cột (hàng tiêu đề đỏ, ngày không cơm gộp 4 cột) */}
                    <table className="td-ps-table">
                      <thead>
                        <tr>
                          <th style={{ width: '9%' }}>Thứ</th>
                          <th style={{ width: '10%' }}>Ngày</th>
                          <th style={{ width: '21%' }}>Món chính</th>
                          <th style={{ width: '19%' }}>Món phụ</th>
                          <th style={{ width: '15%' }}>Món xào</th>
                          <th style={{ width: '15%' }}>Món canh</th>
                          <th style={{ width: '11%' }}>Ghi chú</th>
                        </tr>
                      </thead>
                      <tbody>
                        {printDays.map((day) => {
                          const m = day.menu || {};
                          const isNoRice = m.loai_bua === 'mon_nuoc' || (!day.has_content && day.thu_index === 3);
                          if (isNoRice) {
                            const dishes = [m.mon_man, m.mon_phu].filter(Boolean);
                            return (
                              <tr key={day.ngay}>
                                <td className="td-ps-col-thu">{day.thu_label}</td>
                                <td className="td-ps-col-ngay">{fmtDMY(day.ngay)}</td>
                                <td colSpan={4} className="td-ps-col-norice">
                                  {dishes.length > 0 ? dishes.join('\n') : '\u00A0'}
                                </td>
                                <td className="td-ps-col-note">{m.ghi_chu || ''}</td>
                              </tr>
                            );
                          }
                          return (
                            <tr key={day.ngay}>
                              <td className="td-ps-col-thu">{day.thu_label}</td>
                              <td className="td-ps-col-ngay">{fmtDMY(day.ngay)}</td>
                              <td>{m.mon_man || ''}</td>
                              <td>{m.mon_phu || ''}</td>
                              <td>{m.mon_xao || ''}</td>
                              <td>{m.mon_canh || ''}</td>
                              <td className="td-ps-col-note">{m.ghi_chu || ''}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    {/* Ghi chú */}
                    {printNote.trim() && (
                      <div className="td-ps-note">
                        <div className="td-ps-note-title">Ghi chú :</div>
                        <div className="td-ps-note-text">{printNote.trim()}</div>
                      </div>
                    )}

                    {/* Chữ ký Phó Hiệu Trưởng / Giám Đốc */}
                    {printShowSign && (
                      <div className="td-ps-sign-row">
                        <div className="td-ps-sign-box">
                          <div className="td-ps-sign-date">
                            TP. Hồ Chí Minh, ngày {p2(new Date().getDate())} tháng {p2(new Date().getMonth() + 1)} năm {new Date().getFullYear()}
                          </div>
                          <div className="td-ps-sign-role">{schoolInfo.chucVuKyUpper}</div>
                          <div className="td-ps-sign-space"></div>
                          <div className="td-ps-sign-name">{schoolInfo.nguoiKy}</div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="modal-footer td-modal-footer">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setPrintModalOpen(false)}
                disabled={exportingImg}
              >
                Đóng
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={handleDownloadMenuImage}
                disabled={exportingImg}
              >
                <i className={`fas ${exportingImg ? 'fa-spinner fa-spin' : 'fa-download'}`}></i>
                {exportingImg ? 'Đang tạo ảnh...' : 'Tải ảnh Thực đơn (PNG ngang)'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handlePrintLandscape}
                disabled={exportingImg}
              >
                <i className="fas fa-print"></i> In / Lưu PDF (A4 ngang)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirm Xóa Thực Đơn Ngày ── */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa thực đơn ngày"
        message={deleteTarget ? `Bạn có chắc chắn muốn xóa toàn bộ thực đơn ${deleteTarget.thu_label} (${fmtDMY(deleteTarget.ngay)}) không?` : ''}
        confirmText="Xóa thực đơn"
        cancelText="Hủy"
        variant="danger"
        onConfirm={handleConfirmDeleteDay}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* ── Lightbox Xem Ảnh Phóng To ── */}
      {lightbox && (
        <div className="td-lightbox-backdrop" onClick={() => setLightbox(null)}>
          <div className="td-lightbox-content" onClick={(e) => e.stopPropagation()}>
            <div className="td-lightbox-header">
              <div>
                <h4>{lightbox.title}</h4>
                {lightbox.subtitle && <p>{lightbox.subtitle}</p>}
              </div>
              <button type="button" className="td-lightbox-close" onClick={() => setLightbox(null)} aria-label="Đóng">
                <i className="fas fa-times"></i>
              </button>
            </div>
            <div className="td-lightbox-img-area">
              <img src={lightbox.src} alt={lightbox.title} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
