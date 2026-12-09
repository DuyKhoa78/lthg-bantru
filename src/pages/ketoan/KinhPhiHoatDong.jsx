import { useCallback, useEffect, useMemo, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import api from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { resolveSchoolInfo } from '../../utils/schoolInfo';
import { docSoThanhChu } from '../../utils/stringUtils';
import './KinhPhiHoatDong.css';

const BASE = '/api/ketoan/kinh-phi-hoat-dong';
const SCHOOL_MONTHS = [9, 10, 11, 12, 1, 2, 3, 4, 5];

const DEFAULT_ACTIVITY_CFG = Object.freeze({
  bong_ban: {
    don_gia: 90000,
    ty_le_trich: 17,
    ty_le_hoa_don: 83,
    ty_le_thue_tndn: 2,
    ty_le_csvc: 5,
    tien_to_truong: 500000,
    so_lop_gvcn: 29,
    muc_gvcn_lop: 150000,
    tien_gvcn: 4350000,
  },
  tieng_anh: {
    don_gia: 200000,
    ty_le_trich: 15,
    ty_le_hoa_don: 85,
    ty_le_thue_tndn: 2,
    ty_le_csvc: 5,
    tien_to_truong: 500000,
    so_lop_gvcn: 29,
    muc_gvcn_lop: 150000,
    tien_gvcn: 4350000,
  },
  ai: {
    don_gia: 100000,
    ty_le_trich: 17,
    ty_le_hoa_don: 83,
    ty_le_thue_tndn: 2,
    ty_le_csvc: 5,
    tien_to_truong: 500000,
    so_lop_gvcn: 29,
    muc_gvcn_lop: 150000,
    tien_gvcn: 4350000,
  },
});

const ALL_ACTIVITIES = ['bong_ban', 'tieng_anh', 'ai'];

const money = (value) => `${Math.round(Number(value) || 0).toLocaleString('vi-VN')} đ`;
const numFmt = (value) => Math.round(Number(value) || 0).toLocaleString('vi-VN');
const activityLabel = (value) =>
  value === 'bong_ban' ? 'Bóng bàn' : value === 'ai' ? 'AI' : 'Tiếng Anh';
const activityFullLabel = (value) =>
  value === 'bong_ban'
    ? 'Câu lạc bộ Bóng bàn'
    : value === 'ai'
    ? 'Chương trình Trí tuệ nhân tạo (AI)'
    : 'Tiếng Anh người nước ngoài';
const activityIcon = (value) =>
  value === 'bong_ban' ? 'fa-table-tennis' : value === 'ai' ? 'fa-robot' : 'fa-language';
const statusLabel = (value) => (value === 'da_chot' ? 'Đã chốt' : 'Đang nhập');
const paymentTypeLabel = (value) =>
  value === 'bql' ? 'Ban quản lý' : value === 'to_truong' ? 'Tổ trưởng' : 'Hỗ trợ khác';
const dateLabel = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '—');
const getTodayVN = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const getCurrentSchoolMonthVN = () => {
  const m = parseInt(getTodayVN().split('-')[1], 10) || new Date().getMonth() + 1;
  return SCHOOL_MONTHS.includes(m) ? m : 9;
};

function parseCurrencyInput(str) {
  if (str === null || str === undefined) return 0;
  const raw = String(str).trim();
  if (!raw) return 0;
  const isNeg = raw.startsWith('-');
  const digits = raw.replace(/\D/g, '');
  if (!digits) return 0;
  const num = parseInt(digits, 10) || 0;
  return isNeg ? -num : num;
}

function formatInputMoney(val, allowNegative = false) {
  if (val === '' || val === null || val === undefined) return '';
  if (allowNegative && String(val) === '-') return '-';
  const n = Math.round(Number(val));
  if (Number.isNaN(n)) return '';
  if (n === 0) return '0';
  if (n < 0) return `-${Math.abs(n).toLocaleString('vi-VN')}`;
  return n.toLocaleString('vi-VN');
}

function ClearOnFocusMoneyInput({
  value,
  allowNegative = false,
  hideZeroWhenBlurred = false,
  placeholder = '0',
  disabled = false,
  className = '',
  title = '',
  onValueChange,
  onCommit,
}) {
  const [focused, setFocused] = useState(false);
  const [rawText, setRawText] = useState('');
  const [touched, setTouched] = useState(false);
  const [prevValue, setPrevValue] = useState(0);

  const numVal = Math.round(Number(value) || 0);
  const blurredDisplay =
    hideZeroWhenBlurred && numVal === 0 ? '' : formatInputMoney(numVal, allowNegative);

  return (
    <input
      type="text"
      inputMode={allowNegative ? 'text' : 'numeric'}
      disabled={disabled}
      title={title || undefined}
      className={`kphd-num-input ${className}`.trim()}
      placeholder={
        focused
          ? prevValue !== 0
            ? formatInputMoney(prevValue, allowNegative)
            : placeholder
          : placeholder
      }
      value={focused && !disabled ? rawText : blurredDisplay}
      onFocus={() => {
        if (disabled) return;
        setPrevValue(numVal);
        setFocused(true);
        setRawText('');
        setTouched(false);
      }}
      onKeyDown={(e) => {
        if ((e.key === 'Backspace' || e.key === 'Delete') && rawText === '') {
          setTouched(true);
          setPrevValue(0);
          if (onValueChange) onValueChange(0);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => {
        const v = e.target.value;
        setTouched(true);
        if (v === '') {
          setRawText('');
          if (onValueChange) onValueChange(0);
          return;
        }
        if (allowNegative && v === '-') {
          setRawText('-');
          if (onValueChange) onValueChange(0);
          return;
        }
        const parsed = allowNegative
          ? parseCurrencyInput(v)
          : Math.max(0, parseCurrencyInput(v));
        setRawText(parsed === 0 && v.trim() !== '0' ? '' : formatInputMoney(parsed, allowNegative));
        if (onValueChange) onValueChange(parsed);
      }}
      onBlur={() => {
        setFocused(false);
        if (!touched) {
          if (onValueChange) onValueChange(prevValue);
          return;
        }
        const finalNum =
          rawText === '' || rawText === '-'
            ? 0
            : allowNegative
              ? parseCurrencyInput(rawText)
              : Math.max(0, parseCurrencyInput(rawText));
        if (onValueChange) onValueChange(finalNum);
        if (onCommit && finalNum !== prevValue) onCommit(finalNum);
      }}
    />
  );
}

function ClearOnFocusNumberInput({
  value,
  allowDecimal = false,
  allowEmpty = false,
  min = 0,
  required = false,
  placeholder = '0',
  disabled = false,
  className = '',
  title,
  onValueChange,
  onCommit,
}) {
  const [focused, setFocused] = useState(false);
  const [rawText, setRawText] = useState('');
  const [touched, setTouched] = useState(false);
  const [prevValue, setPrevValue] = useState(allowEmpty ? '' : min > 0 ? min : 0);

  const hasValue =
    value !== '' && value !== null && value !== undefined && !(min > 0 && Number(value) < min);
  const blurredDisplay = !hasValue
    ? allowEmpty
      ? ''
      : String(min > 0 ? min : 0)
    : allowDecimal
      ? String(value)
      : Number(value).toLocaleString('vi-VN');

  return (
    <input
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      required={required}
      disabled={disabled}
      title={title}
      className={`kphd-num-input ${className}`.trim()}
      placeholder={
        focused
          ? hasValue && String(prevValue) !== ''
            ? allowDecimal
              ? String(prevValue)
              : Number(prevValue).toLocaleString('vi-VN')
            : placeholder
          : placeholder
      }
      value={focused && !disabled ? rawText : blurredDisplay}
      onInvalid={(e) => {
        if (min >= 1) {
          e.currentTarget.setCustomValidity(`Số lượng HS phải từ ${min} trở lên`);
        }
      }}
      onFocus={(e) => {
        if (disabled) return;
        e.currentTarget.setCustomValidity('');
        setPrevValue(hasValue ? value : allowEmpty ? '' : min > 0 ? min : 0);
        setFocused(true);
        setRawText('');
        setTouched(false);
      }}
      onKeyDown={(e) => {
        if ((e.key === 'Backspace' || e.key === 'Delete') && rawText === '') {
          const emptyVal = allowEmpty ? '' : min > 0 ? min : 0;
          setTouched(true);
          setPrevValue(emptyVal);
          if (onValueChange) onValueChange(emptyVal);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => {
        e.currentTarget.setCustomValidity('');
        setTouched(true);
        let cleaned = e.target.value;
        if (allowDecimal) {
          cleaned = cleaned.replace(/,/g, '.').replace(/[^0-9.]/g, '');
          const firstDot = cleaned.indexOf('.');
          if (firstDot !== -1) {
            cleaned =
              cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, '');
          }
        } else {
          cleaned = cleaned.replace(/\D/g, '');
          if (min >= 1) {
            cleaned = cleaned.replace(/^0+/, '');
          }
        }
        if (cleaned === '') {
          setRawText('');
          if (onValueChange) onValueChange(allowEmpty ? '' : min > 0 ? min : 0);
          return;
        }
        setRawText(cleaned);
        if (cleaned !== '.') {
          const num = Number(cleaned);
          if (Number.isFinite(num) && onValueChange) {
            onValueChange(min > 0 && num < min ? min : num);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        if (!touched) {
          if (onValueChange) onValueChange(prevValue);
          return;
        }
        if (rawText === '' || rawText === '.') {
          const fallbackVal = allowEmpty ? '' : min > 0 ? Number(prevValue) || min : 0;
          if (onValueChange) onValueChange(fallbackVal);
          if (onCommit && fallbackVal !== prevValue && (!min || Number(fallbackVal) >= min)) {
            onCommit(fallbackVal);
          }
          return;
        }
        const finalNum = Number(rawText);
        let safeNum = Number.isFinite(finalNum) ? finalNum : 0;
        if (min > 0 && safeNum < min) {
          safeNum = allowEmpty ? '' : Number(prevValue) >= min ? Number(prevValue) : min;
        }
        if (onValueChange) onValueChange(safeNum);
        if (
          onCommit &&
          safeNum !== '' &&
          safeNum !== Number(prevValue) &&
          (!min || Number(safeNum) >= min)
        ) {
          onCommit(safeNum);
        }
      }}
    />
  );
}

function InlineTextCell({ value, disabled = false, placeholder = '', onCommit }) {
  const [draft, setDraft] = useState(value || '');
  useEffect(() => {
    setDraft(value || '');
  }, [value]);
  return (
    <input
      type="text"
      disabled={disabled}
      className="kphd-grid-input"
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const trimmed = String(draft || '').trim();
        if (trimmed !== String(value || '').trim() && onCommit) {
          onCommit(trimmed);
        }
      }}
    />
  );
}

function InlineDateCell({ value, disabled = false, onCommit }) {
  const normalized = value ? String(value).slice(0, 10) : '';
  const [draft, setDraft] = useState(normalized);
  useEffect(() => {
    setDraft(normalized);
  }, [normalized]);
  return (
    <input
      type="date"
      disabled={disabled}
      className="kphd-grid-input date"
      value={draft}
      onChange={(e) => {
        const nextVal = e.target.value;
        setDraft(nextVal);
        if (nextVal !== normalized && onCommit) {
          onCommit(nextVal || null);
        }
      }}
    />
  );
}

function formatBatchCode(thang, dotThu = 1) {
  const m = Number(thang);
  if (!m) return '—';
  const d = Math.max(1, Number(dotThu) || 1);
  const mStr = m < 9 ? String(m).padStart(2, '0') : String(m);
  return `${mStr} (D${d})`;
}

function computeDatesBySchoolMonth(namHocStr, monthVal, dotThu = 1) {
  const m = Number(monthVal);
  if (!m || m < 1 || m > 12) return null;
  const dot = Math.max(1, Number(dotThu) || 1);
  const parts = String(namHocStr || '2026-2027').split('-');
  const startYear = parseInt(parts[0], 10) || new Date().getFullYear();
  const endYear = parseInt(parts[1], 10) || startYear + 1;
  const targetYear = m >= 9 ? startYear : endYear;
  const mm = String(m).padStart(2, '0');
  const lastDay = new Date(targetYear, m, 0).getDate();
  return {
    nam: targetYear,
    tu_ngay: `${targetYear}-${mm}-01`,
    den_ngay: `${targetYear}-${mm}-${String(lastDay).padStart(2, '0')}`,
    ten_dot: formatBatchCode(m, dot),
  };
}

function parseBatchFromPeriod(period) {
  if (Number(period?.dot_thu) >= 1) return Math.round(Number(period.dot_thu));
  const match = String(period?.ten_dot || '').match(/(?:\(D|đợt\s*|dot\s*|\bd)(\d+)/i);
  return match ? Math.max(1, parseInt(match[1], 10) || 1) : 1;
}

function detectNextBatch(periodsList, activity, monthNum, excludeId = null) {
  const m = Number(monthNum);
  if (!m) return 1;
  const sameMonth = (periodsList || []).filter(
    (p) => p.loai_hoat_dong === activity && Number(p.thang) === m && p.id !== excludeId
  );
  if (!sameMonth.length) return 1;
  let maxBatch = sameMonth.length;
  sameMonth.forEach((p) => {
    const n = parseBatchFromPeriod(p);
    if (n > maxBatch) maxBatch = n;
  });
  return maxBatch + 1;
}

function sortPeriodsBySchoolMonth(list = []) {
  return [...list].sort((a, b) => {
    const idxA = SCHOOL_MONTHS.indexOf(Number(a.thang));
    const idxB = SCHOOL_MONTHS.indexOf(Number(b.thang));
    const rankA = idxA >= 0 ? idxA : 99;
    const rankB = idxB >= 0 ? idxB : 99;
    if (rankA !== rankB) return rankA - rankB;
    const dotA = parseBatchFromPeriod(a);
    const dotB = parseBatchFromPeriod(b);
    if (dotA !== dotB) return dotA - dotB;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });
}

function buildMonthlySummaryModel(activity, allPeriods, config, settledPeriodIds = new Set()) {
  const byMonth = {};
  const periodsByMonth = {};
  SCHOOL_MONTHS.forEach((m) => {
    periodsByMonth[m] = [];
    byMonth[m] = {
      settled: false,
      doanh_thu: 0,
      trich_giu_lai: 0,
      hoa_don: 0,
      thue_tndn: 0,
      co_so_vat_chat: 0,
      tien_to_truong: 0,
      tien_gvcn: 0,
      quy_bql: 0,
    };
  });

  (allPeriods || []).forEach((p) => {
    if (p.loai_hoat_dong !== activity) return;
    const m = Number(p.thang);
    if (!periodsByMonth[m]) return;
    periodsByMonth[m].push(p);
  });

  let settledMonthsCount = 0;
  SCHOOL_MONTHS.forEach((m) => {
    const list = periodsByMonth[m];
    const paidList = list.filter((p) => settledPeriodIds.has(Number(p.id)));
    if (!paidList.length) return;

    byMonth[m].settled = true;
    settledMonthsCount += 1;
    paidList.forEach((p) => {
      const th = p.tong_hop || {};
      byMonth[m].doanh_thu += Number(th.doanh_thu) || 0;
      byMonth[m].trich_giu_lai += Number(th.trich_giu_lai) || 0;
      byMonth[m].hoa_don += Number(th.hoa_don) || 0;
      byMonth[m].thue_tndn += Number(th.thue_tndn) || 0;
      byMonth[m].co_so_vat_chat += Number(th.co_so_vat_chat) || 0;
      byMonth[m].tien_to_truong += Number(th.tien_to_truong) || 0;
      byMonth[m].tien_gvcn += Number(th.tien_gvcn) || 0;
      byMonth[m].quy_bql += Number(th.quy_bql) || 0;
    });
  });

  const defaultTrich = activity === 'tieng_anh' ? 15 : 17;
  const trichPct = Number(config?.ty_le_trich ?? defaultTrich);
  const hoaDonPct = Number(config?.ty_le_hoa_don ?? Math.round((100 - trichPct) * 100) / 100);
  const thuePct = Number(config?.ty_le_thue_tndn ?? 2);
  const csvcPct = Number(config?.ty_le_csvc ?? 5);
  const soLopGvcn = Number(config?.so_lop_gvcn ?? 29);

  const getNetTotal = (c) => c.doanh_thu - c.hoa_don - c.thue_tndn - c.co_so_vat_chat;

  const rows = [
    { key: 'doanh_thu', label: 'Doanh thu', getter: (c) => c.doanh_thu },
    { key: 'trich_giu_lai', label: `Trích ${trichPct}%`, getter: (c) => c.trich_giu_lai },
    { key: 'hoa_don', label: `Xuất hóa đơn ${hoaDonPct}%`, getter: (c) => c.hoa_don },
    { key: 'thue_tndn', label: `Nộp thuế TNDN ${thuePct}%`, getter: (c) => c.thue_tndn },
    { key: 'co_so_vat_chat', label: `CSVC ${csvcPct}%`, getter: (c) => c.co_so_vat_chat },
    { key: 'tien_to_truong', label: 'TỔ TRƯỞNG', getter: (c) => c.tien_to_truong },
    { key: 'tien_gvcn', label: `GVCN ${soLopGvcn}`, getter: (c) => c.tien_gvcn },
    { key: 'tong', label: 'TỔNG', getter: getNetTotal, isRedSummary: true },
    {
      key: 'quy_bql',
      label: 'SỐ TÍNH BQL',
      getter: (c) => c.quy_bql,
      isRedSummary: true,
      isBottomDouble: true,
    },
  ];

  return { byMonth, rows, settledMonthsCount };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatExcelMonthCode(period) {
  if (!period?.thang) return period?.ten_dot || '—';
  const dot = parseBatchFromPeriod(period);
  return formatBatchCode(period.thang, dot);
}

function isGvcnRecipientRow(row) {
  return (
    (Number(row?.he_so) || 0) === 0 &&
    (String(row?.nhiem_vu || '').toUpperCase().includes('GVCN') ||
      /^\d{1,2}[A-Za-z]+\d*$/.test(String(row?.ma_nhan_su || '').trim()))
  );
}

function sumSheetBqlOnly(sheet) {
  const rows = sheet?.nguoi_nhan;
  if (Array.isArray(rows) && rows.length > 0) {
    const bqlRows = rows.filter((r) => (Number(r.he_so) || 0) > 0);
    if (bqlRows.length > 0) {
      return bqlRows.reduce((sum, r) => sum + (Number(r.so_tien) || 0), 0);
    }
  }
  return Number(sheet?.tong_tien) || 0;
}

function computeLiveBqlRows(pool, rows = []) {
  const safePool = Math.max(0, Math.round(Number(pool) || 0));
  const totalCoefficient = rows.reduce((sum, r) => {
    if (!String(r.ho_ten || '').trim()) return sum;
    const hs = Number(r.he_so) || 0;
    return hs > 0 ? sum + hs : sum;
  }, 0);
  const coeffValue = totalCoefficient > 0 ? safePool / totalCoefficient : 0;

  let hasCustomBqlAdjustment = false;
  let firstBqlIdx = -1;

  const computedRows = rows.map((r, idx) => {
    if (!String(r.ho_ten || '').trim()) return { ...r, _live_so_tien: 0 };
    const hs = Math.max(0, Number(r.he_so) || 0);
    if (hs > 0) {
      if (firstBqlIdx === -1) firstBqlIdx = idx;
      const stdDays = Number(r.ngay_cong_chuan) || 0;
      const benDays =
        r.ngay_huong === '' || r.ngay_huong === null || r.ngay_huong === undefined
          ? NaN
          : Number(r.ngay_huong);
      const ratio = stdDays > 0 && Number.isFinite(benDays) ? Math.max(0, benDays) / stdDays : 1;
      const adj = Math.round(Number(r.tien_dieu_chinh) || 0);
      if (Math.abs(ratio - 1) > 1e-6 || adj !== 0) {
        hasCustomBqlAdjustment = true;
      }
      const amt = Math.round(hs * coeffValue * ratio + adj);
      return { ...r, _live_so_tien: amt };
    }
    const fixedAmt = Math.round(Number(r.so_tien) || 0);
    return { ...r, _live_so_tien: fixedAmt };
  });

  if (firstBqlIdx >= 0 && !hasCustomBqlAdjustment && safePool > 0) {
    const sumBql = computedRows.reduce(
      (s, r) => s + ((Number(r.he_so) || 0) > 0 && String(r.ho_ten || '').trim() ? r._live_so_tien : 0),
      0
    );
    const diff = safePool - sumBql;
    if (diff !== 0 && Math.abs(diff) <= 50) {
      computedRows[firstBqlIdx] = {
        ...computedRows[firstBqlIdx],
        _live_so_tien: Math.max(0, computedRows[firstBqlIdx]._live_so_tien + diff),
      };
    }
  }

  const tongTienBql = computedRows.reduce(
    (s, r) => s + ((Number(r.he_so) || 0) > 0 && String(r.ho_ten || '').trim() ? r._live_so_tien : 0),
    0
  );

  return {
    tong_he_so: totalCoefficient,
    don_gia_he_so: coeffValue,
    rows: computedRows,
    tong_tien_bql: tongTienBql,
    tong_tien: computedRows.reduce((s, r) => s + (Number(r._live_so_tien) || 0), 0),
  };
}

function Modal({ title, icon = 'fa-layer-group', children, onClose, wide = false }) {
  return (
    <div
      className="kphd-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className={`kphd-modal${wide ? ' kphd-modal-wide' : ''}`} role="dialog" aria-modal="true">
        <header className="kphd-modal-header">
          <div className="kphd-modal-title">
            <span className="kphd-modal-title-icon">
              <i className={`fas ${icon}`} />
            </span>
            <h3>{title}</h3>
          </div>
          <button type="button" className="kphd-modal-close" onClick={onClose} aria-label="Đóng">
            <i className="fas fa-times" />
          </button>
        </header>
        <div className="kphd-modal-body">{children}</div>
      </section>
    </div>
  );
}

function ConfirmModal({ dialog, onClose }) {
  if (!dialog) return null;
  const isDanger = dialog.tone === 'danger';
  return (
    <div
      className="kphd-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className="kphd-modal kphd-modal-sm" role="alertdialog" aria-modal="true">
        <header className="kphd-modal-header">
          <div className="kphd-modal-title">
            <span className={`kphd-modal-title-icon ${isDanger ? 'danger' : 'warning'}`}>
              <i className={`fas ${isDanger ? 'fa-exclamation-triangle' : 'fa-question-circle'}`} />
            </span>
            <h3>{dialog.title || 'Xác nhận thao tác'}</h3>
          </div>
          <button type="button" className="kphd-modal-close" onClick={onClose} aria-label="Đóng">
            <i className="fas fa-times" />
          </button>
        </header>
        <div className="kphd-modal-body">
          <p className="kphd-confirm-message">{dialog.message}</p>
          <div className="modal-actions">
            <button type="button" className="kphd-btn ghost" onClick={onClose}>
              Hủy bỏ
            </button>
            <button
              type="button"
              className={`kphd-btn ${isDanger ? 'danger-solid' : 'primary'}`}
              onClick={async () => {
                const fn = dialog.onConfirm;
                onClose();
                if (fn) await fn();
              }}
            >
              {dialog.confirmLabel || 'Xác nhận'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function LoadingBlock() {
  return (
    <div className="kphd-loading">
      <i className="fas fa-circle-notch fa-spin" />
      <div>
        <strong>Đang tải dữ liệu kinh phí</strong>
        <span>Vui lòng chờ trong giây lát...</span>
      </div>
    </div>
  );
}

function EmptyState({ icon = 'fa-folder-open', title, description, action }) {
  return (
    <div className="kphd-empty-state">
      <span className="kphd-empty-icon">
        <i className={`fas ${icon}`} />
      </span>
      <strong>{title}</strong>
      <p>{description}</p>
      {action && <div className="kphd-empty-action">{action}</div>}
    </div>
  );
}

export default function KinhPhiHoatDong() {
  const { user, systemStatus } = useAuth();
  const [meta, setMeta] = useState(null);
  const [cauHinhHeThong, setCauHinhHeThong] = useState(null);
  const [metaReady, setMetaReady] = useState(false);
  const [activeTab, setActiveTab] = useState('tong_quan');
  const [systemNamHoc, setSystemNamHoc] = useState(
    systemStatus?.nam_hoc && systemStatus.nam_hoc !== '2025-2026'
      ? systemStatus.nam_hoc
      : '2026-2027'
  );
  const [filters, setFilters] = useState({ thang: '', loai_hoat_dong: '' });
  const [overview, setOverview] = useState({ rows: [], totals: {} });
  const [periods, setPeriods] = useState([]);
  const [yearPeriods, setYearPeriods] = useState([]);
  const [payments, setPayments] = useState([]);
  const [yearPayments, setYearPayments] = useState([]);
  const [auditRows, setAuditRows] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [teacherPickId, setTeacherPickId] = useState('');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [periodModal, setPeriodModal] = useState(null);
  const [settingsModal, setSettingsModal] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [exportingPdfAct, setExportingPdfAct] = useState(null);
  const [exportingPaymentPdfId, setExportingPaymentPdfId] = useState(null);
  const [paymentModal, setPaymentModal] = useState(null);
  const [createPayModal, setCreatePayModal] = useState(null);
  const [bqlConfigModal, setBqlConfigModal] = useState(null);
  const [bqlTeacherPickId, setBqlTeacherPickId] = useState('');
  const [savingBqlConfig, setSavingBqlConfig] = useState(false);

  const notify = useCallback((type, message) => {
    setToast({ type, message });
    window.setTimeout(() => setToast(null), 4200);
  }, []);

  // Đồng bộ tự động Năm học từ Thiết lập hệ thống (systemStatus + /api/cauhinh/)
  useEffect(() => {
    if (systemStatus?.nam_hoc && systemStatus.nam_hoc !== '2025-2026') {
      setSystemNamHoc(systemStatus.nam_hoc);
    }
  }, [systemStatus?.nam_hoc]);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (systemNamHoc) params.set('nam_hoc', systemNamHoc);
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    return params.toString();
  }, [filters, systemNamHoc]);

  const loadMeta = useCallback(async () => {
    try {
      const [metaRes, cauHinhRes] = await Promise.all([
        api.get(`${BASE}/meta`),
        api.get('/api/cauhinh/').catch(() => null),
      ]);
      const data = metaRes.data;
      setMeta(data);
      if (Array.isArray(data?.teachers) && data.teachers.length) {
        setTeachers(data.teachers);
      }
      if (cauHinhRes?.data?.he_thong) {
        setCauHinhHeThong(cauHinhRes.data.he_thong);
      }
      const fromCauHinh = cauHinhRes?.data?.he_thong?.nam_hoc;
      const autoYear =
        (fromCauHinh && fromCauHinh !== '2025-2026' ? fromCauHinh : null) ||
        data.default_nam_hoc ||
        '2026-2027';
      setSystemNamHoc(autoYear);
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không tải được cấu hình phân hệ');
    } finally {
      setMetaReady(true);
    }
  }, [notify]);

  const loadTeachers = useCallback(async () => {
    try {
      const res = await api.get('/api/giaovien/?limit=500');
      if (res.data?.ok) {
        setTeachers(res.data.giaovien || res.data.data || []);
      }
    } catch {
      // ignore optional directory load failure
    }
  }, []);

  const loadMainData = useCallback(async () => {
    if (!metaReady) return;
    setLoading(true);
    try {
      const hasSubFilter = Boolean(filters.thang || filters.loai_hoat_dong);
      const yearOnlyQuery = `nam_hoc=${encodeURIComponent(systemNamHoc)}`;
      const [overviewRes, periodsRes, paymentsRes, fullYearRes, fullYearPaymentsRes] =
        await Promise.all([
          api.get(`${BASE}/tong-quan?${query}`),
          api.get(`${BASE}/ky?${query}`),
          api.get(`${BASE}/bang-chi?${query}`),
          hasSubFilter ? api.get(`${BASE}/ky?${yearOnlyQuery}`) : Promise.resolve(null),
          hasSubFilter ? api.get(`${BASE}/bang-chi?${yearOnlyQuery}`) : Promise.resolve(null),
        ]);
      const loadedPeriods = periodsRes.data.data || [];
      const loadedPayments = paymentsRes.data.data || [];
      setOverview(overviewRes.data);
      setPeriods(loadedPeriods);
      setYearPeriods(hasSubFilter ? fullYearRes?.data?.data || loadedPeriods : loadedPeriods);
      setPayments(loadedPayments);
      setYearPayments(
        hasSubFilter ? fullYearPaymentsRes?.data?.data || loadedPayments : loadedPayments
      );
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không tải được dữ liệu kinh phí');
    } finally {
      setLoading(false);
    }
  }, [filters.loai_hoat_dong, filters.thang, metaReady, notify, query, systemNamHoc]);

  const loadAudit = useCallback(async () => {
    try {
      const { data } = await api.get(`${BASE}/nhat-ky?limit=80`);
      setAuditRows(data.data || []);
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không tải được nhật ký');
    }
  }, [notify]);

  useEffect(() => {
    loadMeta();
    loadTeachers();
  }, [loadMeta, loadTeachers]);

  useEffect(() => {
    loadMainData();
  }, [loadMainData]);

  useEffect(() => {
    if (activeTab === 'bao_cao') loadAudit();
  }, [activeTab, loadAudit]);

  const handleSwitchTab = (tabId) => {
    setActiveTab(tabId);
    if (ALL_ACTIVITIES.includes(tabId) && filters.loai_hoat_dong) {
      setFilters((current) => ({ ...current, loai_hoat_dong: '' }));
    }
  };

  const openSettingsModal = (activity = 'bong_ban') => {
    const cfg = meta?.activities?.[activity] || {};
    const trich = Number(cfg.ty_le_trich) || 0;
    const soLop = cfg.so_lop_gvcn !== undefined ? Number(cfg.so_lop_gvcn) : 29;
    const mucLop = cfg.muc_gvcn_lop !== undefined ? Number(cfg.muc_gvcn_lop) : 150000;
    setSettingsModal({
      activity,
      cap_nhat_dot_dang_nhap: true,
      form: {
        don_gia: Number(cfg.don_gia) || 0,
        ty_le_trich: trich,
        ty_le_hoa_don: Math.round((100 - trich) * 100) / 100,
        ty_le_thue_tndn: cfg.ty_le_thue_tndn !== undefined ? Number(cfg.ty_le_thue_tndn) : 2,
        ty_le_csvc: cfg.ty_le_csvc !== undefined ? Number(cfg.ty_le_csvc) : 5,
        tien_to_truong: Number(cfg.tien_to_truong) || 0,
        so_lop_gvcn: soLop,
        muc_gvcn_lop: mucLop,
        tien_gvcn: Math.round(soLop * mucLop),
      },
    });
  };

  const handleSettingsRateChange = (key, rawValue) => {
    setSettingsModal((current) => {
      if (!current) return current;
      const nextForm = { ...current.form, [key]: rawValue };
      const num = Number(rawValue);
      if (key === 'ty_le_trich' && Number.isFinite(num)) {
        const clamped = Math.min(100, Math.max(0, num));
        nextForm.ty_le_trich = clamped;
        nextForm.ty_le_hoa_don = Math.round((100 - clamped) * 100) / 100;
      }
      if (key === 'so_lop_gvcn' || key === 'muc_gvcn_lop') {
        nextForm.tien_gvcn = Math.round(
          (Number(nextForm.so_lop_gvcn) || 0) * (Number(nextForm.muc_gvcn_lop) || 0)
        );
      }
      return { ...current, form: nextForm };
    });
  };

  const handleResetDefaultSettings = () => {
    if (!settingsModal) return;
    const def =
      meta?.default_activities?.[settingsModal.activity] ||
      meta?.activities?.[settingsModal.activity] ||
      {};
    const trich = Number(def.ty_le_trich) || 0;
    const soLop = def.so_lop_gvcn !== undefined ? Number(def.so_lop_gvcn) : 29;
    const mucLop = def.muc_gvcn_lop !== undefined ? Number(def.muc_gvcn_lop) : 150000;
    setSettingsModal((current) => ({
      ...current,
      form: {
        don_gia: Number(def.don_gia) || 0,
        ty_le_trich: trich,
        ty_le_hoa_don: Math.round((100 - trich) * 100) / 100,
        ty_le_thue_tndn: def.ty_le_thue_tndn !== undefined ? Number(def.ty_le_thue_tndn) : 2,
        ty_le_csvc: def.ty_le_csvc !== undefined ? Number(def.ty_le_csvc) : 5,
        tien_to_truong: Number(def.tien_to_truong) || 0,
        so_lop_gvcn: soLop,
        muc_gvcn_lop: mucLop,
        tien_gvcn: Math.round(soLop * mucLop),
      },
    }));
  };

  const openBqlConfigModal = async () => {
    setBqlTeacherPickId('');
    const cached = meta?.bql_config;
    if (cached?.danh_sach_bql?.length) {
      setBqlConfigModal({
        danh_sach_bql: cached.danh_sach_bql.map((m) => ({ ...m })),
        to_truong_bm: {
          bong_ban: { ...(cached.to_truong_bm?.bong_ban || {}) },
          tieng_anh: { ...(cached.to_truong_bm?.tieng_anh || {}) },
          ai: { ...(cached.to_truong_bm?.ai || {}) },
        },
        default_danh_sach_bql: cached.default_danh_sach_bql || cached.danh_sach_bql,
        default_to_truong_bm: cached.default_to_truong_bm || cached.to_truong_bm,
        cap_nhat_bang_chi_nhap: true,
      });
    }
    try {
      const { data } = await api.get(
        `${BASE}/cau-hinh-bql?nam_hoc=${encodeURIComponent(systemNamHoc)}`
      );
      if (data?.ok) {
        if (Array.isArray(data.teachers) && data.teachers.length) {
          setTeachers(data.teachers);
        }
        setBqlConfigModal({
          danh_sach_bql: (data.danh_sach_bql || []).map((m) => ({ ...m })),
          to_truong_bm: {
            bong_ban: { ...(data.to_truong_bm?.bong_ban || {}) },
            tieng_anh: { ...(data.to_truong_bm?.tieng_anh || {}) },
            ai: { ...(data.to_truong_bm?.ai || {}) },
          },
          default_danh_sach_bql: data.default_danh_sach_bql || data.danh_sach_bql || [],
          default_to_truong_bm: data.default_to_truong_bm || data.to_truong_bm || {},
          gvcn_list: data.gvcn_list || meta?.gvcn_list || [],
          cap_nhat_bang_chi_nhap: true,
        });
      }
    } catch (error) {
      if (!cached?.danh_sach_bql?.length) {
        notify('error', error.response?.data?.error || 'Không tải được cấu hình Ban quản lý');
      }
    }
  };

  const handleAddTeacherToBqlConfig = () => {
    if (!bqlTeacherPickId || !bqlConfigModal) return;
    const t = teachers.find((item) => String(item.id) === String(bqlTeacherPickId));
    if (!t) return;
    setBqlConfigModal((cur) => ({
      ...cur,
      danh_sach_bql: [
        ...cur.danh_sach_bql,
        {
          ma_nhan_su: t.ma_bao_mat || `G${String(t.id).padStart(3, '0')}`,
          ho_ten: t.ho_ten,
          nhiem_vu: 'Thành viên BQL',
          he_so: 0.5,
          so_tai_khoan: t.so_tai_khoan || '',
        },
      ],
    }));
    setBqlTeacherPickId('');
  };

  const handleMoveBqlConfigRow = (index, direction) => {
    setBqlConfigModal((cur) => {
      if (!cur) return cur;
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= cur.danh_sach_bql.length) return cur;
      const nextList = [...cur.danh_sach_bql];
      const [picked] = nextList.splice(index, 1);
      nextList.splice(targetIdx, 0, picked);
      return { ...cur, danh_sach_bql: nextList };
    });
  };

  const handleResetDefaultBqlConfig = () => {
    setBqlConfigModal((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        danh_sach_bql: (cur.default_danh_sach_bql || []).map((m) => ({ ...m })),
        to_truong_bm: {
          bong_ban: { ...(cur.default_to_truong_bm?.bong_ban || {}) },
          tieng_anh: { ...(cur.default_to_truong_bm?.tieng_anh || {}) },
          ai: { ...(cur.default_to_truong_bm?.ai || {}) },
        },
      };
    });
  };

  const saveBqlConfig = async (event) => {
    event.preventDefault();
    if (!bqlConfigModal || savingBqlConfig) return;
    const validMembers = (bqlConfigModal.danh_sach_bql || []).filter((m) =>
      String(m.ho_ten || '').trim()
    );
    if (!validMembers.length) {
      notify('error', 'Vui lòng nhập ít nhất 1 thành viên Ban quản lý');
      return;
    }
    const sumHs = validMembers.reduce((s, m) => s + Math.max(0, Number(m.he_so) || 0), 0);
    if (sumHs <= 0) {
      notify('error', 'Tổng hệ số Ban quản lý phải lớn hơn 0');
      return;
    }
    setSavingBqlConfig(true);
    try {
      const { data } = await api.put(`${BASE}/cau-hinh-bql`, {
        nam_hoc: systemNamHoc,
        danh_sach_bql: validMembers,
        to_truong_bm: bqlConfigModal.to_truong_bm,
        cap_nhat_bang_chi_nhap: bqlConfigModal.cap_nhat_bang_chi_nhap,
      });
      if (data?.bql_config) {
        setMeta((cur) => (cur ? { ...cur, bql_config: data.bql_config } : cur));
      }
      setBqlConfigModal(null);
      notify(
        'success',
        `Đã lưu cấu hình Ban quản lý (${validMembers.length} thành viên, tổng hệ số ${sumHs.toFixed(
          2
        )})`
      );
      loadMainData();
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không lưu được cấu hình Ban quản lý');
    } finally {
      setSavingBqlConfig(false);
    }
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    if (!settingsModal) return;
    setSavingSettings(true);
    try {
      const { data } = await api.put(`${BASE}/thiet-lap/${settingsModal.activity}`, {
        nam_hoc: systemNamHoc,
        ...settingsModal.form,
        cap_nhat_dot_dang_nhap: settingsModal.cap_nhat_dot_dang_nhap,
      });
      if (data?.activities) {
        setMeta((current) => (current ? { ...current, activities: data.activities } : current));
      }
      setSettingsModal(null);
      notify(
        'success',
        `Đã lưu thiết lập định mức ${activityLabel(settingsModal.activity)} cho năm học ${systemNamHoc}`
      );
      loadMainData();
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không lưu được thiết lập định mức');
    } finally {
      setSavingSettings(false);
    }
  };

  const openCreatePeriod = (activity) => {
    const config = meta?.activities?.[activity] || {};
    const defaultMonth = getCurrentSchoolMonthVN();
    const sourcePeriods = yearPeriods.length ? yearPeriods : periods;
    const nextDot = detectNextBatch(sourcePeriods, activity, defaultMonth);
    const autoDates = computeDatesBySchoolMonth(systemNamHoc, defaultMonth, nextDot);
    setPeriodModal({
      mode: 'create',
      form: {
        nam_hoc: systemNamHoc,
        loai_hoat_dong: activity,
        dot_thu: nextDot,
        thu_nua_thang: false,
        so_hs_thu_cong: '',
        ngay_hoa_don: '',
        ten_dot: formatBatchCode(defaultMonth, nextDot),
        thang: defaultMonth,
        nam: autoDates?.nam || Number(systemNamHoc.split('-')[0]) || new Date().getFullYear(),
        tu_ngay: autoDates?.tu_ngay || '',
        den_ngay: autoDates?.den_ngay || '',
        ...config,
        tien_to_truong: nextDot === 1 ? (config.tien_to_truong ?? 0) : 0,
        tien_gvcn: nextDot === 1 ? (config.tien_gvcn ?? 0) : 0,
        ghi_chu: '',
      },
    });
  };

  const handlePeriodMonthChange = (newMonthVal) => {
    const newMonth = Number(newMonthVal);
    setPeriodModal((current) => {
      if (!current || !newMonth) return current;
      const activity = current.form.loai_hoat_dong;
      const config = meta?.activities?.[activity] || {};
      const sourcePeriods = yearPeriods.length ? yearPeriods : periods;
      const nextDot =
        current.mode === 'create'
          ? detectNextBatch(sourcePeriods, activity, newMonth)
          : newMonth === Number(current.original_thang)
            ? current.original_dot_thu || 1
            : detectNextBatch(sourcePeriods, activity, newMonth, current.form.id);
      const auto = computeDatesBySchoolMonth(current.form.nam_hoc, newMonth, nextDot);
      if (!auto) {
        return { ...current, form: { ...current.form, thang: newMonth } };
      }
      return {
        ...current,
        form: {
          ...current.form,
          thang: newMonth,
          dot_thu: nextDot,
          nam: auto.nam,
          tu_ngay: auto.tu_ngay,
          den_ngay: auto.den_ngay,
          ten_dot: formatBatchCode(newMonth, nextDot),
          tien_to_truong: nextDot === 1 ? (config.tien_to_truong ?? 0) : 0,
          tien_gvcn: nextDot === 1 ? (config.tien_gvcn ?? 0) : 0,
        },
      };
    });
  };

  const quickPatchPeriod = async (periodId, patchPayload) => {
    try {
      const { data } = await api.patch(`${BASE}/ky/${periodId}/nhap-nhanh`, patchPayload);
      if (data?.data) {
        const updated = data.data;
        setPeriods((cur) => cur.map((item) => (item.id === periodId ? updated : item)));
        setYearPeriods((cur) => cur.map((item) => (item.id === periodId ? updated : item)));
        setOverview((cur) => ({
          ...cur,
          rows: (cur.rows || []).map((item) => (item.id === periodId ? updated : item)),
        }));
      }
      const overviewRes = await api.get(`${BASE}/tong-quan?${query}`).catch(() => null);
      if (overviewRes?.data) {
        setOverview(overviewRes.data);
      }
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không lưu được dữ liệu ô nhập');
    }
  };

  const savePeriod = async (event) => {
    event.preventDefault();
    const hsNum = Math.round(Number(periodModal.form.so_hs_thu_cong) || 0);
    if (hsNum < 1) {
      notify('error', 'Số lượng HS phải ≥ 1');
      return;
    }
    try {
      const cfg = meta?.activities?.[periodModal.form.loai_hoat_dong] || {};
      const baseUnitPrice = Number(cfg.don_gia) || Number(periodModal.form.don_gia) || 0;
      const isHalf =
        Number(periodModal.form.thang) === 5 && Boolean(periodModal.form.thu_nua_thang);
      const dot = Math.max(1, Number(periodModal.form.dot_thu) || 1);
      const thangNum = Number(periodModal.form.thang);
      const payload = {
        ...periodModal.form,
        ...cfg,
        so_hs_thu_cong: hsNum,
        thang: thangNum,
        dot_thu: dot,
        ten_dot: formatBatchCode(thangNum, dot),
        ky_quyet_toan: thangNum,
        thu_nua_thang: isHalf,
        don_gia: isHalf ? Math.round(baseUnitPrice / 2) : baseUnitPrice,
        tien_to_truong: dot === 1 ? (cfg.tien_to_truong ?? 0) : 0,
        tien_gvcn: dot === 1 ? (cfg.tien_gvcn ?? 0) : 0,
      };
      if (periodModal.mode === 'create') await api.post(`${BASE}/ky`, payload);
      else await api.put(`${BASE}/ky/${periodModal.form.id}`, payload);
      setPeriodModal(null);
      notify('success', 'Đã lưu đợt thu thành công');
      loadMainData();
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không lưu được đợt thu');
    }
  };

  const deletePeriod = (period) => {
    setConfirmDialog({
      title: 'Xóa đợt thu',
      message: `Bạn có chắc chắn muốn xóa đợt “${period.ten_dot}” cùng các bảng chi liên quan?`,
      confirmLabel: 'Xóa đợt thu',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await api.delete(`${BASE}/ky/${period.id}`);
          notify('success', 'Đã xóa đợt thu');
          loadMainData();
        } catch (error) {
          notify('error', error.response?.data?.error || 'Không xóa được đợt thu');
        }
      },
    });
  };

  const togglePeriodLock = (period) => {
    const lock = period.trang_thai !== 'da_chot';
    setConfirmDialog({
      title: lock ? 'Chốt sổ đợt thu' : 'Mở khóa đợt thu',
      message: lock
        ? `Xác nhận chốt đợt “${period.ten_dot}”? Sau khi chốt, số liệu trong đợt sẽ được khóa bảo vệ.`
        : `Mở khóa đợt “${period.ten_dot}” để tiếp tục chỉnh sửa số liệu?`,
      confirmLabel: lock ? 'Chốt đợt thu' : 'Mở khóa',
      tone: lock ? 'primary' : 'warning',
      onConfirm: async () => {
        try {
          await api.post(`${BASE}/ky/${period.id}/chot`, { chot: lock });
          notify('success', lock ? 'Đã chốt và bảo vệ dữ liệu đợt thu' : 'Đã mở khóa đợt thu');
          loadMainData();
        } catch (error) {
          notify('error', error.response?.data?.error || 'Không thay đổi được trạng thái');
        }
      },
    });
  };

  const getSheetPeriodIds = useCallback((sheet) => {
    if (!sheet) return [];
    const list =
      Array.isArray(sheet.danh_sach_ky_id) && sheet.danh_sach_ky_id.length
        ? sheet.danh_sach_ky_id
        : [sheet.ky_id];
    return Array.from(new Set(list.map(Number).filter(Boolean)));
  }, []);

  const openPayment = useCallback(
    async (sheet) => {
      try {
        const { data } = await api.get(`${BASE}/bang-chi/${sheet.id}`);
        const detail = data.data || {};
        const allPeriods = yearPeriods.length ? yearPeriods : periods;
        const ids = getSheetPeriodIds(detail);
        const sumPool = ids.reduce((acc, pid) => {
          const found = allPeriods.find((p) => Number(p.id) === Number(pid));
          return acc + (Number(found?.tong_hop?.quy_bql) || 0);
        }, 0);
        setTeacherPickId('');
        setPaymentModal({
          ...detail,
          _quy_bql: detail._quy_bql ?? sumPool,
          rows: detail.nguoi_nhan || [],
        });
      } catch (error) {
        notify('error', error.response?.data?.error || 'Không tải được bảng chi');
      }
    },
    [getSheetPeriodIds, notify, periods, yearPeriods]
  );

  const createBqlPayment = async (periodsToPay, ngayLap = '', thangChi = '') => {
    if (!periodsToPay?.length) return;
    try {
      const sorted = sortPeriodsBySchoolMonth(periodsToPay);
      const kyIds = sorted.map((p) => p.id);
      const { data } = await api.post(`${BASE}/ky/${kyIds[0]}/bang-chi/tao`, {
        loai_bang: 'bql',
        ky_ids: kyIds,
        thang_chi: thangChi ? Number(thangChi) : undefined,
        ngay_lap: ngayLap || getTodayVN(),
      });
      notify('success', 'Đã khởi tạo bảng chi Ban quản lý');
      setCreatePayModal(null);
      await loadMainData();
      if (data?.data?.id) {
        openPayment(data.data);
      }
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không tạo được bảng chi');
    }
  };

  const handleAddTeacherToPayment = () => {
    if (!teacherPickId || !paymentModal) return;
    const t = teachers.find((item) => String(item.id) === String(teacherPickId));
    if (!t) return;
    setPaymentModal((current) => ({
      ...current,
      rows: [
        ...current.rows,
        {
          ma_nhan_su: t.ma_bao_mat || `GV${t.id}`,
          ho_ten: t.ho_ten,
          nhiem_vu: 'Giáo viên / Hỗ trợ',
          so_tai_khoan: t.so_tai_khoan || '',
          he_so: paymentModal.loai_bang === 'bql' ? 1 : 0,
          ngay_huong: '',
          ngay_cong_chuan: '',
          tien_dieu_chinh: 0,
          so_tien: 0,
          ghi_chu: '',
        },
      ],
    }));
    setTeacherPickId('');
  };

  const savePayment = async () => {
    try {
      await api.put(`${BASE}/bang-chi/${paymentModal.id}/luu-danh-sach`, {
        ten_bang: paymentModal.ten_bang,
        ngay_lap: paymentModal.ngay_lap,
        ghi_chu: paymentModal.ghi_chu,
        rows: paymentModal.rows,
        tinh_tu_dong: paymentModal.loai_bang === 'bql',
      });
      notify('success', 'Đã lưu và tính lại bảng chi');
      setPaymentModal(null);
      loadMainData();
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không lưu được bảng chi');
    }
  };

  const togglePaymentLock = (sheet) => {
    const lock = sheet.trang_thai !== 'da_chot';
    setConfirmDialog({
      title: lock ? 'Chốt bảng chi' : 'Mở khóa bảng chi',
      message: lock
        ? `Chốt bảng chi “${sheet.ten_bang}”? Bảng chi đã chốt sẽ không thể sửa hoặc xóa cho tới khi mở khóa.`
        : `Mở khóa bảng chi “${sheet.ten_bang}” để chỉnh sửa danh sách chi trả?`,
      confirmLabel: lock ? 'Chốt bảng chi' : 'Mở khóa',
      tone: lock ? 'primary' : 'warning',
      onConfirm: async () => {
        try {
          await api.post(`${BASE}/bang-chi/${sheet.id}/chot`, { chot: lock });
          notify('success', lock ? 'Đã chốt bảng chi' : 'Đã mở khóa bảng chi');
          loadMainData();
        } catch (error) {
          notify('error', error.response?.data?.error || 'Không thay đổi được trạng thái');
        }
      },
    });
  };

  const deletePayment = (sheet) => {
    setConfirmDialog({
      title: 'Xóa bảng chi',
      message: `Bạn có chắc chắn muốn xóa bảng chi “${sheet.ten_bang}”?`,
      confirmLabel: 'Xóa bảng chi',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await api.delete(`${BASE}/bang-chi/${sheet.id}`);
          notify('success', 'Đã xóa bảng chi');
          loadMainData();
        } catch (error) {
          notify('error', error.response?.data?.error || 'Không xóa được bảng chi');
        }
      },
    });
  };

  const download = async (url, filename) => {
    try {
      const response = await api.get(url, { responseType: 'blob' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(response.data);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      notify('error', error.response?.data?.error || 'Không xuất được file Excel');
    }
  };

  const bongBanPeriods = useMemo(
    () => sortPeriodsBySchoolMonth(periods.filter((period) => period.loai_hoat_dong === 'bong_ban')),
    [periods]
  );
  const tiengAnhPeriods = useMemo(
    () => sortPeriodsBySchoolMonth(periods.filter((period) => period.loai_hoat_dong === 'tieng_anh')),
    [periods]
  );
  const aiPeriods = useMemo(
    () => sortPeriodsBySchoolMonth(periods.filter((period) => period.loai_hoat_dong === 'ai')),
    [periods]
  );
  const activityPeriods = useCallback(
    (activity) =>
      activity === 'bong_ban'
        ? bongBanPeriods
        : activity === 'ai'
        ? aiPeriods
        : tiengAnhPeriods,
    [aiPeriods, bongBanPeriods, tiengAnhPeriods]
  );

  const totals = overview.totals || {};

  const usedPeriodIds = useMemo(() => {
    const sourceSheets = yearPayments.length ? yearPayments : payments;
    const set = new Set();
    sourceSheets.forEach((sh) => {
      getSheetPeriodIds(sh).forEach((pid) => set.add(pid));
    });
    return set;
  }, [getSheetPeriodIds, payments, yearPayments]);

  const pickDefaultMonthAndIdsForActivity = useCallback(
    (act, preferredMonth = '') => {
      const source = yearPeriods.length ? yearPeriods : periods;
      const actPeriods = sortPeriodsBySchoolMonth(
        source.filter((p) => p.loai_hoat_dong === act)
      );
      if (preferredMonth) {
        const mNum = Number(preferredMonth);
        const unpaidInMonth = actPeriods
          .filter((p) => Number(p.thang) === mNum && !usedPeriodIds.has(Number(p.id)))
          .map((p) => Number(p.id));
        return { thang: String(mNum), ky_ids: unpaidInMonth };
      }
      const firstUnpaid = actPeriods.find((p) => !usedPeriodIds.has(Number(p.id)));
      const targetMonth = firstUnpaid
        ? Number(firstUnpaid.thang)
        : actPeriods[0]
        ? Number(actPeriods[0].thang)
        : 9;
      const unpaidInMonth = actPeriods
        .filter((p) => Number(p.thang) === targetMonth && !usedPeriodIds.has(Number(p.id)))
        .map((p) => Number(p.id));
      return { thang: String(targetMonth), ky_ids: unpaidInMonth };
    },
    [periods, usedPeriodIds, yearPeriods]
  );

  const openCreatePaymentDialog = useCallback(() => {
    const source = yearPeriods.length ? yearPeriods : periods;
    const hasUnpaidBb = source.some(
      (p) => p.loai_hoat_dong === 'bong_ban' && !usedPeriodIds.has(Number(p.id))
    );
    const hasUnpaidTa = source.some(
      (p) => p.loai_hoat_dong === 'tieng_anh' && !usedPeriodIds.has(Number(p.id))
    );
    const hasUnpaidAi = source.some(
      (p) => p.loai_hoat_dong === 'ai' && !usedPeriodIds.has(Number(p.id))
    );
    const defaultAct = filters.loai_hoat_dong
      ? filters.loai_hoat_dong
      : hasUnpaidBb
      ? 'bong_ban'
      : hasUnpaidTa
      ? 'tieng_anh'
      : hasUnpaidAi
      ? 'ai'
      : 'bong_ban';
    const picked = pickDefaultMonthAndIdsForActivity(defaultAct, filters.thang || '');
    setCreatePayModal({
      activity: defaultAct,
      thang: picked.thang,
      ngay_lap: getTodayVN(),
      ky_ids: picked.ky_ids,
    });
  }, [
    filters.loai_hoat_dong,
    filters.thang,
    periods,
    pickDefaultMonthAndIdsForActivity,
    usedPeriodIds,
    yearPeriods,
  ]);

  const modalActivityPeriodsAll = useMemo(() => {
    if (!createPayModal) return [];
    const source = yearPeriods.length ? yearPeriods : periods;
    return sortPeriodsBySchoolMonth(
      source.filter((p) => p.loai_hoat_dong === createPayModal.activity)
    );
  }, [createPayModal, periods, yearPeriods]);

  const modalMonthOptions = useMemo(() => {
    const map = {};
    SCHOOL_MONTHS.forEach((m) => {
      map[m] = { thang: m, total: 0, unpaid: 0 };
    });
    modalActivityPeriodsAll.forEach((p) => {
      const m = Number(p.thang);
      if (!map[m]) return;
      map[m].total += 1;
      if (!usedPeriodIds.has(Number(p.id))) map[m].unpaid += 1;
    });
    return SCHOOL_MONTHS.map((m) => map[m]);
  }, [modalActivityPeriodsAll, usedPeriodIds]);

  const modalCandidatePeriods = useMemo(() => {
    if (!createPayModal) return [];
    return modalActivityPeriodsAll;
  }, [createPayModal, modalActivityPeriodsAll]);

  const modalSelectedPeriods = useMemo(() => {
    if (!createPayModal?.ky_ids?.length) return [];
    const picked = new Set(
      createPayModal.ky_ids.map(Number).filter((id) => id && !usedPeriodIds.has(id))
    );
    return modalCandidatePeriods.filter((p) => picked.has(Number(p.id)));
  }, [createPayModal, modalCandidatePeriods, usedPeriodIds]);

  const modalPayPreview = useMemo(() => {
    let quyBql = 0;
    let ttAndGvcn = 0;
    modalSelectedPeriods.forEach((p) => {
      quyBql += Number(p.tong_hop?.quy_bql) || 0;
      ttAndGvcn += (Number(p.tong_hop?.tien_to_truong) || 0) + (Number(p.tong_hop?.tien_gvcn) || 0);
    });
    return {
      quyBql,
      ttAndGvcn,
      tongDuKien: quyBql + ttAndGvcn,
    };
  }, [modalSelectedPeriods]);

  const toggleModalPayPeriod = useCallback(
    (periodId) => {
      const pid = Number(periodId);
      if (!pid || usedPeriodIds.has(pid)) return;
      setCreatePayModal((cur) => {
        if (!cur) return cur;
        const exists = cur.ky_ids.includes(pid);
        return {
          ...cur,
          ky_ids: exists ? cur.ky_ids.filter((id) => id !== pid) : [...cur.ky_ids, pid],
        };
      });
    },
    [usedPeriodIds]
  );

  const bongBanRevenue = useMemo(
    () => bongBanPeriods.reduce((sum, p) => sum + (Number(p.tong_hop?.doanh_thu) || 0), 0),
    [bongBanPeriods]
  );
  const tiengAnhRevenue = useMemo(
    () => tiengAnhPeriods.reduce((sum, p) => sum + (Number(p.tong_hop?.doanh_thu) || 0), 0),
    [tiengAnhPeriods]
  );
  const aiRevenue = useMemo(
    () => aiPeriods.reduce((sum, p) => sum + (Number(p.tong_hop?.doanh_thu) || 0), 0),
    [aiPeriods]
  );
  const scopedRevenue = useMemo(
    () => periods.reduce((sum, p) => sum + (Number(p.tong_hop?.doanh_thu) || 0), 0),
    [periods]
  );

  const paymentTotalSum = useMemo(
    () => payments.reduce((sum, sheet) => sum + (Number(sheet.tong_tien) || 0), 0),
    [payments]
  );

  const bqlPaidSum = useMemo(
    () => payments.reduce((sum, sheet) => sum + sumSheetBqlOnly(sheet), 0),
    [payments]
  );

  const totalBqlPool = useMemo(
    () => periods.reduce((sum, p) => sum + (Number(p.tong_hop?.quy_bql) || 0), 0),
    [periods]
  );
  const remainingBql = totalBqlPool - bqlPaidSum;

  const configuredBqlTotalHeSo = useMemo(() => {
    const list = meta?.bql_config?.danh_sach_bql || [];
    return list.reduce((sum, m) => sum + (Number(m.he_so) || 0), 0);
  }, [meta?.bql_config?.danh_sach_bql]);

  const livePaymentCalc = useMemo(() => {
    if (!paymentModal) return null;
    const allPeriods = yearPeriods.length ? yearPeriods : periods;
    const ids = getSheetPeriodIds(paymentModal);
    const sumFromPeriods = ids.reduce((acc, pid) => {
      const found = allPeriods.find((p) => Number(p.id) === Number(pid));
      return acc + (Number(found?.tong_hop?.quy_bql) || 0);
    }, 0);
    const pool = sumFromPeriods > 0 ? sumFromPeriods : Number(paymentModal._quy_bql) || 0;
    if (paymentModal.loai_bang === 'bql') {
      return { pool, ...computeLiveBqlRows(pool, paymentModal.rows || []) };
    }
    const manualSum = (paymentModal.rows || []).reduce(
      (sum, r) => sum + (Number(r.so_tien) || 0),
      0
    );
    return {
      pool,
      tong_he_so: 0,
      don_gia_he_so: 0,
      rows: paymentModal.rows || [],
      tong_tien: manualSum,
    };
  }, [getSheetPeriodIds, paymentModal, periods, yearPeriods]);

  const tabs = [
    { id: 'tong_quan', icon: 'fa-chart-pie', label: 'Tổng quan', color: '#0284c7' },
    {
      id: 'bong_ban',
      icon: 'fa-table-tennis',
      label: 'Bóng bàn',
      count: bongBanPeriods.length,
      color: '#0369a1',
    },
    {
      id: 'tieng_anh',
      icon: 'fa-language',
      label: 'Tiếng Anh',
      count: tiengAnhPeriods.length,
      color: '#1d4ed8',
    },
    {
      id: 'ai',
      icon: 'fa-robot',
      label: 'AI',
      count: aiPeriods.length,
      color: '#0f766e',
    },
    {
      id: 'chi_tra',
      icon: 'fa-money-check-alt',
      label: 'Chi trả',
      count: payments.length,
      color: '#0f766e',
    },
    { id: 'bao_cao', icon: 'fa-file-excel', label: 'Báo cáo & Nhật ký', color: '#4338ca' },
  ];

  const hasActiveFilter = Boolean(filters.thang || filters.loai_hoat_dong);

  const resolvedSignerInfo = useMemo(
    () => resolveSchoolInfo(cauHinhHeThong || systemStatus),
    [cauHinhHeThong, systemStatus]
  );

  const handlePrintMonthlySummary = (activitiesToPrint = ['bong_ban']) => {
    const sourcePeriods = yearPeriods.length ? yearPeriods : periods;
    const soGd =
      resolvedSignerInfo.soGD ||
      meta?.school_info?.so_gd ||
      'SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH';
    const tenTruong =
      resolvedSignerInfo.tenTruongUpper ||
      meta?.school_info?.ten_truong_upper ||
      'TRƯỜNG THCS VÀ THPT LÊ THỊ HỒNG GẤM';
    const chucVuKy =
      resolvedSignerInfo.chucVuKyUpper ||
      meta?.school_info?.chuc_vu_ky_upper ||
      meta?.school_info?.chuc_vu_ky ||
      'PHÓ HIỆU TRƯỞNG';
    const nguoiKy = resolvedSignerInfo.nguoiKy || meta?.school_info?.nguoi_ky || '';
    const nguoiLap = user?.fullname || user?.ho_ten || 'Trần Thị Hồng Cẩm';
    const [yyyy, mm, dd] = getTodayVN().split('-');

    const pagesHtml = activitiesToPrint
      .map((act, pageIdx) => {
        const cfg = meta?.activities?.[act] || DEFAULT_ACTIVITY_CFG[act];
        const { byMonth, rows, settledMonthsCount } = buildMonthlySummaryModel(
          act,
          sourcePeriods,
          cfg,
          usedPeriodIds
        );
        const bodyRowsHtml = rows
          .map((r) => {
            const rowTotal = SCHOOL_MONTHS.reduce((sum, m) => sum + r.getter(byMonth[m]), 0);
            const cls = [
              r.isRedSummary ? 'sum-red' : '',
              r.isBottomDouble ? 'bottom-double' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const monthCells = SCHOOL_MONTHS.map((m) => {
              if (!byMonth[m].settled) return `<td class="num"></td>`;
              const val = r.getter(byMonth[m]);
              return `<td class="num">${val !== 0 ? numFmt(val) : ''}</td>`;
            }).join('');
            return `<tr class="${cls}">
              <td class="label">${escapeHtml(r.label)}</td>
              ${monthCells}
              <td class="num tc-col">${settledMonthsCount > 0 ? numFmt(rowTotal) : ''}</td>
            </tr>`;
          })
          .join('');

        return `
          <section class="print-sheet ${pageIdx < activitiesToPrint.length - 1 ? 'page-break' : ''}">
            <div class="doc-header">
              <div class="doc-org">
                <div>${escapeHtml(soGd)}</div>
                <div class="bold">${escapeHtml(tenTruong)}</div>
              </div>
              <div class="doc-nation">
                <div class="bold">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                <div class="underline">Độc lập - Tự do - Hạnh phúc</div>
              </div>
            </div>

            <div class="doc-title">
              <h1>BẢNG TỔNG HỢP KINH PHÍ ${escapeHtml(activityFullLabel(act).toUpperCase())}</h1>
              <p>Năm học ${escapeHtml(systemNamHoc)}</p>
            </div>

            <table class="summary-table">
              <thead>
                <tr>
                  <th class="label-head"></th>
                  ${SCHOOL_MONTHS.map((m) => `<th>${m}</th>`).join('')}
                  <th class="tc-head">TC</th>
                </tr>
              </thead>
              <tbody>
                ${bodyRowsHtml}
              </tbody>
            </table>

            <div class="doc-signatures">
              <div class="sig-col">
                <div class="sig-date">&nbsp;</div>
                <div class="sig-role">PHỤ TRÁCH KẾ TOÁN</div>
                <div class="sig-space"></div>
                <div class="sig-name">${escapeHtml(nguoiLap)}</div>
              </div>
              <div class="sig-col">
                <div class="sig-date">TP. Hồ Chí Minh, ngày ${dd} tháng ${mm} năm ${yyyy}</div>
                <div class="sig-role">${escapeHtml(chucVuKy)}</div>
                <div class="sig-space"></div>
                <div class="sig-name">${escapeHtml(nguoiKy)}</div>
              </div>
            </div>
          </section>
        `;
      })
      .join('');

    const html = `<!DOCTYPE html>
      <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <title>Bảng tổng hợp 9 tháng - ${escapeHtml(systemNamHoc)}</title>
        <style>
          @page { size: A4 landscape; margin: 12mm 14mm; }
          * { box-sizing: border-box; font-family: "Times New Roman", Times, serif !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          body { font-family: "Times New Roman", Times, serif !important; color: #000000; margin: 0; padding: 0; font-size: 12pt; }
          .page-break { page-break-after: always; }
          .doc-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 14px; font-size: 11.5pt; }
          .doc-org, .doc-nation { text-align: center; }
          .bold { font-weight: 700; }
          .underline { font-weight: 700; text-decoration: underline; margin-top: 2px; }
          .doc-title { text-align: center; margin: 10px 0 16px; }
          .doc-title h1 { margin: 0; font-size: 15pt; font-weight: 700; letter-spacing: 0.02em; }
          .doc-title p { margin: 4px 0 0; font-style: italic; font-size: 11.5pt; }
          .summary-table { width: 100%; border-collapse: collapse; font-family: "Times New Roman", Times, serif !important; font-size: 11pt; }
          .summary-table th, .summary-table td { border: 1px solid #334155; padding: 7px 8px; }
          .summary-table thead th { background: #ffffff; font-weight: 700; text-align: center; color: #0f172a; }
          .summary-table thead th.label-head { width: 175px; }
          .summary-table thead th.tc-head { background: #d1fae5 !important; color: #065f46 !important; font-weight: 800; }
          .summary-table td.label { text-align: left; white-space: nowrap; }
          .summary-table td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
          .summary-table td.tc-col { background: #ecfdf5 !important; color: #047857 !important; font-weight: 700; }
          .summary-table tr.sum-red td { background: #e0f2fe !important; color: #b91c1c !important; font-weight: 700; border-top: 1.5px solid #0284c7; }
          .summary-table tr.sum-red td.tc-col { background: #bae6fd !important; color: #b91c1c !important; font-weight: 800; }
          .summary-table tr.sum-red.bottom-double td { background: #dcfce7 !important; color: #b91c1c !important; border-top: 1px solid #059669; border-bottom: 3px double #1e293b; }
          .summary-table tr.sum-red.bottom-double td.tc-col { background: #86efac !important; color: #b91c1c !important; }
          .doc-signatures { display: flex; justify-content: space-between; margin-top: 22px; padding: 0 28px; font-size: 11.5pt; }
          .sig-col { text-align: center; min-width: 240px; }
          .sig-date { font-style: italic; margin-bottom: 4px; }
          .sig-role { font-weight: 700; text-transform: uppercase; }
          .sig-space { height: 68px; }
          .sig-name { font-weight: 700; }
        </style>
      </head>
      <body>${pagesHtml}</body>
      </html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      notify('error', 'Trình duyệt không hỗ trợ khung in');
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();

    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 1500);
    }, 220);
  };

  const renderMonthlySummaryMatrix = (activity, extraAction = null) => {
    const config = meta?.activities?.[activity] || DEFAULT_ACTIVITY_CFG[activity];
    const sourcePeriods = yearPeriods.length ? yearPeriods : periods;
    const { byMonth, rows, settledMonthsCount } = buildMonthlySummaryModel(
      activity,
      sourcePeriods,
      config,
      usedPeriodIds
    );

    return (
      <div key={activity} className="kphd-table-card kphd-matrix-card">
        <div className="kphd-matrix-bar">
          <div className="kphd-matrix-bar-title">
            <span className={`kphd-matrix-icon ${activity}`}>
              <i className={`fas ${activityIcon(activity)}`} />
            </span>
            <h3>Bảng tổng hợp 9 tháng — {activityLabel(activity)}</h3>
            <span className={`kphd-activity-badge ${activity}`}>
              {settledMonthsCount}/9 tháng đã chi BQL
            </span>
          </div>

          <div className="kphd-matrix-bar-actions">
            {extraAction}
            <button
              type="button"
              className="kphd-btn excel sm"
              onClick={() =>
                download(
                  `${BASE}/tong-hop-9-thang/xuat?nam_hoc=${encodeURIComponent(
                    systemNamHoc
                  )}&loai_hoat_dong=${activity}`,
                  `Tong_hop_9_thang_${activity}_${systemNamHoc}.xlsx`
                )
              }
            >
              <i className="fas fa-file-excel" /> Xuất Excel {activityLabel(activity)}
            </button>
            <button
              type="button"
              className="kphd-btn primary sm"
              onClick={() => handlePrintMonthlySummary([activity])}
            >
              <i className="fas fa-print" /> In bảng {activityLabel(activity)}
            </button>
          </div>
        </div>

        <div className="kphd-table-wrap">
          <table className="kphd-table kphd-excel-grid kphd-matrix-table">
            <thead>
              <tr>
                <th aria-label="Chỉ tiêu" />
                {SCHOOL_MONTHS.map((m) => (
                  <th key={m} className="center">
                    {m}
                  </th>
                ))}
                <th className="center tc-head">TC</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const rowTotal = SCHOOL_MONTHS.reduce((sum, m) => sum + r.getter(byMonth[m]), 0);
                const rowCls = [
                  r.isRedSummary ? 'matrix-red-row' : '',
                  r.isBottomDouble ? 'matrix-bottom-double' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <tr key={r.key} className={rowCls}>
                    <td className="formula-locked">{r.label}</td>
                    {SCHOOL_MONTHS.map((m) => {
                      const isSettled = byMonth[m].settled;
                      const val = r.getter(byMonth[m]);
                      return (
                        <td
                          key={m}
                          title={
                            isSettled
                              ? 'Ô công thức tự động (đã tổng kết sau khi chi BQL)'
                              : 'Chưa chi BQL tháng này — sẽ tự động tính sau khi lập bảng chi BQL'
                          }
                          className="number formula-locked"
                        >
                          {isSettled && val !== 0 ? numFmt(val) : ''}
                        </td>
                      );
                    })}
                    <td
                      title="Ô công thức tổng cộng các tháng đã chi BQL (không cho phép chỉnh sửa)"
                      className="number formula-locked tc-cell"
                    >
                      {settledMonthsCount > 0 ? numFmt(rowTotal) : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const buildPeriodSpreadsheetHtml = (
    activity,
    rowsSlice,
    config,
    periodSums,
    { isFirstPage = true, isLastPage = true, pageNum = 1, totalPages = 1 } = {}
  ) => {
    const soGd =
      resolvedSignerInfo.soGD ||
      meta?.school_info?.so_gd ||
      'SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH';
    const tenTruong =
      resolvedSignerInfo.tenTruongUpper ||
      meta?.school_info?.ten_truong_upper ||
      'TRƯỜNG THCS VÀ THPT LÊ THỊ HỒNG GẤM';
    const chucVuKy =
      resolvedSignerInfo.chucVuKyUpper ||
      meta?.school_info?.chuc_vu_ky_upper ||
      meta?.school_info?.chuc_vu_ky ||
      'PHÓ HIỆU TRƯỞNG';
    const nguoiKy = resolvedSignerInfo.nguoiKy || meta?.school_info?.nguoi_ky || '';
    const nguoiLap = user?.fullname || user?.ho_ten || 'Trần Thị Hồng Cẩm';
    const [yyyy, mm, dd] = getTodayVN().split('-');
    const monthNote = filters.thang ? ` — Tháng ${filters.thang}` : '';
    const pageBadge = totalPages > 1 ? ` (Trang ${pageNum}/${totalPages})` : '';

    const bodyHtml = rowsSlice.length
      ? rowsSlice
          .map((period) => {
            const th = period.tong_hop || {};
            return `<tr>
              <td class="c bold">${escapeHtml(formatExcelMonthCode(period))}</td>
              <td class="r bold">${numFmt(th.so_hoc_sinh)}</td>
              <td class="r bold blue">${numFmt(th.doanh_thu)}</td>
              <td class="r">${numFmt(th.trich_giu_lai)}</td>
              <td class="r">${numFmt(th.hoa_don)}</td>
              <td class="r">${numFmt(th.thue_tndn)}</td>
              <td class="r">${numFmt(th.co_so_vat_chat)}</td>
              <td class="r">${Number(th.tien_to_truong) > 0 ? numFmt(th.tien_to_truong) : ''}</td>
              <td class="r">${Number(th.tien_gvcn) > 0 ? numFmt(th.tien_gvcn) : ''}</td>
              <td class="r bold bql">${numFmt(th.quy_bql)}</td>
              <td class="l">${escapeHtml(period.ghi_chu || '')}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="11" class="c" style="padding:18px;color:#475569;">Chưa có dữ liệu đợt thu</td></tr>`;

    const tfootHtml =
      isLastPage && rowsSlice.length
        ? `<tr class="total-row">
            <td colspan="2" class="c bold">Tổng cộng</td>
            <td class="r bold blue">${numFmt(periodSums.doanh_thu)}</td>
            <td class="r bold">${numFmt(periodSums.trich_giu_lai)}</td>
            <td class="r bold">${numFmt(periodSums.hoa_don)}</td>
            <td class="r bold">${numFmt(periodSums.thue_tndn)}</td>
            <td class="r bold">${numFmt(periodSums.co_so_vat_chat)}</td>
            <td class="r bold">${numFmt(periodSums.tien_to_truong)}</td>
            <td class="r bold">${numFmt(periodSums.tien_gvcn)}</td>
            <td class="r bold bql-total">${numFmt(periodSums.quy_bql)}</td>
            <td></td>
          </tr>`
        : '';

    return `
      <div class="kphd-doc-sheet">
        <style>
          .kphd-doc-sheet { font-family: "Times New Roman", Times, serif !important; color: #000000; background: #ffffff; width: 100%; }
          .kphd-doc-sheet * { box-sizing: border-box; font-family: "Times New Roman", Times, serif !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .kphd-doc-hdr { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; font-size: 11pt; }
          .kphd-doc-hdr > div { text-align: center; }
          .kphd-doc-title { text-align: center; margin: 6px 0 12px; }
          .kphd-doc-title h1 { margin: 0; font-size: 14.5pt; font-weight: 700; text-transform: uppercase; }
          .kphd-doc-title p { margin: 3px 0 0; font-style: italic; font-size: 11pt; }
          .kphd-doc-tbl { width: 100%; border-collapse: collapse; font-family: "Times New Roman", Times, serif !important; font-size: 10.5pt; }
          .kphd-doc-tbl th, .kphd-doc-tbl td { border: 1px solid #334155; padding: 6px 7px; vertical-align: middle; }
          .kphd-doc-tbl thead th { background: #f1f5f9 !important; font-weight: 700; text-align: center; color: #000000; }
          .kphd-doc-tbl thead th.grp { background: #e0f2fe !important; color: #1e3a8a; }
          .kphd-doc-tbl thead th.bql-th { background: #d1fae5 !important; color: #065f46; }
          .kphd-doc-tbl td.c { text-align: center; white-space: nowrap; }
          .kphd-doc-tbl td.r { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
          .kphd-doc-tbl td.l { text-align: left; }
          .kphd-doc-tbl .bold { font-weight: 700; }
          .kphd-doc-tbl .blue { color: #0369a1; }
          .kphd-doc-tbl td.bql { background: #ecfdf5 !important; color: #065f46; }
          .kphd-doc-tbl tr.total-row td { background: #dbeafe !important; color: #1e3a8a; font-weight: 700; border-top: 2px solid #0284c7; }
          .kphd-doc-tbl tr.total-row td.bql-total { background: #a7f3d0 !important; color: #064e3b; }
          .kphd-doc-sigs { display: flex; justify-content: space-between; margin-top: 18px; padding: 0 28px; font-size: 11.5pt; page-break-inside: avoid; }
          .kphd-doc-sigs > div { text-align: center; min-width: 220px; }
          .kphd-sig-space { height: 60px; }
        </style>

        ${
          isFirstPage
            ? `<div class="kphd-doc-hdr">
                <div>
                  <div>${escapeHtml(soGd)}</div>
                  <div style="font-weight:700;">${escapeHtml(tenTruong)}</div>
                </div>
                <div>
                  <div style="font-weight:700;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                  <div style="font-weight:700;text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
                </div>
              </div>
              <div class="kphd-doc-title">
                <h1>BẢNG TÍNH KINH PHÍ ${escapeHtml(activityFullLabel(activity).toUpperCase())}</h1>
                <p>Năm học ${escapeHtml(systemNamHoc)}${escapeHtml(monthNote)}${escapeHtml(pageBadge)}</p>
              </div>`
            : `<div style="display:flex;justify-content:space-between;margin-bottom:8px;font-weight:700;font-size:10.5pt;">
                <span>BẢNG TÍNH KINH PHÍ ${escapeHtml(activityFullLabel(activity).toUpperCase())} (${escapeHtml(systemNamHoc)})</span>
                <span>Trang ${pageNum}/${totalPages}</span>
              </div>`
        }

        <table class="kphd-doc-tbl">
          <thead>
            <tr>
              <th rowspan="2">THÁNG</th>
              <th rowspan="2">SLHS</th>
              <th rowspan="2">SỐ TIỀN</th>
              <th>TỶ LỆ</th>
              <th>XUẤT HĐ</th>
              <th colspan="5" class="grp">SỐ TIỀN</th>
              <th rowspan="2">GHI CHÚ</th>
            </tr>
            <tr>
              <th>${Number(config?.ty_le_trich ?? 0)}%</th>
              <th>${Number(config?.ty_le_hoa_don ?? 0)}%</th>
              <th>THUẾ ${Number(config?.ty_le_thue_tndn ?? 2)}%</th>
              <th>CSVC ${Number(config?.ty_le_csvc ?? 5)}%</th>
              <th>TT</th>
              <th>GVCN</th>
              <th class="bql-th">BQL</th>
            </tr>
          </thead>
          <tbody>
            ${bodyHtml}
            ${tfootHtml}
          </tbody>
        </table>

        ${
          isLastPage
            ? `<div class="kphd-doc-sigs">
                <div>
                  <div style="margin-bottom:4px;">&nbsp;</div>
                  <div style="font-weight:700;">PHỤ TRÁCH KẾ TOÁN</div>
                  <div class="kphd-sig-space"></div>
                  <div style="font-weight:700;">${escapeHtml(nguoiLap)}</div>
                </div>
                <div>
                  <div style="font-style:italic;margin-bottom:4px;">TP. Hồ Chí Minh, ngày ${dd} tháng ${mm} năm ${yyyy}</div>
                  <div style="font-weight:700;text-transform:uppercase;">${escapeHtml(chucVuKy)}</div>
                  <div class="kphd-sig-space"></div>
                  <div style="font-weight:700;">${escapeHtml(nguoiKy)}</div>
                </div>
              </div>`
            : ''
        }
      </div>
    `;
  };

  const handlePrintPeriodTable = (activity, data, config, periodSums) => {
    const inner = buildPeriodSpreadsheetHtml(activity, data, config, periodSums, {
      isFirstPage: true,
      isLastPage: true,
      pageNum: 1,
      totalPages: 1,
    });
    const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8" /><title>Bảng tính ${escapeHtml(
      activityLabel(activity)
    )} - ${escapeHtml(systemNamHoc)}</title><style>@page { size: A4 landscape; margin: 10mm 12mm; } body { margin: 0; padding: 0; background: #fff; }</style></head><body>${inner}</body></html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 1500);
    }, 220);
  };

  const handleExportPeriodTablePDF = async (activity, data, config, periodSums) => {
    if (exportingPdfAct) return;
    setExportingPdfAct(activity);
    let container = null;
    try {
      container = document.createElement('div');
      container.style.position = 'fixed';
      container.style.left = '0';
      container.style.top = '0';
      container.style.width = '1120px';
      container.style.padding = '16px 20px';
      container.style.background = '#ffffff';
      container.style.zIndex = '-9999';
      container.style.pointerEvents = 'none';
      document.body.appendChild(container);

      const pdf = new jsPDF({
        unit: 'mm',
        format: 'a4',
        orientation: 'landscape',
        compress: true,
      });

      const pageSize = 22;
      const chunks = [];
      if (!data.length) {
        chunks.push([]);
      } else {
        for (let i = 0; i < data.length; i += pageSize) {
          chunks.push(data.slice(i, i + pageSize));
        }
      }

      for (let idx = 0; idx < chunks.length; idx += 1) {
        container.innerHTML = buildPeriodSpreadsheetHtml(
          activity,
          chunks[idx],
          config,
          periodSums,
          {
            isFirstPage: idx === 0,
            isLastPage: idx === chunks.length - 1,
            pageNum: idx + 1,
            totalPages: chunks.length,
          }
        );
        const canvas = await html2canvas(container, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
        });
        if (idx > 0) pdf.addPage();
        const imgData = canvas.toDataURL('image/jpeg', 0.98);
        const pageW = 297;
        const pageH = 210;
        let targetW = pageW - 16;
        let targetH = (canvas.height * targetW) / canvas.width;
        if (targetH > pageH - 14) {
          targetH = pageH - 14;
          targetW = (canvas.width * targetH) / canvas.height;
        }
        const xOffset = (pageW - targetW) / 2;
        pdf.addImage(imgData, 'JPEG', xOffset, 7, targetW, targetH, undefined, 'FAST');
      }

      pdf.save(`Bang_tinh_${activity}_${systemNamHoc}.pdf`);
    } catch {
      notify('error', 'Không xuất được file PDF');
    } finally {
      if (container) container.remove();
      setExportingPdfAct(null);
    }
  };

  const resolveSheetDetailForPrint = async (sheetOrModal) => {
    if (Array.isArray(sheetOrModal?.rows) && sheetOrModal.rows.length > 0) {
      const calcRows = livePaymentCalc?.rows || sheetOrModal.rows;
      return {
        ...sheetOrModal,
        nguoi_nhan: calcRows.map((r, i) => ({
          ...r,
          stt: i + 1,
          so_tien: Math.round(Number(r._live_so_tien ?? r.so_tien ?? 0)),
        })),
      };
    }
    if (
      sheetOrModal?.trang_thai === 'da_chot' &&
      Array.isArray(sheetOrModal?.nguoi_nhan) &&
      sheetOrModal.nguoi_nhan.length > 0
    ) {
      return sheetOrModal;
    }
    const { data } = await api.get(`${BASE}/bang-chi/${sheetOrModal.id}`);
    return data?.data || sheetOrModal;
  };

  const buildPaymentSheetPrintHtml = (sheetData) => {
    const soGd =
      resolvedSignerInfo.soGD ||
      meta?.school_info?.so_gd ||
      'SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH';
    const tenTruong =
      resolvedSignerInfo.tenTruongUpper ||
      meta?.school_info?.ten_truong_upper ||
      'TRƯỜNG THCS VÀ THPT LÊ THỊ HỒNG GẤM';
    const chucVuKy =
      resolvedSignerInfo.chucVuKy ||
      meta?.school_info?.chuc_vu_ky ||
      resolvedSignerInfo.chucVuKyUpper ||
      'Phó Hiệu Trưởng';
    const nguoiKy = resolvedSignerInfo.nguoiKy || meta?.school_info?.nguoi_ky || '';

    const members = [...(sheetData.nguoi_nhan || [])]
      .filter((r) => String(r.ho_ten || '').trim())
      .sort((a, b) => (Number(a.stt) || 0) - (Number(b.stt) || 0));

    const accountantRow = members.find((m) =>
      String(m.nhiem_vu || '').toLowerCase().includes('kế toán')
    );
    const isCurrentKeToan = user?.is_ke_toan === true || user?.role === 'ke_toan';
    const accountantName =
      accountantRow?.ho_ten ||
      (isCurrentKeToan && (user?.fullname || user?.ho_ten)
        ? user.fullname || user.ho_ten
        : 'Trần Thị Hồng Cẩm');

    const dateStr = String(sheetData.ngay_lap || getTodayVN()).slice(0, 10);
    const [yyyy, mm, dd] = dateStr.split('-');

    const rawTitle = String(sheetData.ten_bang || 'BẢNG CHI HỖ TRỢ BAN QUẢN LÝ').trim();
    const idxMonth = rawTitle.toUpperCase().lastIndexOf(' THÁNG ');
    const titleLine1 = idxMonth > 12 ? rawTitle.slice(0, idxMonth).trim() : rawTitle;
    const titleLine2 = idxMonth > 12 ? rawTitle.slice(idxMonth + 1).trim() : '';

    const totalAmount = members.reduce(
      (sum, r) => sum + Math.round(Number(r.so_tien) || 0),
      0
    );
    const totalHeSo = members.reduce(
      (sum, r) => sum + ((Number(r.he_so) || 0) > 0 ? Number(r.he_so) : 0),
      0
    );
    const wordsRaw = docSoThanhChu(totalAmount) || 'Không đồng.';
    const wordsFormatted = wordsRaw.endsWith('./.')
      ? wordsRaw
      : wordsRaw.endsWith('.')
      ? `${wordsRaw}/.`
      : `${wordsRaw}./.`;

    const isCompact = members.length > 20;

    const rowsHtml = members.length
      ? members
          .map((r, index) => {
            const hs = Number(r.he_so) || 0;
            const heSoCell = hs > 0 ? hs.toFixed(1) : '';
            const gvcnClass = String(r.ma_nhan_su || '').trim();
            const rawNote = String(r.ghi_chu || '').trim();
            const ghiChuCell = isGvcnRecipientRow(r)
              ? escapeHtml(
                  gvcnClass && rawNote && !rawNote.includes(gvcnClass)
                    ? `${gvcnClass} - ${rawNote}`
                    : gvcnClass || rawNote
                )
              : escapeHtml(rawNote);
            return `<tr>
              <td class="c">${index + 1}</td>
              <td class="l">${escapeHtml(r.ho_ten)}</td>
              <td class="c">${escapeHtml(r.nhiem_vu || '')}</td>
              <td class="c">${heSoCell}</td>
              <td class="r">${numFmt(r.so_tien)}</td>
              <td class="c">${escapeHtml(r.so_tai_khoan || '')}</td>
              <td class="c">${ghiChuCell}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="7" class="c" style="padding:14px;">Chưa có danh sách người nhận</td></tr>`;

    return `
      <div class="kphd-pay-doc${isCompact ? ' compact' : ''}">
        <style>
          .kphd-pay-doc { font-family: "Times New Roman", Times, serif !important; color: #000000; background: #ffffff; width: 100%; font-size: 11.5pt; line-height: 1.25; }
          .kphd-pay-doc * { box-sizing: border-box; font-family: "Times New Roman", Times, serif !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .kphd-pay-doc.compact { font-size: 10.5pt; line-height: 1.18; }
          .pay-hdr { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
          .pay-hdr-left { text-align: center; width: 42%; }
          .pay-hdr-right { text-align: center; width: 56%; }
          .pay-hdr-date { text-align: right; font-style: italic; margin-top: 4px; }
          .pay-title { text-align: center; margin: 8px 0 10px; }
          .pay-title h1 { margin: 0; font-size: 13.5pt; font-weight: 700; text-transform: uppercase; line-height: 1.3; }
          .kphd-pay-doc.compact .pay-title h1 { font-size: 12.5pt; }
          .pay-tbl { width: 100%; border-collapse: collapse; font-size: inherit; }
          .pay-tbl th, .pay-tbl td { border: 1px solid #0f172a; padding: 4px 6px; vertical-align: middle; }
          .kphd-pay-doc.compact .pay-tbl th, .kphd-pay-doc.compact .pay-tbl td { padding: 2.6px 5px; }
          .pay-tbl thead th { font-weight: 700; text-align: center; background: #ffffff; }
          .pay-tbl td.c { text-align: center; white-space: nowrap; }
          .pay-tbl td.l { text-align: left; }
          .pay-tbl td.r { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
          .pay-tbl tr.total-row td { font-weight: 700; background: #ffffff !important; color: #000000; border-top: 1.5px solid #000000; border-bottom: 3px double #000000; }
          .pay-words { margin-top: 7px; font-weight: 700; font-style: italic; }
          .pay-sigs { display: flex; justify-content: space-between; margin-top: 12px; padding: 0 24px; page-break-inside: avoid; }
          .pay-sigs > div { text-align: center; min-width: 200px; }
          .pay-sig-role { font-weight: 700; }
          .pay-sig-space { height: 52px; }
          .kphd-pay-doc.compact .pay-sig-space { height: 42px; }
          .pay-sig-name { font-weight: 700; }
        </style>

        <div class="pay-hdr">
          <div class="pay-hdr-left">
            <div>${escapeHtml(soGd)}</div>
            <div style="font-weight:700;">${escapeHtml(tenTruong)}</div>
            <div>****</div>
          </div>
          <div class="pay-hdr-right">
            <div style="font-weight:700;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
            <div style="font-weight:700;text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
            <div class="pay-hdr-date">TP. Hồ Chí Minh, ngày ${dd || '  '} tháng ${mm || '  '} năm ${yyyy || '    '}</div>
          </div>
        </div>

        <div class="pay-title">
          <h1>${escapeHtml(titleLine1)}${titleLine2 ? `<br/>${escapeHtml(titleLine2)}` : ''}</h1>
        </div>

        <table class="pay-tbl">
          <thead>
            <tr>
              <th style="width:36px;">STT</th>
              <th>HỌ VÀ TÊN</th>
              <th>NHIỆM VỤ</th>
              <th style="width:62px;">HỆ SỐ</th>
              <th style="width:100px;">SỐ TIỀN</th>
              <th style="width:120px;">TÀI KHOẢN</th>
              <th style="width:76px;">GHI CHÚ</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr class="total-row">
              <td></td>
              <td class="c">Cộng</td>
              <td></td>
              <td class="c">${totalHeSo > 0 ? totalHeSo.toFixed(2) : ''}</td>
              <td class="r">${numFmt(totalAmount)}</td>
              <td></td>
              <td></td>
            </tr>
          </tbody>
        </table>

        <div class="pay-words">
          Số tiền bằng chữ: ${escapeHtml(wordsFormatted)}
        </div>

        <div class="pay-sigs">
          <div>
            <div class="pay-sig-role">Phụ trách kế toán</div>
            <div class="pay-sig-space"></div>
            <div class="pay-sig-name">${escapeHtml(accountantName)}</div>
          </div>
          <div>
            <div class="pay-sig-role">${escapeHtml(chucVuKy)}</div>
            <div class="pay-sig-space"></div>
            <div class="pay-sig-name">${escapeHtml(nguoiKy)}</div>
          </div>
        </div>
      </div>
    `;
  };

  const buildPaymentFileBaseName = (sheetData) => {
    const titleUpper = String(sheetData?.ten_bang || '').toUpperCase();
    const act =
      sheetData?.ky?.loai_hoat_dong ||
      (titleUpper.includes('TIẾNG ANH')
        ? 'tieng_anh'
        : titleUpper.includes('TRÍ TUỆ NHÂN TẠO') || titleUpper.includes('(AI)') || titleUpper.includes('HỌC AI') || titleUpper.includes('QUẢN LÝ AI') || titleUpper.includes('CÂU LẠC BỘ AI') || titleUpper.includes('CLB AI')
        ? 'ai'
        : 'bong_ban');
    const actName = act === 'tieng_anh' ? 'TIẾNG ANH' : act === 'ai' ? 'AI' : 'CLB BÓNG BÀN';
    const namHoc = sheetData?.ky?.nam_hoc || systemNamHoc || '';
    const titleMonthMatch = String(sheetData?.ten_bang || '').match(/THÁNG\s*0?(\d{1,2})/i);
    const thang = titleMonthMatch
      ? Number(titleMonthMatch[1])
      : Number(sheetData?.ky?.thang) || '';
    return `BQL - ${actName} ${namHoc}${thang ? ` THANG ${thang}` : ''}`
      .replace(/\s+/g, ' ')
      .trim();
  };

  const handlePrintPaymentSheet = async (sheetOrModal) => {
    try {
      const fullSheet = await resolveSheetDetailForPrint(sheetOrModal);
      const inner = buildPaymentSheetPrintHtml(fullSheet);
      const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8" /><title>${escapeHtml(
        buildPaymentFileBaseName(fullSheet)
      )}</title><style>@page { size: A4 portrait; margin: 9mm 11mm; } body { margin: 0; padding: 0; background: #fff; }</style></head><body>${inner}</body></html>`;

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document;
      if (!doc) {
        iframe.remove();
        return;
      }
      doc.open();
      doc.write(html);
      doc.close();
      window.setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        window.setTimeout(() => iframe.remove(), 1500);
      }, 220);
    } catch {
      notify('error', 'Không tải được dữ liệu in bảng chi');
    }
  };

  const handleExportPaymentSheetPDF = async (sheetOrModal) => {
    if (exportingPaymentPdfId) return;
    setExportingPaymentPdfId(sheetOrModal.id);
    let container = null;
    try {
      const fullSheet = await resolveSheetDetailForPrint(sheetOrModal);
      container = document.createElement('div');
      container.style.position = 'fixed';
      container.style.left = '0';
      container.style.top = '0';
      container.style.width = '794px';
      container.style.padding = '16px 22px';
      container.style.background = '#ffffff';
      container.style.zIndex = '-9999';
      container.style.pointerEvents = 'none';
      container.innerHTML = buildPaymentSheetPrintHtml(fullSheet);
      document.body.appendChild(container);

      const canvas = await html2canvas(container, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
      });
      const pdf = new jsPDF({
        unit: 'mm',
        format: 'a4',
        orientation: 'portrait',
        compress: true,
      });
      const imgData = canvas.toDataURL('image/jpeg', 0.98);
      const pageW = 210;
      const pageH = 297;
      let targetW = pageW - 14;
      let targetH = (canvas.height * targetW) / canvas.width;
      if (targetH > pageH - 12) {
        targetH = pageH - 12;
        targetW = (canvas.width * targetH) / canvas.height;
      }
      const xOffset = (pageW - targetW) / 2;
      pdf.addImage(imgData, 'JPEG', xOffset, 6, targetW, targetH, undefined, 'FAST');
      pdf.save(`${buildPaymentFileBaseName(fullSheet)}.pdf`);
    } catch {
      notify('error', 'Không xuất được file PDF bảng chi');
    } finally {
      if (container) container.remove();
      setExportingPaymentPdfId(null);
    }
  };

  const renderPeriodTable = (activity) => {
    const data = activityPeriods(activity);
    const config = meta?.activities?.[activity] || DEFAULT_ACTIVITY_CFG[activity];

    const periodSums = data.reduce(
      (acc, p) => ({
        so_hoc_sinh: acc.so_hoc_sinh + (Number(p.tong_hop?.so_hoc_sinh) || 0),
        doanh_thu: acc.doanh_thu + (Number(p.tong_hop?.doanh_thu) || 0),
        trich_giu_lai: acc.trich_giu_lai + (Number(p.tong_hop?.trich_giu_lai) || 0),
        hoa_don: acc.hoa_don + (Number(p.tong_hop?.hoa_don) || 0),
        thue_tndn: acc.thue_tndn + (Number(p.tong_hop?.thue_tndn) || 0),
        co_so_vat_chat: acc.co_so_vat_chat + (Number(p.tong_hop?.co_so_vat_chat) || 0),
        tien_to_truong: acc.tien_to_truong + (Number(p.tong_hop?.tien_to_truong) || 0),
        tien_gvcn: acc.tien_gvcn + (Number(p.tong_hop?.tien_gvcn) || 0),
        quy_bql: acc.quy_bql + (Number(p.tong_hop?.quy_bql) || 0),
      }),
      {
        so_hoc_sinh: 0,
        doanh_thu: 0,
        trich_giu_lai: 0,
        hoa_don: 0,
        thue_tndn: 0,
        co_so_vat_chat: 0,
        tien_to_truong: 0,
        tien_gvcn: 0,
        quy_bql: 0,
      }
    );

    return (
      <>
        <div className="kphd-table-card">
          <div className="kphd-matrix-bar">
            <div className="kphd-matrix-bar-title">
              <span className={`kphd-matrix-icon ${activity}`}>
                <i className={`fas ${activityIcon(activity)}`} />
              </span>
              <h2>Bảng tính {activityLabel(activity)}</h2>
              <span className={`kphd-activity-badge ${activity}`}>{data.length} đợt thu</span>
            </div>
            <div className="kphd-head-actions">
              <button
                className="kphd-btn excel sm"
                type="button"
                title={`Xuất file Excel Bảng tính ${activityLabel(activity)}`}
                onClick={() =>
                  download(
                    `${BASE}/bang-tinh/xuat?nam_hoc=${encodeURIComponent(
                      systemNamHoc
                    )}&loai_hoat_dong=${activity}${filters.thang ? `&thang=${filters.thang}` : ''}`,
                    `bang_tinh_${activity}_${systemNamHoc}.xlsx`
                  )
                }
              >
                <i className="fas fa-file-excel" /> Xuất Excel
              </button>
              <button
                className="kphd-btn pdf sm"
                type="button"
                disabled={exportingPdfAct === activity}
                title={`Xuất file PDF A4 ngang Bảng tính ${activityLabel(activity)}`}
                onClick={() => handleExportPeriodTablePDF(activity, data, config, periodSums)}
              >
                <i
                  className={`fas ${
                    exportingPdfAct === activity ? 'fa-spinner fa-spin' : 'fa-file-pdf'
                  }`}
                />{' '}
                {exportingPdfAct === activity ? 'Đang xuất...' : 'Xuất PDF'}
              </button>
              <button
                className="kphd-btn print sm"
                type="button"
                title={`In Bảng tính ${activityLabel(activity)}`}
                onClick={() => handlePrintPeriodTable(activity, data, config, periodSums)}
              >
                <i className="fas fa-print" /> In
              </button>
              <button
                className="kphd-btn sm"
                type="button"
                title={`Thiết lập định mức năm học cho ${activityLabel(activity)}`}
                onClick={() => openSettingsModal(activity)}
              >
                <i className="fas fa-sliders-h" /> Thiết lập
              </button>
              <button
                className="kphd-btn primary sm"
                type="button"
                onClick={() => openCreatePeriod(activity)}
              >
                <i className="fas fa-plus" /> Tạo đợt thu mới
              </button>
            </div>
          </div>

          <div className="kphd-table-wrap">
            <table className="kphd-table kphd-excel-grid">
              <thead>
                <tr>
                  <th rowSpan="2" className="center">
                    THÁNG
                  </th>
                  <th rowSpan="2" className="center th-input-sky">
                    SLHS
                  </th>
                  <th rowSpan="2" className="center th-input-sky">
                    SỐ TIỀN
                  </th>
                  <th className="center th-sage">TỶ LỆ</th>
                  <th className="center th-sage">XUẤT HĐ</th>
                  <th colSpan="5" className="center group-th">
                    SỐ TIỀN
                  </th>
                  <th rowSpan="2" className="center">
                    GHI CHÚ
                  </th>
                  <th rowSpan="2" className="center">
                    NGÀY HĐ
                  </th>
                  <th
                    rowSpan="2"
                    className="center th-input-sky"
                    title="Số lượng học sinh (chỉ hiển thị trên màn hình, không in)"
                  >
                    SỐ HS
                  </th>
                  <th rowSpan="2" className="center">
                    TRẠNG THÁI
                  </th>
                  <th rowSpan="2" className="center">
                    THAO TÁC
                  </th>
                </tr>
                <tr className="kphd-subhead-row">
                  <th className="center th-sage-sub">{Number(config?.ty_le_trich ?? 0)}%</th>
                  <th className="center th-sage-sub">{Number(config?.ty_le_hoa_don ?? 0)}%</th>
                  <th className="center th-sub-blue">THUẾ {Number(config?.ty_le_thue_tndn ?? 2)}%</th>
                  <th className="center th-sub-blue">CSVC {Number(config?.ty_le_csvc ?? 5)}%</th>
                  <th className="center th-sub-blue">TT</th>
                  <th className="center th-sub-blue">GVCN</th>
                  <th className="center bql-highlight-th">BQL</th>
                </tr>
              </thead>
              <tbody>
                {data.map((period) => {
                  const isLocked = period.trang_thai === 'da_chot';
                  const th = period.tong_hop || {};
                  const isHalfPrice =
                    config?.don_gia &&
                    Number(period.don_gia) > 0 &&
                    Number(period.don_gia) < Number(config.don_gia) * 0.75;

                  return (
                    <tr key={period.id}>
                      <td
                        className="center strong formula-locked"
                        title={`Mã tự động: ${formatExcelMonthCode(period)} (${dateLabel(
                          period.tu_ngay
                        )} – ${dateLabel(period.den_ngay)}) — Không sửa tay`}
                      >
                        <span>{formatExcelMonthCode(period)}</span>
                        {isHalfPrice && <span className="kphd-mini-tag">50%</span>}
                      </td>
                      <td className={`number strong${isLocked ? '' : ' input-sky-td'}`}>
                        {isLocked ? (
                          <span className="kphd-locked-cell-val" title="Đợt thu đã chốt sổ">
                            {numFmt(th.so_hoc_sinh)}
                          </span>
                        ) : (
                          <ClearOnFocusNumberInput
                            min={1}
                            className="kphd-grid-input right"
                            title="Số lượng học sinh phải từ 1 trở lên"
                            value={period.so_hs_thu_cong || th.so_hoc_sinh || 1}
                            onCommit={(val) => {
                              if (Number(val) >= 1) {
                                quickPatchPeriod(period.id, { so_hs_thu_cong: val });
                              } else {
                                notify('error', 'Số lượng HS phải ≥ 1');
                              }
                            }}
                          />
                        )}
                      </td>
                      <td
                        className={`number strong blue-num${isLocked ? ' formula-locked' : ' input-sky-td'}`}
                        title={
                          isLocked
                            ? 'Đợt thu đã chốt sổ'
                            : 'Nhập trực tiếp số tiền (nhập 0 để tự động tính lại theo SLHS × Đơn giá)'
                        }
                      >
                        {isLocked ? (
                          <span className="kphd-locked-cell-val">{numFmt(th.doanh_thu)}</span>
                        ) : (
                          <ClearOnFocusMoneyInput
                            className="kphd-grid-input right money-wide"
                            title="Nhập trực tiếp số tiền (nhập 0 để tự động tính lại theo SLHS × Đơn giá)"
                            value={th.doanh_thu}
                            onCommit={(val) =>
                              quickPatchPeriod(period.id, { doanh_thu_thu_cong: val })
                            }
                          />
                        )}
                      </td>
                      <td
                        className="number formula-locked"
                        title={`Công thức: = Số tiền × ${period.ty_le_trich}% (không cho phép chỉnh sửa)`}
                      >
                        {numFmt(th.trich_giu_lai)}
                      </td>
                      <td
                        className="number formula-locked"
                        title={`Công thức: = Số tiền − Phần trích (${period.ty_le_hoa_don}%) (không cho phép chỉnh sửa)`}
                      >
                        {numFmt(th.hoa_don)}
                      </td>
                      <td
                        className="number formula-locked"
                        title={`Công thức: = Số tiền × ${period.ty_le_thue_tndn}% (không cho phép chỉnh sửa)`}
                      >
                        {numFmt(th.thue_tndn)}
                      </td>
                      <td
                        className="number formula-locked"
                        title={`Công thức: = (Phần trích − Thuế) × ${period.ty_le_csvc}% (không cho phép chỉnh sửa)`}
                      >
                        {numFmt(th.co_so_vat_chat)}
                      </td>
                      <td
                        className="number formula-locked"
                        title="Công thức: Định mức Tổ trưởng Đợt 1 từ Thiết lập (Đợt 2+ tự động bằng 0)"
                      >
                        {Number(th.tien_to_truong) > 0 ? numFmt(th.tien_to_truong) : ''}
                      </td>
                      <td
                        className="number formula-locked"
                        title="Công thức: = Số lớp × Định mức GVCN ở Đợt 1 (Đợt 2+ tự động bằng 0)"
                      >
                        {Number(th.tien_gvcn) > 0 ? numFmt(th.tien_gvcn) : ''}
                      </td>
                      <td
                        className={`number strong bql-highlight-td formula-locked ${
                          th.quy_bql < 0 ? 'negative' : ''
                        }`}
                        title="Công thức: = Phần trích − Thuế − CSVC − TT − GVCN (không cho phép chỉnh sửa)"
                      >
                        {numFmt(th.quy_bql)}
                      </td>
                      <td>
                        {isLocked ? (
                          period.ghi_chu || ''
                        ) : (
                          <InlineTextCell
                            placeholder="VD: HD 58"
                            value={period.ghi_chu || ''}
                            onCommit={(val) => quickPatchPeriod(period.id, { ghi_chu: val })}
                          />
                        )}
                      </td>
                      <td className="center">
                        {isLocked ? (
                          period.ngay_hoa_don ? dateLabel(period.ngay_hoa_don) : ''
                        ) : (
                          <InlineDateCell
                            value={period.ngay_hoa_don}
                            onCommit={(val) => quickPatchPeriod(period.id, { ngay_hoa_don: val })}
                          />
                        )}
                      </td>
                      <td
                        className="number strong formula-locked"
                        title="Số lượng học sinh của đợt thu (chỉ hiển thị, không in)"
                      >
                        {numFmt(th.so_hoc_sinh)}
                      </td>
                      <td className="center">
                        <span className={`kphd-status ${period.trang_thai}`}>
                          <i
                            className={`fas ${
                              period.trang_thai === 'da_chot' ? 'fa-lock' : 'fa-pen'
                            }`}
                          />
                          {statusLabel(period.trang_thai)}
                        </span>
                      </td>
                      <td>
                        <div className="kphd-actions center">
                          <button
                            type="button"
                            className="kphd-icon-btn lock"
                            title={
                              period.trang_thai === 'da_chot' ? 'Mở khóa đợt thu' : 'Chốt đợt thu'
                            }
                            aria-label={
                              period.trang_thai === 'da_chot'
                                ? `Mở khóa ${period.ten_dot}`
                                : `Chốt ${period.ten_dot}`
                            }
                            onClick={() => togglePeriodLock(period)}
                          >
                            <i
                              className={`fas ${
                                period.trang_thai === 'da_chot' ? 'fa-lock-open' : 'fa-lock'
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            className="kphd-icon-btn danger"
                            title="Xóa đợt thu"
                            aria-label={`Xóa ${period.ten_dot}`}
                            disabled={period.trang_thai === 'da_chot'}
                            onClick={() => deletePeriod(period)}
                          >
                            <i className="fas fa-trash-alt" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!data.length && (
                  <tr>
                    <td colSpan="15" className="empty">
                      <EmptyState
                        icon="fa-calendar-plus"
                        title={`Chưa có đợt thu ${activityLabel(activity)}`}
                        description={`Hãy tạo đợt thu ${activityLabel(
                          activity
                        )} đầu tiên cho năm học ${systemNamHoc}.`}
                        action={
                          <button
                            type="button"
                            className="kphd-btn primary"
                            onClick={() => openCreatePeriod(activity)}
                          >
                            <i className="fas fa-plus" /> Tạo đợt thu {activityLabel(activity)}
                          </button>
                        }
                      />
                    </td>
                  </tr>
                )}
              </tbody>
              {data.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan="2" className="center strong formula-locked">
                      Tổng cộng
                    </td>
                    <td className="number strong blue-num formula-locked">
                      {numFmt(periodSums.doanh_thu)}
                    </td>
                    <td className="number strong formula-locked">{numFmt(periodSums.trich_giu_lai)}</td>
                    <td className="number strong formula-locked">{numFmt(periodSums.hoa_don)}</td>
                    <td className="number strong formula-locked">{numFmt(periodSums.thue_tndn)}</td>
                    <td className="number strong formula-locked">
                      {numFmt(periodSums.co_so_vat_chat)}
                    </td>
                    <td className="number strong formula-locked">
                      {numFmt(periodSums.tien_to_truong)}
                    </td>
                    <td className="number strong formula-locked">{numFmt(periodSums.tien_gvcn)}</td>
                    <td
                      className={`number strong bql-highlight-td formula-locked ${
                        periodSums.quy_bql < 0 ? 'negative' : ''
                      }`}
                    >
                      {numFmt(periodSums.quy_bql)}
                    </td>
                    <td colSpan="2" />
                    <td className="number strong formula-locked" title="Tổng số lượng học sinh">
                      {numFmt(periodSums.so_hoc_sinh)}
                    </td>
                    <td colSpan="2" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {renderMonthlySummaryMatrix(activity)}
      </>
    );
  };

  return (
    <div className="kphd-page">
      {toast && (
        <div className={`kphd-toast ${toast.type}`} role="status">
          <i
            className={`fas ${
              toast.type === 'success' ? 'fa-check-circle' : 'fa-exclamation-circle'
            }`}
          />
          <span>{toast.message}</span>
        </div>
      )}

      {/* ─── THANH ĐIỀU HƯỚNG & BỘ LỌC TINH GỌN (ĐỒNG BỘ KẾ TOÁN XANH DƯƠNG) ─── */}
      <header className="kphd-workspace-bar">
        <div className="kphd-ws-row1">
          <div className="kphd-brand-badge">
            <span className="kphd-brand-icon">
              <i className="fas fa-table-tennis" />
            </span>
            <div>
              <strong>CLB BÓNG BÀN · TIẾNG ANH · AI</strong>
              <small>Kế toán CLB Bóng bàn, Tiếng Anh & AI</small>
            </div>
          </div>

          <nav className="kphd-tabs" aria-label="Các khu vực quản lý">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  className={isActive ? 'active' : ''}
                  style={isActive ? { '--tab-accent': tab.color } : undefined}
                  onClick={() => handleSwitchTab(tab.id)}
                >
                  <i className={`fas ${tab.icon}`} />
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <em className="kphd-tab-badge">{tab.count}</em>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="kphd-ws-row2">
          <div className="kphd-filter-inline">
            <span
              className="kphd-auto-year-badge"
              title="Năm học được lấy tự động từ trang Thiết lập hệ thống"
            >
              <i className="fas fa-graduation-cap" /> Năm học: <strong>{systemNamHoc}</strong>
            </span>

            <div className="kphd-filter-field">
              <label htmlFor="kphd-thang">
                <i className="far fa-calendar-alt" /> Tháng:
              </label>
              <select
                id="kphd-thang"
                value={filters.thang}
                onChange={(event) =>
                  setFilters((current) => ({ ...current, thang: event.target.value }))
                }
              >
                <option value="">Tất cả tháng</option>
                {SCHOOL_MONTHS.map((month) => (
                  <option key={month} value={month}>
                    Tháng {month}
                  </option>
                ))}
              </select>
            </div>

            {(activeTab === 'tong_quan' || activeTab === 'chi_tra' || activeTab === 'bao_cao') && (
              <div className="kphd-filter-field">
                <label htmlFor="kphd-hoat-dong">
                  <i className="fas fa-filter" /> Hoạt động:
                </label>
                <select
                  id="kphd-hoat-dong"
                  value={filters.loai_hoat_dong}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, loai_hoat_dong: event.target.value }))
                  }
                >
                  <option value="">Tất cả hoạt động</option>
                  <option value="bong_ban">Bóng bàn</option>
                  <option value="tieng_anh">Tiếng Anh</option>
                  <option value="ai">AI</option>
                </select>
              </div>
            )}

            {hasActiveFilter && (
              <button
                type="button"
                className="kphd-clear-filter"
                onClick={() =>
                  setFilters((current) => ({ ...current, thang: '', loai_hoat_dong: '' }))
                }
              >
                <i className="fas fa-times-circle" /> Bỏ lọc
              </button>
            )}
          </div>

          <div className="kphd-ws-actions">
            <div className="kphd-summary-pills">
              {activeTab === 'bong_ban' && (
                <span className="kphd-metric-pill revenue">
                  Tổng doanh thu Bóng bàn: <strong>{money(bongBanRevenue)}</strong>
                </span>
              )}
              {activeTab === 'tieng_anh' && (
                <span className="kphd-metric-pill revenue">
                  Tổng doanh thu Tiếng Anh: <strong>{money(tiengAnhRevenue)}</strong>
                </span>
              )}
              {activeTab === 'ai' && (
                <span className="kphd-metric-pill revenue">
                  Tổng doanh thu AI: <strong>{money(aiRevenue)}</strong>
                </span>
              )}
              {activeTab === 'chi_tra' && (
                <>
                  <span className="kphd-metric-pill blue">
                    Quỹ BQL: <strong>{money(totalBqlPool)}</strong>
                  </span>
                  <span
                    className="kphd-metric-pill revenue"
                    title="Tổng hệ số Ban quản lý theo cấu hình hiện tại"
                  >
                    Tổng hệ số: <strong>{configuredBqlTotalHeSo.toFixed(2)}</strong>
                  </span>
                  <span className="kphd-metric-pill emerald">
                    Đã chi BQL: <strong>{money(bqlPaidSum)}</strong>
                  </span>
                  <span className={`kphd-metric-pill ${remainingBql < 0 ? 'red' : 'emerald'}`}>
                    Còn lại BQL: <strong>{money(remainingBql)}</strong>
                  </span>
                </>
              )}
              {(activeTab === 'tong_quan' || activeTab === 'bao_cao') && (
                <span className="kphd-metric-pill revenue">
                  Tổng doanh thu
                  {filters.loai_hoat_dong ? ` ${activityLabel(filters.loai_hoat_dong)}` : ''}:{' '}
                  <strong>{money(scopedRevenue)}</strong>
                </span>
              )}
            </div>

            {(activeTab === 'tong_quan' || activeTab === 'bao_cao') && (
              <button
                type="button"
                className="kphd-btn excel"
                onClick={() =>
                  download(
                    `${BASE}/bao-cao/xuat?${query}`,
                    `bao_cao_kinh_phi_${systemNamHoc}.xlsx`
                  )
                }
              >
                <i className="fas fa-file-excel" /> Xuất báo cáo
              </button>
            )}

            <button
              className="kphd-btn ghost"
              type="button"
              onClick={loadMainData}
              title="Làm mới số liệu"
            >
              <i className={`fas fa-sync-alt${loading ? ' fa-spin' : ''}`} /> Làm mới
            </button>
          </div>
        </div>
      </header>

      {/* ─── NỘI DUNG CHÍNH THEO TAB ─── */}
      {loading ? (
        <LoadingBlock />
      ) : (
        <>
          {activeTab === 'tong_quan' && (
            <>
              {/* 2 Thẻ Bóng bàn & Tiếng Anh */}
              <div className="kphd-activity-split">
                {(filters.loai_hoat_dong ? [filters.loai_hoat_dong] : ALL_ACTIVITIES).map(
                  (activity) => {
                  const actData = totals[activity] || {};
                  const actPeriods = activityPeriods(activity);
                  const cfg = meta?.activities?.[activity];
                  const actBqlPool = actPeriods.reduce(
                    (s, p) => s + (Number(p.tong_hop?.quy_bql) || 0),
                    0
                  );
                  const actBqlPaid = payments
                    .filter((sh) => sh.ky?.loai_hoat_dong === activity)
                    .reduce((s, sh) => s + sumSheetBqlOnly(sh), 0);
                  const actBqlRemaining = actBqlPool - actBqlPaid;
                  return (
                    <article key={activity} className={`kphd-activity-card ${activity}`}>
                      <header className="kphd-activity-head">
                        <div className="kphd-activity-title">
                          <div className={`activity-symbol ${activity}`}>
                            <i
                              className={`fas ${activityIcon(activity)}`}
                            />
                          </div>
                          <div>
                            <h3>{activityFullLabel(activity)}</h3>
                            <p>
                              {actPeriods.length} đợt thu
                              {cfg ? ` · Đơn giá ${money(cfg.don_gia)} · Trích ${cfg.ty_le_trich}%` : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="kphd-btn primary sm"
                          onClick={() => openCreatePeriod(activity)}
                        >
                          <i className="fas fa-plus" /> Tạo đợt thu
                        </button>
                      </header>

                      <div className="activity-total">
                        <div>
                          <span>Tổng doanh thu {activityLabel(activity)}</span>
                          <strong>{money(actData.doanh_thu)}</strong>
                        </div>
                        <div className="activity-retained">
                          <span>Quỹ Ban quản lý</span>
                          <b>{money(actBqlPool)}</b>
                        </div>
                      </div>

                      <dl className="activity-breakdown">
                        <div>
                          <dt>Thuế TNDN</dt>
                          <dd>{money(actData.thue_tndn)}</dd>
                        </div>
                        <div>
                          <dt>Cơ sở vật chất</dt>
                          <dd>{money(actData.co_so_vat_chat)}</dd>
                        </div>
                        <div>
                          <dt>Đã chi BQL</dt>
                          <dd>{money(actBqlPaid)}</dd>
                        </div>
                        <div>
                          <dt>Còn lại BQL</dt>
                          <dd className={actBqlRemaining < 0 ? 'negative' : 'positive'}>
                            {money(actBqlRemaining)}
                          </dd>
                        </div>
                      </dl>

                      <div className="kphd-activity-foot">
                        <button
                          type="button"
                          className="kphd-link-btn"
                          onClick={() => handleSwitchTab(activity)}
                        >
                          <span>Mở bảng tính & quản lý đợt thu</span>
                          <i className="fas fa-arrow-right" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Bảng tổng hợp 9 tháng năm học (giống hình mẫu Excel + chức năng In) */}
              {(filters.loai_hoat_dong ? [filters.loai_hoat_dong] : ALL_ACTIVITIES).map(
                (act, idx) =>
                  renderMonthlySummaryMatrix(
                    act,
                    !filters.loai_hoat_dong && idx === 0 ? (
                      <>
                        <button
                          type="button"
                          className="kphd-btn excel sm"
                          onClick={() =>
                            download(
                              `${BASE}/tong-hop-9-thang/xuat?nam_hoc=${encodeURIComponent(
                                systemNamHoc
                              )}`,
                              `Tong_hop_9_thang_Bong_ban_Tieng_Anh_AI_${systemNamHoc}.xlsx`
                            )
                          }
                        >
                          <i className="fas fa-file-excel" /> Xuất Excel tất cả
                        </button>
                        <button
                          type="button"
                          className="kphd-btn sm"
                          onClick={() => handlePrintMonthlySummary(ALL_ACTIVITIES)}
                        >
                          <i className="fas fa-print" /> In tất cả bảng
                        </button>
                      </>
                    ) : null
                  )
              )}
            </>
          )}

          {activeTab === 'bong_ban' && renderPeriodTable('bong_ban')}
          {activeTab === 'tieng_anh' && renderPeriodTable('tieng_anh')}
          {activeTab === 'ai' && renderPeriodTable('ai')}

          {activeTab === 'chi_tra' && (
            <div className="kphd-table-card">
              <div className="kphd-matrix-bar">
                <div className="kphd-matrix-bar-title">
                  <span className="kphd-matrix-icon">
                    <i className="fas fa-money-check-alt" />
                  </span>
                  <div>
                    <h2>Danh sách các bảng chi đã lập</h2>
                  </div>
                  <span className="kphd-activity-badge">{payments.length} bảng chi</span>
                </div>
                <div className="kphd-head-actions">
                  <button
                    type="button"
                    className="kphd-btn sm"
                    title="Cấu hình danh sách thành viên Ban quản lý, hệ số, số tài khoản và Tổ trưởng bộ môn"
                    onClick={openBqlConfigModal}
                  >
                    <i className="fas fa-users-cog" /> Cấu hình Ban quản lý
                  </button>
                  <button
                    type="button"
                    className="kphd-btn primary sm"
                    onClick={openCreatePaymentDialog}
                  >
                    <i className="fas fa-plus" /> Lập bảng chi BQL
                  </button>
                </div>
              </div>

              <div className="kphd-table-wrap">
                <table className="kphd-table kphd-excel-grid">
                    <thead>
                      <tr>
                        <th className="center" style={{ width: 48 }}>STT</th>
                        <th>Tên bảng chi / Đợt thu</th>
                        <th>Hoạt động</th>
                        <th>Loại bảng</th>
                        <th className="center">Ngày lập</th>
                        <th className="right">Người nhận</th>
                        <th className="right">Tổng tiền chi</th>
                        <th className="center">Trạng thái</th>
                        <th className="center">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((sheet, idx) => {
                        const allPeriods = yearPeriods.length ? yearPeriods : periods;
                        const sheetCodes = getSheetPeriodIds(sheet)
                          .map((pid) => {
                            const found = allPeriods.find((p) => Number(p.id) === Number(pid));
                            return found ? formatExcelMonthCode(found) : null;
                          })
                          .filter(Boolean);
                        const batchSubtitle = sheetCodes.length
                          ? `Kỳ thu: ${sheetCodes.join(', ')}`
                          : sheet.ky?.ten_dot || '—';
                        return (
                          <tr key={sheet.id}>
                            <td className="center muted">{idx + 1}</td>
                            <td>
                              <strong>{sheet.ten_bang}</strong>
                              <small>{batchSubtitle}</small>
                            </td>
                          <td>
                            <span className={`kphd-activity-badge ${sheet.ky?.loai_hoat_dong || ''}`}>
                              {activityLabel(sheet.ky?.loai_hoat_dong)}
                            </span>
                          </td>
                          <td>
                            <span className="kphd-type-chip">{paymentTypeLabel(sheet.loai_bang)}</span>
                          </td>
                          <td className="center">{dateLabel(sheet.ngay_lap)}</td>
                          <td className="number">{sheet.nguoi_nhan?.length || 0}</td>
                          <td className="number strong blue-num">{money(sheet.tong_tien)}</td>
                          <td className="center">
                            <span className={`kphd-status ${sheet.trang_thai}`}>
                              <i
                                className={`fas ${
                                  sheet.trang_thai === 'da_chot' ? 'fa-lock' : 'fa-pen'
                                }`}
                              />
                              {statusLabel(sheet.trang_thai)}
                            </span>
                          </td>
                          <td>
                            <div className="kphd-actions center">
                              <button
                                type="button"
                                className="kphd-pill-btn"
                                title="Mở & chỉnh sửa bảng chi"
                                onClick={() => openPayment(sheet)}
                              >
                                <i className="fas fa-edit" />
                                <span>Chi tiết</span>
                              </button>
                              <button
                                type="button"
                                className="kphd-icon-btn print"
                                title="In bảng chi (A4 dọc)"
                                aria-label={`In ${sheet.ten_bang}`}
                                onClick={() => handlePrintPaymentSheet(sheet)}
                              >
                                <i className="fas fa-print" />
                              </button>
                              <button
                                type="button"
                                className="kphd-icon-btn pdf"
                                title="Xuất file PDF bảng chi"
                                aria-label={`Xuất PDF ${sheet.ten_bang}`}
                                disabled={exportingPaymentPdfId === sheet.id}
                                onClick={() => handleExportPaymentSheetPDF(sheet)}
                              >
                                <i
                                  className={`fas ${
                                    exportingPaymentPdfId === sheet.id
                                      ? 'fa-spinner fa-spin'
                                      : 'fa-file-pdf'
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                className="kphd-icon-btn excel"
                                title="Xuất file Excel chuẩn biểu mẫu"
                                aria-label={`Xuất Excel ${sheet.ten_bang}`}
                                onClick={() =>
                                  download(
                                    `${BASE}/bang-chi/${sheet.id}/xuat`,
                                    `${buildPaymentFileBaseName(sheet)}.xlsx`
                                  )
                                }
                              >
                                <i className="fas fa-file-excel" />
                              </button>
                              <button
                                type="button"
                                className="kphd-icon-btn lock"
                                title={
                                  sheet.trang_thai === 'da_chot'
                                    ? 'Mở khóa bảng chi'
                                    : 'Chốt bảng chi'
                                }
                                onClick={() => togglePaymentLock(sheet)}
                              >
                                <i
                                  className={`fas ${
                                    sheet.trang_thai === 'da_chot' ? 'fa-lock-open' : 'fa-lock'
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                className="kphd-icon-btn danger"
                                title="Xóa bảng chi"
                                disabled={sheet.trang_thai === 'da_chot'}
                                onClick={() => deletePayment(sheet)}
                              >
                                <i className="fas fa-trash-alt" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                      {!payments.length && (
                        <tr>
                          <td colSpan="9" className="empty">
                            <EmptyState
                              icon="fa-money-check-alt"
                              title="Chưa có bảng chi nào"
                              description="Bấm nút Lập bảng chi BQL để mở hộp thoại chọn kỳ thu cần chi trả."
                              action={
                                <button
                                  type="button"
                                  className="kphd-btn primary"
                                  onClick={openCreatePaymentDialog}
                                >
                                  <i className="fas fa-plus" /> Lập bảng chi BQL
                                </button>
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {payments.length > 0 && (
                      <tfoot>
                        <tr>
                          <td colSpan="6" className="tfoot-label">
                            TỔNG CỘNG ({payments.length} BẢNG CHI)
                          </td>
                          <td className="number strong blue-num">{money(paymentTotalSum)}</td>
                          <td colSpan="2" />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
          )}

          {activeTab === 'bao_cao' && (
            <div className="kphd-report-grid">
              <section className="kphd-report-card">
                <div className="report-icon">
                  <i className="fas fa-file-excel" />
                </div>
                <h3>Xuất báo cáo tổng hợp kinh phí</h3>
                <p>
                  Kết xuất toàn bộ bảng tổng hợp doanh thu, thuế, CSVC, quỹ Ban quản lý và chi trả thực
                  tế của năm học <strong>{systemNamHoc}</strong> ra định dạng chuẩn Excel.
                </p>
                <div className="report-card-actions">
                  <button
                    className="kphd-btn excel"
                    type="button"
                    onClick={() =>
                      download(
                        `${BASE}/bao-cao/xuat?${query}`,
                        `bao_cao_kinh_phi_${systemNamHoc}.xlsx`
                      )
                    }
                  >
                    <i className="fas fa-download" /> Tải báo cáo Excel ({systemNamHoc})
                  </button>
                </div>
              </section>

              <section className="kphd-report-card rules">
                <div className="report-icon amber">
                  <i className="fas fa-clipboard-check" />
                </div>
                <h3>Ghi chú quy tắc & nghiệp vụ đối soát</h3>
                <ul>
                  {(meta?.unresolved_rules?.length
                    ? meta.unresolved_rules
                    : [
                        'Mỗi đợt thu lưu độc lập bộ đơn giá và tỷ lệ phân bổ để bảo toàn số liệu lịch sử.',
                        'CSVC = (Phần trích giữ lại − Thuế TNDN) × tỷ lệ CSVC.',
                        'Quỹ BQL = Phần trích giữ lại − Thuế TNDN − CSVC − Tổ trưởng − GVCN.',
                      ]
                  ).map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </section>

              <section className="kphd-audit-card">
                <div className="kphd-section-head compact">
                  <div>
                    <h3>Nhật ký thao tác hệ thống</h3>
                    <p>Truy vết đầy đủ người thực hiện, thời điểm và nội dung thay đổi dữ liệu.</p>
                  </div>
                  <button
                    className="kphd-btn ghost"
                    type="button"
                    title="Tải lại nhật ký"
                    onClick={loadAudit}
                  >
                    <i className="fas fa-sync-alt" /> Làm mới nhật ký
                  </button>
                </div>

                <div className="kphd-audit-list">
                  {auditRows.map((row) => (
                    <article key={row.id}>
                      <span className="audit-dot" />
                      <div className="audit-content">
                        <strong>{row.noi_dung}</strong>
                        <p>
                          <span>
                            <i className="far fa-user" /> {row.nguoi_thao_tac_ten || 'Kế toán'}
                          </span>
                          <span>
                            <i className="far fa-clock" />{' '}
                            {new Date(row.created_at).toLocaleString('vi-VN')}
                          </span>
                        </p>
                      </div>
                    </article>
                  ))}
                  {!auditRows.length && (
                    <EmptyState
                      icon="fa-history"
                      title="Chưa có nhật ký thao tác"
                      description="Các thao tác tạo kỳ, sửa số liệu, chốt sổ và nhập Excel sẽ được ghi nhận tại đây."
                    />
                  )}
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {/* ─── MODAL 1: TẠO / CẬP NHẬT ĐỢT THU ─── */}
      {periodModal && (
        <Modal
          title={
            periodModal.mode === 'create'
              ? `Tạo đợt thu mới — ${activityLabel(periodModal.form.loai_hoat_dong)}`
              : `Cập nhật đợt thu — ${formatBatchCode(periodModal.form.thang, periodModal.form.dot_thu)}`
          }
          icon="fa-calendar-plus"
          onClose={() => setPeriodModal(null)}
          wide
        >
          <form className="kphd-form" onSubmit={savePeriod}>
            <div className="form-grid four">
              <label>
                <span>Năm học (theo Thiết lập)</span>
                <input
                  disabled
                  readOnly
                  className="kphd-formula-input"
                  title="Tự động đồng bộ từ Thiết lập hệ thống"
                  value={periodModal.form.nam_hoc || systemNamHoc}
                />
              </label>
              <label>
                <span>Hoạt động</span>
                <input
                  disabled
                  readOnly
                  className="kphd-formula-input"
                  title="Tự động theo tab hoạt động đang chọn"
                  value={activityLabel(periodModal.form.loai_hoat_dong)}
                />
              </label>
              <label>
                <span>
                  Tháng thu <b className="kphd-req">*</b>
                </span>
                <select
                  required
                  value={periodModal.form.thang ?? 9}
                  onChange={(event) => handlePeriodMonthChange(event.target.value)}
                >
                  {SCHOOL_MONTHS.map((m) => (
                    <option key={m} value={m}>
                      Tháng {m}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>
                  Mã đợt thu (tự động +1) <i className="fas fa-lock kphd-lock-inline" />
                </span>
                <input
                  disabled
                  readOnly
                  className="kphd-formula-input strong-code"
                  title="Tự động cộng 1 theo số đợt đã có của tháng này (không sửa tay)"
                  value={formatBatchCode(periodModal.form.thang, periodModal.form.dot_thu)}
                />
              </label>
            </div>

            <div className="form-grid two">
              <label>
                <span>Từ ngày</span>
                <input
                  type="date"
                  value={periodModal.form.tu_ngay || ''}
                  onChange={(event) =>
                    setPeriodModal((current) => ({
                      ...current,
                      form: { ...current.form, tu_ngay: event.target.value },
                    }))
                  }
                />
              </label>
              <label>
                <span>Đến ngày</span>
                <input
                  type="date"
                  value={periodModal.form.den_ngay || ''}
                  onChange={(event) =>
                    setPeriodModal((current) => ({
                      ...current,
                      form: { ...current.form, den_ngay: event.target.value },
                    }))
                  }
                />
              </label>
            </div>

            {Number(periodModal.form.thang) === 5 && (
              <label className="kphd-inline-check">
                <input
                  type="checkbox"
                  checked={Boolean(periodModal.form.thu_nua_thang)}
                  onChange={(e) =>
                    setPeriodModal((cur) => ({
                      ...cur,
                      form: { ...cur.form, thu_nua_thang: e.target.checked },
                    }))
                  }
                />
                <span>Thu nửa tháng 5 (50% đơn giá)</span>
              </label>
            )}

            <div className="form-grid three">
              <label>
                <span>
                  Số lượng HS <b className="kphd-req">*</b>
                </span>
                <ClearOnFocusNumberInput
                  allowEmpty
                  required
                  min={1}
                  placeholder="Nhập số lượng HS (≥ 1)..."
                  value={periodModal.form.so_hs_thu_cong ?? ''}
                  onValueChange={(val) =>
                    setPeriodModal((current) => ({
                      ...current,
                      form: { ...current.form, so_hs_thu_cong: val },
                    }))
                  }
                />
              </label>
              <label>
                <span>Ghi chú / Số HĐ</span>
                <input
                  placeholder="Ví dụ: HD 58"
                  value={periodModal.form.ghi_chu || ''}
                  onChange={(event) =>
                    setPeriodModal((current) => ({
                      ...current,
                      form: { ...current.form, ghi_chu: event.target.value },
                    }))
                  }
                />
              </label>
              <label>
                <span>Ngày xuất HĐ</span>
                <input
                  type="date"
                  value={periodModal.form.ngay_hoa_don || ''}
                  onChange={(event) =>
                    setPeriodModal((current) => ({
                      ...current,
                      form: { ...current.form, ngay_hoa_don: event.target.value },
                    }))
                  }
                />
              </label>
            </div>

            <div className="modal-actions">
              <button type="button" className="kphd-btn ghost" onClick={() => setPeriodModal(null)}>
                Hủy
              </button>
              <button className="kphd-btn primary" type="submit">
                <i className="fas fa-save" /> Lưu đợt thu
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ─── MODAL LẬP BẢNG CHI TRẢ BQL (HỘP THOẠI CHỌN KỲ THU) ─── */}
      {createPayModal && (
        <Modal
          title="Lập bảng chi trả Ban quản lý"
          icon="fa-money-check-alt"
          onClose={() => setCreatePayModal(null)}
        >
          <form
            className="kphd-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!modalSelectedPeriods.length) {
                notify('error', 'Vui lòng chọn ít nhất 1 kỳ thu');
                return;
              }
              createBqlPayment(
                modalSelectedPeriods,
                createPayModal.ngay_lap,
                createPayModal.thang
              );
            }}
          >
            <div className="form-grid three">
              <label>
                <span>
                  Hoạt động <b className="kphd-req">*</b>
                </span>
                <select
                  value={createPayModal.activity}
                  onChange={(e) => {
                    const nextAct = e.target.value;
                    const picked = pickDefaultMonthAndIdsForActivity(nextAct, '');
                    setCreatePayModal((cur) => ({
                      ...cur,
                      activity: nextAct,
                      thang: picked.thang,
                      ky_ids: picked.ky_ids,
                    }));
                  }}
                >
                  <option value="bong_ban">Câu lạc bộ Bóng bàn</option>
                  <option value="tieng_anh">Tiếng Anh người nước ngoài</option>
                  <option value="ai">Chương trình Trí tuệ nhân tạo (AI)</option>
                </select>
              </label>

              <label>
                <span>
                  Tháng chi BQL <b className="kphd-req">*</b>
                </span>
                <select
                  value={createPayModal.thang || '9'}
                  onChange={(e) => {
                    const nextMonth = e.target.value;
                    const picked = pickDefaultMonthAndIdsForActivity(
                      createPayModal.activity,
                      nextMonth
                    );
                    setCreatePayModal((cur) => ({
                      ...cur,
                      thang: picked.thang,
                      ky_ids: picked.ky_ids,
                    }));
                  }}
                >
                  {modalMonthOptions.map((opt) => (
                    <option key={opt.thang} value={opt.thang}>
                      Tháng {opt.thang}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Ngày lập bảng</span>
                <input
                  type="date"
                  value={createPayModal.ngay_lap || ''}
                  onChange={(e) =>
                    setCreatePayModal((cur) => ({
                      ...cur,
                      ngay_lap: e.target.value,
                    }))
                  }
                />
              </label>
            </div>

            <div className="kphd-dialog-period-box">
              <div className="kphd-dialog-period-head">
                <span>
                  Các đợt thu {activityLabel(createPayModal.activity)} <b className="kphd-req">*</b>
                </span>
                <small>
                  Chọn các đợt đưa vào bảng chi Tháng {createPayModal.thang || '9'} — đợt đã lập sẽ
                  tự động làm mờ
                </small>
              </div>

              {modalCandidatePeriods.length ? (
                <div className="kphd-dialog-period-list">
                  {modalCandidatePeriods.map((period) => {
                    const isUsed = usedPeriodIds.has(Number(period.id));
                    const isSelected = modalSelectedPeriods.some(
                      (p) => Number(p.id) === Number(period.id)
                    );
                    const hasGvcn = Number(period.tong_hop?.tien_gvcn) > 0;
                    return (
                      <button
                        key={period.id}
                        type="button"
                        disabled={isUsed}
                        onClick={() => toggleModalPayPeriod(period.id)}
                        className={`kphd-dialog-period-item${isSelected ? ' active' : ''}${
                          isUsed ? ' is-used' : ''
                        }`}
                      >
                        <div className="item-left">
                          <i
                            className={
                              isUsed
                                ? 'fas fa-ban'
                                : isSelected
                                ? 'fas fa-check-square'
                                : 'far fa-square'
                            }
                          />
                          <div>
                            <strong>Kỳ {formatExcelMonthCode(period)}</strong>
                            <span>{numFmt(period.tong_hop?.so_hoc_sinh)} HS</span>
                            {hasGvcn && !isUsed && (
                              <em className="tag-gvcn">+ TT & DS GVCN</em>
                            )}
                            {isUsed && <em className="tag-used">Đã lập bảng chi</em>}
                          </div>
                        </div>
                        <div className="item-right">
                          <span>Quỹ BQL</span>
                          <strong>{money(period.tong_hop?.quy_bql)}</strong>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="kphd-dialog-period-empty">
                  Chưa có kỳ thu {activityLabel(createPayModal.activity)} trong năm học{' '}
                  {systemNamHoc}.
                </div>
              )}
            </div>

            {modalSelectedPeriods.length > 0 && (
              <div className="kphd-bql-summary-strip three-col">
                <div>
                  <span>Quỹ Ban quản lý ({modalSelectedPeriods.length} kỳ)</span>
                  <strong>{money(modalPayPreview.quyBql)}</strong>
                </div>
                <div>
                  <span>Tổ trưởng & GVCN</span>
                  <strong>{money(modalPayPreview.ttAndGvcn)}</strong>
                </div>
                <div>
                  <span>Tổng cộng bảng chi dự kiến</span>
                  <strong className="emerald-num">{money(modalPayPreview.tongDuKien)}</strong>
                </div>
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="kphd-btn ghost"
                onClick={() => setCreatePayModal(null)}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="kphd-btn primary"
                disabled={!modalSelectedPeriods.length}
              >
                <i className="fas fa-check-circle" /> Lập bảng chi BQL
                {createPayModal.thang ? ` Tháng ${createPayModal.thang}` : ''} (
                {modalSelectedPeriods.length} đợt)
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ─── MODAL 4: CHỈNH SỬA BẢNG CHI TRẢ ─── */}
      {paymentModal && (
        <Modal
          title="Chi tiết & Chỉnh sửa bảng chi trả"
          icon="fa-money-check-alt"
          onClose={() => setPaymentModal(null)}
          wide
        >
          <div className="kphd-form">
            <div className="form-grid three">
              <label>
                <span>Tên bảng chi</span>
                <input
                  disabled={paymentModal.trang_thai === 'da_chot'}
                  value={paymentModal.ten_bang || ''}
                  onChange={(event) =>
                    setPaymentModal((current) => ({ ...current, ten_bang: event.target.value }))
                  }
                />
              </label>
              <label>
                <span>Ngày lập bảng</span>
                <input
                  type="date"
                  disabled={paymentModal.trang_thai === 'da_chot'}
                  value={paymentModal.ngay_lap || ''}
                  onChange={(event) =>
                    setPaymentModal((current) => ({ ...current, ngay_lap: event.target.value }))
                  }
                />
              </label>
              <label>
                <span>Phân loại bảng chi</span>
                <input disabled value={paymentTypeLabel(paymentModal.loai_bang)} />
              </label>
            </div>

            {paymentModal.loai_bang === 'bql' && livePaymentCalc && (() => {
              const bqlActualSum = Math.round(livePaymentCalc.tong_tien_bql || 0);
              const ttGvcnSum = Math.max(
                0,
                Math.round(livePaymentCalc.tong_tien || 0) - bqlActualSum
              );
              const nhapCsvc =
                livePaymentCalc.pool > 0
                  ? Math.max(0, Math.round(livePaymentCalc.pool) - bqlActualSum)
                  : 0;
              return (
                <div className="kphd-bql-summary-strip six-col">
                  <div>
                    <span>Quỹ BQL đợt thu</span>
                    <strong>{money(livePaymentCalc.pool)}</strong>
                  </div>
                  <div>
                    <span>Tổng hệ số</span>
                    <strong>{Number(livePaymentCalc.tong_he_so || 0).toFixed(2)}</strong>
                  </div>
                  <div title="Đơn giá 1 hệ số = Quỹ BQL ÷ Tổng hệ số">
                    <span>Đơn giá</span>
                    <strong className="blue-num">
                      {money(Math.round(livePaymentCalc.don_gia_he_so || 0))}
                    </strong>
                  </div>
                  <div>
                    <span>Thực chi BQL</span>
                    <strong>{money(bqlActualSum)}</strong>
                    {nhapCsvc > 50 && (
                      <small className="kphd-csvc-note">
                        Nhập CSVC (nghỉ phép): {money(nhapCsvc)}
                      </small>
                    )}
                  </div>
                  <div>
                    <span>Tổ trưởng & GVCN</span>
                    <strong>{money(ttGvcnSum)}</strong>
                  </div>
                  <div>
                    <span>Tổng cộng bảng chi</span>
                    <strong className="emerald-num">{money(livePaymentCalc.tong_tien)}</strong>
                  </div>
                </div>
              );
            })()}

            {paymentModal.trang_thai === 'da_chot' && (
              <div className="kphd-locked-note">
                <i className="fas fa-lock" /> Bảng chi này đã chốt sổ. Vui lòng mở khóa nếu cần điều
                chỉnh số liệu.
              </div>
            )}

            <div className="kphd-table-wrap">
              <table className="kphd-table payment-edit">
                <thead>
                  <tr>
                    <th className="center" style={{ width: 42 }}>STT</th>
                    <th style={{ width: 92 }}>Mã / Lớp</th>
                    <th>Họ và tên</th>
                    <th>Nhiệm vụ</th>
                    <th>Số tài khoản</th>
                    <th style={{ width: 80 }}>Hệ số</th>
                    <th style={{ width: 120 }}>Điều chỉnh</th>
                    <th style={{ width: 130 }}>Thành tiền</th>
                    <th className="center" style={{ width: 44 }} />
                  </tr>
                </thead>
                <tbody>
                  {(livePaymentCalc?.rows || paymentModal.rows).map((row, index) => {
                    const hsNum = Number(row.he_so) || 0;
                    const isBqlFormulaRow = paymentModal.loai_bang === 'bql' && hsNum > 0;
                    const displayAmount =
                      paymentModal.loai_bang === 'bql'
                        ? Math.round(row._live_so_tien ?? row.so_tien ?? 0)
                        : row.so_tien ?? 0;
                    let formulaHint = 'Định mức cố định';
                    if (isBqlFormulaRow && livePaymentCalc) {
                      const unitRate = Math.round(livePaymentCalc.don_gia_he_so || 0);
                      const stdDays = Number(row.ngay_cong_chuan);
                      const benDays =
                        row.ngay_huong === '' || row.ngay_huong === null || row.ngay_huong === undefined
                          ? NaN
                          : Number(row.ngay_huong);
                      const adj = Math.round(Number(row.tien_dieu_chinh) || 0);
                      const baseText =
                        stdDays > 0 && Number.isFinite(benDays)
                          ? `= ${hsNum.toFixed(1)} × ${numFmt(unitRate)} × (${benDays}/${stdDays})`
                          : `= ${hsNum.toFixed(1)} × ${numFmt(unitRate)}`;
                      formulaHint =
                        adj !== 0
                          ? `${baseText} ${adj > 0 ? '+' : '-'} ${numFmt(Math.abs(adj))}`
                          : baseText;
                    }
                    return (
                      <tr key={row.id || index}>
                        <td className="center muted">{index + 1}</td>
                        <td>
                          <input
                            disabled={paymentModal.trang_thai === 'da_chot'}
                            value={row.ma_nhan_su || ''}
                            placeholder="Mã"
                            onChange={(event) =>
                              setPaymentModal((current) => ({
                                ...current,
                                rows: current.rows.map((item, i) =>
                                  i === index ? { ...item, ma_nhan_su: event.target.value } : item
                                ),
                              }))
                            }
                          />
                        </td>
                        <td>
                          <input
                            disabled={paymentModal.trang_thai === 'da_chot'}
                            value={row.ho_ten || ''}
                            placeholder="Họ và tên"
                            onChange={(event) =>
                              setPaymentModal((current) => ({
                                ...current,
                                rows: current.rows.map((item, i) =>
                                  i === index ? { ...item, ho_ten: event.target.value } : item
                                ),
                              }))
                            }
                          />
                        </td>
                        <td>
                          <input
                            disabled={paymentModal.trang_thai === 'da_chot'}
                            value={row.nhiem_vu || ''}
                            placeholder="Chức vụ / nhiệm vụ"
                            onChange={(event) =>
                              setPaymentModal((current) => ({
                                ...current,
                                rows: current.rows.map((item, i) =>
                                  i === index ? { ...item, nhiem_vu: event.target.value } : item
                                ),
                              }))
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="account-input"
                            disabled={paymentModal.trang_thai === 'da_chot'}
                            value={row.so_tai_khoan || ''}
                            placeholder="Số tài khoản"
                            onChange={(event) =>
                              setPaymentModal((current) => ({
                                ...current,
                                rows: current.rows.map((item, i) =>
                                  i === index ? { ...item, so_tai_khoan: event.target.value } : item
                                ),
                              }))
                            }
                          />
                        </td>
                        <td>
                          <ClearOnFocusNumberInput
                            allowDecimal
                            disabled={paymentModal.trang_thai === 'da_chot'}
                            value={row.he_so ?? 0}
                            onValueChange={(val) =>
                              setPaymentModal((current) => ({
                                ...current,
                                rows: current.rows.map((item, i) =>
                                  i === index ? { ...item, he_so: val } : item
                                ),
                              }))
                            }
                          />
                        </td>
                        <td>
                          {isBqlFormulaRow ? (
                            <ClearOnFocusMoneyInput
                              allowNegative
                              className="right-input"
                              disabled={paymentModal.trang_thai === 'da_chot'}
                              value={row.tien_dieu_chinh ?? 0}
                              onValueChange={(val) =>
                                setPaymentModal((current) => ({
                                  ...current,
                                  rows: current.rows.map((item, i) =>
                                    i === index ? { ...item, tien_dieu_chinh: val } : item
                                  ),
                                }))
                              }
                            />
                          ) : (
                            <div className="center muted">—</div>
                          )}
                        </td>
                        <td title={formulaHint}>
                          <ClearOnFocusMoneyInput
                            className="right-input strong-input"
                            disabled={paymentModal.trang_thai === 'da_chot' || isBqlFormulaRow}
                            value={displayAmount}
                            onValueChange={(val) =>
                              setPaymentModal((current) => ({
                                ...current,
                                rows: current.rows.map((item, i) =>
                                  i === index ? { ...item, so_tien: val } : item
                                ),
                              }))
                            }
                          />
                        </td>
                        <td className="center">
                          <button
                            type="button"
                            className="kphd-icon-btn danger"
                            disabled={paymentModal.trang_thai === 'da_chot'}
                            title="Xóa dòng"
                            onClick={() =>
                              setPaymentModal((current) => ({
                                ...current,
                                rows: current.rows.filter((_, i) => i !== index),
                              }))
                            }
                          >
                            <i className="fas fa-times" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {livePaymentCalc && (
                  <tfoot>
                    <tr className="kphd-pay-tfoot">
                      <td colSpan={5} className="center">
                        Cộng ({(livePaymentCalc.rows || []).length} người nhận)
                      </td>
                      <td className="center">
                        {livePaymentCalc.tong_he_so > 0
                          ? Number(livePaymentCalc.tong_he_so).toFixed(2)
                          : ''}
                      </td>
                      <td />
                      <td className="right">{numFmt(livePaymentCalc.tong_tien)}</td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {livePaymentCalc && (
              <div className="kphd-payment-words-bar">
                <span>Số tiền bằng chữ:</span>{' '}
                <em>
                  {(() => {
                    const raw = docSoThanhChu(Math.round(livePaymentCalc.tong_tien || 0)) || 'Không đồng.';
                    return raw.endsWith('./.') ? raw : raw.endsWith('.') ? `${raw}/.` : `${raw}./.`;
                  })()}
                </em>
              </div>
            )}

            <div className="kphd-payment-edit-bar">
              <div className="kphd-payment-add-controls">
                <button
                  type="button"
                  className="kphd-btn ghost"
                  disabled={paymentModal.trang_thai === 'da_chot'}
                  onClick={() =>
                    setPaymentModal((current) => ({
                      ...current,
                      rows: [
                        ...current.rows,
                        {
                          ma_nhan_su: '',
                          ho_ten: '',
                          nhiem_vu: '',
                          so_tai_khoan: '',
                          he_so: paymentModal.loai_bang === 'bql' ? 1 : 0,
                          ngay_huong: '',
                          ngay_cong_chuan: '',
                          tien_dieu_chinh: 0,
                          so_tien: 0,
                          ghi_chu: '',
                        },
                      ],
                    }))
                  }
                >
                  <i className="fas fa-plus" /> Thêm dòng trống
                </button>

                {teachers.length > 0 && paymentModal.trang_thai !== 'da_chot' && (
                  <div className="kphd-teacher-picker">
                    <select
                      value={teacherPickId}
                      onChange={(e) => setTeacherPickId(e.target.value)}
                    >
                      <option value="">-- Chọn nhanh từ DS Giáo viên --</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.ho_ten} {t.so_tai_khoan ? `(STK: ${t.so_tai_khoan})` : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="kphd-btn"
                      disabled={!teacherPickId}
                      onClick={handleAddTeacherToPayment}
                    >
                      <i className="fas fa-user-plus" /> Thêm GV
                    </button>
                  </div>
                )}
              </div>

              <div className="kphd-payment-live-sum">
                Tổng tiền chi: <strong>{money(livePaymentCalc?.tong_tien || 0)}</strong>
              </div>
            </div>

            {paymentModal.loai_bang === 'bql' && (
              <p className="formula-note">
                <i className="fas fa-calculator" /> Thành tiền đang tính tự động theo công thức:{' '}
                <strong>Quỹ BQL ÷ Tổng hệ số × Hệ số + Điều chỉnh</strong>.
              </p>
            )}

            <label>
              <span>Ghi chú bảng chi</span>
              <textarea
                rows="2"
                disabled={paymentModal.trang_thai === 'da_chot'}
                value={paymentModal.ghi_chu || ''}
                onChange={(event) =>
                  setPaymentModal((current) => ({ ...current, ghi_chu: event.target.value }))
                }
              />
            </label>

            <div className="modal-actions">
              <button
                className="kphd-btn print"
                type="button"
                onClick={() => handlePrintPaymentSheet(paymentModal)}
              >
                <i className="fas fa-print" /> In
              </button>
              <button
                className="kphd-btn pdf"
                type="button"
                disabled={exportingPaymentPdfId === paymentModal.id}
                onClick={() => handleExportPaymentSheetPDF(paymentModal)}
              >
                <i
                  className={`fas ${
                    exportingPaymentPdfId === paymentModal.id
                      ? 'fa-spinner fa-spin'
                      : 'fa-file-pdf'
                  }`}
                />{' '}
                {exportingPaymentPdfId === paymentModal.id ? 'Đang xuất...' : 'Xuất PDF'}
              </button>
              <button
                className="kphd-btn excel"
                type="button"
                onClick={() =>
                  download(
                    `${BASE}/bang-chi/${paymentModal.id}/xuat`,
                    `${buildPaymentFileBaseName(paymentModal)}.xlsx`
                  )
                }
              >
                <i className="fas fa-file-excel" /> Xuất Excel
              </button>
              <button
                className="kphd-btn ghost"
                type="button"
                onClick={() => setPaymentModal(null)}
              >
                Đóng
              </button>
              <button
                className="kphd-btn primary"
                type="button"
                disabled={paymentModal.trang_thai === 'da_chot'}
                onClick={savePayment}
              >
                <i className="fas fa-save" /> Lưu & Tính lại bảng chi
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ─── MODAL 5: THIẾT LẬP ĐỊNH MỨC NĂM HỌC (CHỈ HIỆN ĐÚNG TAB ĐANG CHỌN) ─── */}
      {settingsModal && (
        <Modal
          title={`Thiết lập định mức ${activityLabel(
            settingsModal.activity
          )} — Năm học ${systemNamHoc}`}
          icon={activityIcon(settingsModal.activity)}
          onClose={() => setSettingsModal(null)}
          wide
        >
          <form className="kphd-form" onSubmit={saveSettings}>
            <div className="kphd-form-intro compact">
              <span className="intro-icon">
                <i className="fas fa-calculator" />
              </span>
              <div>
                <strong>
                  Thông số định mức & tỷ lệ phân bổ — {activityFullLabel(settingsModal.activity)}
                </strong>
                <p>
                  Cấu hình dùng chung cả năm học <strong>{systemNamHoc}</strong> cho riêng{' '}
                  <strong>{activityLabel(settingsModal.activity)}</strong>. Các ô có biểu tượng khóa là
                  ô công thức tự động, không cho phép sửa tay.
                </p>
              </div>
            </div>

            <div className="formula-box">
              <h4>
                <i className="fas fa-sliders-h" /> Bảng định mức chuẩn năm học {systemNamHoc}
              </h4>
              <div className="form-grid four">
                <label>
                  <span>
                    Đơn giá 1 HS (đ) <b className="kphd-req">*</b>
                  </span>
                  <ClearOnFocusMoneyInput
                    value={settingsModal.form.don_gia ?? 0}
                    onValueChange={(val) => handleSettingsRateChange('don_gia', val)}
                  />
                </label>
                <label>
                  <span>
                    Tỷ lệ trích giữ lại (%) <b className="kphd-req">*</b>
                  </span>
                  <ClearOnFocusNumberInput
                    allowDecimal
                    value={settingsModal.form.ty_le_trich ?? 0}
                    onValueChange={(val) => handleSettingsRateChange('ty_le_trich', val)}
                  />
                </label>
                <label>
                  <span>
                    Xuất hóa đơn (%) <i className="fas fa-lock kphd-lock-inline" />
                  </span>
                  <input
                    disabled
                    readOnly
                    className="kphd-formula-input"
                    title="Ô công thức: = 100% − Tỷ lệ trích giữ lại (không cho phép chỉnh sửa)"
                    value={`${settingsModal.form.ty_le_hoa_don ?? 0}%`}
                  />
                </label>
                <label>
                  <span>
                    Thuế TNDN (%) <b className="kphd-req">*</b>
                  </span>
                  <ClearOnFocusNumberInput
                    allowDecimal
                    value={settingsModal.form.ty_le_thue_tndn ?? 0}
                    onValueChange={(val) => handleSettingsRateChange('ty_le_thue_tndn', val)}
                  />
                </label>

                <label>
                  <span>
                    Cơ sở vật chất (%) <b className="kphd-req">*</b>
                  </span>
                  <ClearOnFocusNumberInput
                    allowDecimal
                    value={settingsModal.form.ty_le_csvc ?? 0}
                    onValueChange={(val) => handleSettingsRateChange('ty_le_csvc', val)}
                  />
                </label>
                <label>
                  <span>
                    Chi Tổ trưởng Đợt 1 (đ) <b className="kphd-req">*</b>
                  </span>
                  <ClearOnFocusMoneyInput
                    value={settingsModal.form.tien_to_truong ?? 0}
                    onValueChange={(val) => handleSettingsRateChange('tien_to_truong', val)}
                  />
                </label>
                <label>
                  <span>
                    Số lớp GVCN (lớp) <b className="kphd-req">*</b>
                  </span>
                  <ClearOnFocusNumberInput
                    value={settingsModal.form.so_lop_gvcn ?? 29}
                    onValueChange={(val) => handleSettingsRateChange('so_lop_gvcn', val)}
                  />
                </label>
                <label>
                  <span>
                    Định mức GVCN / lớp (đ) <b className="kphd-req">*</b>
                  </span>
                  <ClearOnFocusMoneyInput
                    value={settingsModal.form.muc_gvcn_lop ?? 150000}
                    onValueChange={(val) => handleSettingsRateChange('muc_gvcn_lop', val)}
                  />
                </label>
              </div>

              <div className="kphd-gvcn-formula-bar">
                <span>
                  <i className="fas fa-lock" /> <strong>Tổng chi GVCN Đợt 1 (Công thức):</strong>{' '}
                  {numFmt(settingsModal.form.so_lop_gvcn)} lớp ×{' '}
                  {money(settingsModal.form.muc_gvcn_lop)} =
                </span>
                <strong>{money(settingsModal.form.tien_gvcn)}</strong>
              </div>

              <p>
                <strong>Công thức khóa cố định theo file Excel:</strong> Xuất HĐ = Doanh thu − Phần
                trích · CSVC = (Phần trích − Thuế TNDN) × Tỷ lệ CSVC · Quỹ BQL = Phần trích − Thuế
                TNDN − CSVC − Tổ trưởng − GVCN (Đợt 2 trở đi tự động không trừ lại TT & GVCN).
              </p>
            </div>

            <label className="kphd-inline-check">
              <input
                type="checkbox"
                checked={Boolean(settingsModal.cap_nhat_dot_dang_nhap)}
                onChange={(e) =>
                  setSettingsModal((cur) => ({
                    ...cur,
                    cap_nhat_dot_dang_nhap: e.target.checked,
                  }))
                }
              />
              <span>
                Đồng bộ cập nhật luôn cho các đợt thu {activityLabel(settingsModal.activity)} đang
                nhập (chưa chốt sổ) của năm học {systemNamHoc}
              </span>
            </label>

            <div className="modal-actions between">
              <button
                type="button"
                className="kphd-btn ghost"
                onClick={handleResetDefaultSettings}
              >
                <i className="fas fa-undo" /> Khôi phục mặc định
              </button>
              <div className="kphd-modal-right-btns">
                <button
                  type="button"
                  className="kphd-btn ghost"
                  onClick={() => setSettingsModal(null)}
                >
                  Hủy
                </button>
                <button className="kphd-btn primary" type="submit" disabled={savingSettings}>
                  <i className={`fas ${savingSettings ? 'fa-spinner fa-spin' : 'fa-save'}`} /> Lưu
                  thiết lập {activityLabel(settingsModal.activity)}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* ─── MODAL CẤU HÌNH BAN QUẢN LÝ & TỔ TRƯỞNG BỘ MÔN ─── */}
      {bqlConfigModal && (
        <Modal
          title={`Cấu hình Ban quản lý — Năm học ${systemNamHoc}`}
          icon="fa-users-cog"
          onClose={() => setBqlConfigModal(null)}
          wide
        >
          <form className="kphd-form" onSubmit={saveBqlConfig}>
            {(() => {
              const activeCount = (bqlConfigModal.danh_sach_bql || []).filter((m) =>
                String(m.ho_ten || '').trim()
              ).length;
              const sumHeSo = (bqlConfigModal.danh_sach_bql || []).reduce(
                (s, m) =>
                  String(m.ho_ten || '').trim() ? s + Math.max(0, Number(m.he_so) || 0) : s,
                0
              );
              return (
                <div className="kphd-bql-summary-strip three-col">
                  <div>
                    <span>Năm học áp dụng</span>
                    <strong>{systemNamHoc}</strong>
                  </div>
                  <div>
                    <span>Số thành viên BQL</span>
                    <strong>{activeCount} người</strong>
                  </div>
                  <div>
                    <span>Tổng hệ số BQL (Công thức)</span>
                    <strong className="emerald-num">{sumHeSo.toFixed(2)}</strong>
                  </div>
                </div>
              );
            })()}

            <div className="kphd-table-wrap">
              <table className="kphd-table kphd-excel-grid payment-edit">
                <thead>
                  <tr>
                    <th className="center" style={{ width: 46 }}>STT</th>
                    <th style={{ width: 92 }}>Mã NS</th>
                    <th>
                      Họ và tên <b className="kphd-req">*</b>
                    </th>
                    <th>Nhiệm vụ / Chức vụ</th>
                    <th className="center th-input-sky" style={{ width: 95 }}>
                      Hệ số <b className="kphd-req">*</b>
                    </th>
                    <th style={{ width: 165 }}>Số tài khoản</th>
                    <th className="center" style={{ width: 108 }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {(bqlConfigModal.danh_sach_bql || []).map((row, idx) => (
                    <tr key={idx}>
                      <td className="center strong">{idx + 1}</td>
                      <td>
                        <input
                          value={row.ma_nhan_su || ''}
                          placeholder="Mã NS"
                          onChange={(e) =>
                            setBqlConfigModal((cur) => ({
                              ...cur,
                              danh_sach_bql: cur.danh_sach_bql.map((item, i) =>
                                i === idx ? { ...item, ma_nhan_su: e.target.value } : item
                              ),
                            }))
                          }
                        />
                      </td>
                      <td>
                        <input
                          required={idx === 0}
                          list="kphd-bql-teachers-list"
                          value={row.ho_ten || ''}
                          placeholder="Chọn hoặc nhập họ và tên..."
                          onChange={(e) => {
                            const val = e.target.value;
                            const matched = teachers.find(
                              (t) =>
                                String(t.ho_ten || '').trim().toLowerCase() ===
                                val.trim().toLowerCase()
                            );
                            setBqlConfigModal((cur) => ({
                              ...cur,
                              danh_sach_bql: cur.danh_sach_bql.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      ho_ten: val,
                                      so_tai_khoan:
                                        matched?.so_tai_khoan || item.so_tai_khoan || '',
                                    }
                                  : item
                              ),
                            }));
                          }}
                        />
                      </td>
                      <td>
                        <input
                          value={row.nhiem_vu || ''}
                          placeholder="VD: Giám đốc, Phó Giám đốc..."
                          onChange={(e) =>
                            setBqlConfigModal((cur) => ({
                              ...cur,
                              danh_sach_bql: cur.danh_sach_bql.map((item, i) =>
                                i === idx ? { ...item, nhiem_vu: e.target.value } : item
                              ),
                            }))
                          }
                        />
                      </td>
                      <td className="input-sky-td">
                        <ClearOnFocusNumberInput
                          allowDecimal
                          className="right-input strong-input"
                          value={row.he_so ?? 0}
                          onValueChange={(val) =>
                            setBqlConfigModal((cur) => ({
                              ...cur,
                              danh_sach_bql: cur.danh_sach_bql.map((item, i) =>
                                i === idx ? { ...item, he_so: val } : item
                              ),
                            }))
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="account-input"
                          value={row.so_tai_khoan || ''}
                          placeholder="Số tài khoản"
                          onChange={(e) =>
                            setBqlConfigModal((cur) => ({
                              ...cur,
                              danh_sach_bql: cur.danh_sach_bql.map((item, i) =>
                                i === idx ? { ...item, so_tai_khoan: e.target.value } : item
                              ),
                            }))
                          }
                        />
                      </td>
                      <td>
                        <div className="kphd-actions center">
                          <button
                            type="button"
                            className="kphd-icon-btn"
                            title="Đưa lên"
                            disabled={idx === 0}
                            onClick={() => handleMoveBqlConfigRow(idx, -1)}
                          >
                            <i className="fas fa-arrow-up" />
                          </button>
                          <button
                            type="button"
                            className="kphd-icon-btn"
                            title="Đưa xuống"
                            disabled={idx === bqlConfigModal.danh_sach_bql.length - 1}
                            onClick={() => handleMoveBqlConfigRow(idx, 1)}
                          >
                            <i className="fas fa-arrow-down" />
                          </button>
                          <button
                            type="button"
                            className="kphd-icon-btn danger"
                            title="Xóa thành viên"
                            onClick={() =>
                              setBqlConfigModal((cur) => ({
                                ...cur,
                                danh_sach_bql: cur.danh_sach_bql.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            <i className="fas fa-trash-alt" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="kphd-payment-edit-bar">
              <div className="kphd-payment-add-controls">
                <button
                  type="button"
                  className="kphd-btn ghost"
                  onClick={() =>
                    setBqlConfigModal((cur) => ({
                      ...cur,
                      danh_sach_bql: [
                        ...cur.danh_sach_bql,
                        {
                          ma_nhan_su: '',
                          ho_ten: '',
                          nhiem_vu: 'Thành viên BQL',
                          he_so: 0.5,
                          so_tai_khoan: '',
                        },
                      ],
                    }))
                  }
                >
                  <i className="fas fa-plus" /> Thêm dòng trống
                </button>

                {teachers.length > 0 && (
                  <div className="kphd-teacher-picker">
                    <select
                      value={bqlTeacherPickId}
                      onChange={(e) => setBqlTeacherPickId(e.target.value)}
                    >
                      <option value="">-- Chọn nhanh từ DS Giáo viên --</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.ho_ten} {t.so_tai_khoan ? `(STK: ${t.so_tai_khoan})` : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="kphd-btn"
                      disabled={!bqlTeacherPickId}
                      onClick={handleAddTeacherToBqlConfig}
                    >
                      <i className="fas fa-user-plus" /> Thêm GV vào BQL
                    </button>
                  </div>
                )}
              </div>
            </div>

            <datalist id="kphd-bql-teachers-list">
              {teachers.map((t) => (
                <option key={t.id} value={t.ho_ten} />
              ))}
            </datalist>

            <div className="formula-box">
              <h4>
                <i className="fas fa-chalkboard-teacher" /> Tổ trưởng bộ môn nhận phụ trách (Đợt 1)
              </h4>
              <div className="kphd-bql-leads-grid">
                {ALL_ACTIVITIES.map((act) => {
                  const lead = bqlConfigModal.to_truong_bm?.[act] || {};
                  return (
                    <div key={act} className="kphd-bql-lead-row">
                      <span className={`kphd-activity-badge ${act}`}>
                        <i className={`fas ${activityIcon(act)}`} />
                        {activityLabel(act)}
                      </span>
                      <input
                        list="kphd-bql-teachers-list"
                        placeholder="Họ và tên Tổ trưởng..."
                        value={lead.ho_ten || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          const matched = teachers.find(
                            (t) =>
                              String(t.ho_ten || '').trim().toLowerCase() ===
                              val.trim().toLowerCase()
                          );
                          setBqlConfigModal((cur) => ({
                            ...cur,
                            to_truong_bm: {
                              ...cur.to_truong_bm,
                              [act]: {
                                ...cur.to_truong_bm?.[act],
                                ho_ten: val,
                                so_tai_khoan:
                                  matched?.so_tai_khoan || cur.to_truong_bm?.[act]?.so_tai_khoan || '',
                              },
                            },
                          }));
                        }}
                      />
                      <input
                        placeholder="Chức danh / Nhiệm vụ..."
                        value={lead.nhiem_vu || ''}
                        onChange={(e) =>
                          setBqlConfigModal((cur) => ({
                            ...cur,
                            to_truong_bm: {
                              ...cur.to_truong_bm,
                              [act]: { ...cur.to_truong_bm?.[act], nhiem_vu: e.target.value },
                            },
                          }))
                        }
                      />
                      <input
                        className="account-input"
                        placeholder="Số tài khoản..."
                        value={lead.so_tai_khoan || ''}
                        onChange={(e) =>
                          setBqlConfigModal((cur) => ({
                            ...cur,
                            to_truong_bm: {
                              ...cur.to_truong_bm,
                              [act]: { ...cur.to_truong_bm?.[act], so_tai_khoan: e.target.value },
                            },
                          }))
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {(() => {
              const gvcnPreview = bqlConfigModal.gvcn_list || meta?.gvcn_list || [];
              return (
                <div className="formula-box">
                  <h4>
                    <i className="fas fa-user-friends" /> Danh sách GVCN quản lý học sinh (
                    {gvcnPreview.length} lớp — tự động lấy từ CSDL khi lập bảng chi)
                  </h4>
                  {gvcnPreview.length > 0 ? (
                    <div className="kphd-table-wrap kphd-gvcn-preview-wrap">
                      <table className="kphd-table kphd-excel-grid">
                        <thead>
                          <tr>
                            <th className="center" style={{ width: 46 }}>STT</th>
                            <th className="center" style={{ width: 82 }}>Lớp</th>
                            <th>Họ và tên GVCN</th>
                            <th style={{ width: 150 }}>Nhiệm vụ</th>
                            <th style={{ width: 165 }}>Số tài khoản</th>
                          </tr>
                        </thead>
                        <tbody>
                          {gvcnPreview.map((g, idx) => (
                            <tr key={`${g.lop}-${idx}`}>
                              <td className="center muted">{idx + 1}</td>
                              <td className="center strong">{g.lop}</td>
                              <td>{g.ho_ten}</td>
                              <td className="center muted">GVCN QLHS</td>
                              <td className="center">{g.so_tai_khoan || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p>Chưa có danh sách GVCN trong CSDL cho năm học {systemNamHoc}.</p>
                  )}
                </div>
              );
            })()}

            <label className="kphd-inline-check">
              <input
                type="checkbox"
                checked={Boolean(bqlConfigModal.cap_nhat_bang_chi_nhap)}
                onChange={(e) =>
                  setBqlConfigModal((cur) => ({
                    ...cur,
                    cap_nhat_bang_chi_nhap: e.target.checked,
                  }))
                }
              />
              <span>
                Đồng bộ cập nhật danh sách BQL & Tổ trưởng cho các bảng chi đang nhập (chưa chốt sổ)
                của năm học {systemNamHoc}
              </span>
            </label>

            <div className="modal-actions between">
              <button
                type="button"
                className="kphd-btn ghost"
                onClick={handleResetDefaultBqlConfig}
              >
                <i className="fas fa-undo" /> Khôi phục mặc định
              </button>
              <div className="kphd-modal-right-btns">
                <button
                  type="button"
                  className="kphd-btn ghost"
                  onClick={() => setBqlConfigModal(null)}
                >
                  Hủy
                </button>
                <button className="kphd-btn primary" type="submit" disabled={savingBqlConfig}>
                  <i className={`fas ${savingBqlConfig ? 'fa-spinner fa-spin' : 'fa-save'}`} /> Lưu
                  cấu hình Ban quản lý
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* ─── MODAL XÁC NHẬN TRONG ỨNG DỤNG ─── */}
      <ConfirmModal dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
    </div>
  );
}
