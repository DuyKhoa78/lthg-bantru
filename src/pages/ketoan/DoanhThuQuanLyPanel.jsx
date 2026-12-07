import { useState, useEffect, useCallback, useMemo } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import api from '../../services/api';
import { docSoThanhChu, formatDateDMY, formatTien } from '../../utils/stringUtils';
import { resolveSchoolInfo } from '../../utils/schoolInfo';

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
    const n = Number(val);
    if (isNaN(n)) return '';
    if (n === 0) return '0';
    return n.toLocaleString('vi-VN');
}

function formatSignedMoney(val) {
    const n = Math.round(Number(val) || 0);
    if (n === 0) return '0';
    if (n < 0) return `-${Math.abs(n).toLocaleString('vi-VN')}`;
    return n.toLocaleString('vi-VN');
}

function ClearOnFocusMoneyInput({
    value,
    allowNegative = false,
    hideZeroWhenBlurred = false,
    placeholder = '0',
    onValueChange,
    onCommit,
    onFocusExtra,
    style,
}) {
    const [focused, setFocused] = useState(false);
    const [rawText, setRawText] = useState('');
    const [touched, setTouched] = useState(false);
    const [prevValue, setPrevValue] = useState(0);

    const numVal = Number(value) || 0;
    const blurredDisplay =
        hideZeroWhenBlurred && numVal === 0 ? '' : formatInputMoney(numVal, allowNegative);

    return (
        <input
            type="text"
            inputMode={allowNegative ? 'text' : 'numeric'}
            placeholder={
                focused
                    ? prevValue !== 0
                        ? formatInputMoney(prevValue, allowNegative)
                        : placeholder
                    : placeholder
            }
            value={focused ? rawText : blurredDisplay}
            onFocus={() => {
                setPrevValue(numVal);
                setFocused(true);
                setRawText('');
                setTouched(false);
                if (onFocusExtra) onFocusExtra();
            }}
            onKeyDown={(e) => {
                if ((e.key === 'Backspace' || e.key === 'Delete') && rawText === '') {
                    setTouched(true);
                    setPrevValue(0);
                    if (onValueChange) onValueChange(0);
                } else if (e.key === 'Enter') {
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
                    if (onCommit) onCommit(prevValue, false);
                    return;
                }
                const finalNum =
                    rawText === '' || rawText === '-'
                        ? 0
                        : allowNegative
                            ? parseCurrencyInput(rawText)
                            : Math.max(0, parseCurrencyInput(rawText));
                if (onValueChange) onValueChange(finalNum);
                if (onCommit) onCommit(finalNum, true);
            }}
            style={style}
        />
    );
}

function ClearOnFocusIntInput({
    value,
    hideZeroWhenBlurred = true,
    placeholder = '0',
    onValueChange,
    onCommit,
    onFocusExtra,
    style,
}) {
    const [focused, setFocused] = useState(false);
    const [rawText, setRawText] = useState('');
    const [touched, setTouched] = useState(false);
    const [prevValue, setPrevValue] = useState(0);

    const numVal = Math.max(0, Math.round(Number(value) || 0));
    const blurredDisplay = hideZeroWhenBlurred && numVal === 0 ? '' : String(numVal);

    return (
        <input
            type="text"
            inputMode="numeric"
            placeholder={focused ? (prevValue > 0 ? String(prevValue) : placeholder) : placeholder}
            value={focused ? rawText : blurredDisplay}
            onFocus={() => {
                setPrevValue(numVal);
                setFocused(true);
                setRawText('');
                setTouched(false);
                if (onFocusExtra) onFocusExtra();
            }}
            onKeyDown={(e) => {
                if ((e.key === 'Backspace' || e.key === 'Delete') && rawText === '') {
                    setTouched(true);
                    setPrevValue(0);
                    if (onValueChange) onValueChange(0);
                } else if (e.key === 'Enter') {
                    e.currentTarget.blur();
                }
            }}
            onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '');
                const parsed = digits ? Math.max(0, parseInt(digits, 10) || 0) : 0;
                setTouched(true);
                setRawText(digits);
                if (onValueChange) onValueChange(parsed);
            }}
            onBlur={() => {
                setFocused(false);
                if (!touched) {
                    if (onCommit) onCommit(prevValue, false);
                    return;
                }
                const finalNum = rawText === '' ? 0 : Math.max(0, parseInt(rawText, 10) || 0);
                if (onCommit) onCommit(finalNum, true);
            }}
            style={style}
        />
    );
}

function ClearOnFocusDecimalInput({ value, onValueChange, style }) {
    const [focused, setFocused] = useState(false);
    const [rawText, setRawText] = useState('');
    const [touched, setTouched] = useState(false);
    const [prevValue, setPrevValue] = useState(0);

    return (
        <input
            type="text"
            inputMode="decimal"
            placeholder={focused ? String(prevValue ?? 0) : '0'}
            value={focused ? rawText : String(value ?? '')}
            onFocus={() => {
                setPrevValue(value ?? 0);
                setFocused(true);
                setRawText('');
                setTouched(false);
            }}
            onKeyDown={(e) => {
                if ((e.key === 'Backspace' || e.key === 'Delete') && rawText === '') {
                    setTouched(true);
                    setPrevValue(0);
                    onValueChange(0);
                } else if (e.key === 'Enter') {
                    e.currentTarget.blur();
                }
            }}
            onChange={(e) => {
                const v = e.target.value.replace(',', '.').replace(/[^0-9.]/g, '');
                setTouched(true);
                setRawText(v);
                onValueChange(v === '' ? 0 : parseFloat(v) || 0);
            }}
            onBlur={() => {
                setFocused(false);
                if (!touched) {
                    onValueChange(prevValue);
                }
            }}
            style={style}
        />
    );
}

export default function DoanhThuQuanLyPanel({
    activeSubTab,
    onSwitchMainTab,
    namHoc = '2026-2027',
    systemStatus,
    user,
    notifySuccess,
    notifyError,
    notifyWarning,
}) {
    // ─── State Bảng 1: Doanh thu & Cân đối ───────────────────────────────────
    const [overview, setOverview] = useState(null);
    const [loadingOverview, setLoadingOverview] = useState(false);
    const [savingOverview, setSavingOverview] = useState(false);
    const [tonDauDraft, setTonDauDraft] = useState('0');
    const [monthDrafts, setMonthDrafts] = useState({}); // key -> { tien_thu_thuc_te, chi_khac, ghi_chu }
    const [dirtyOverview, setDirtyOverview] = useState(false);

    // Tháng đang chọn cho Bảng 2 (BQL 35%) và Bảng 3 (GVCN)
    const [selectedYm, setSelectedYm] = useState('2026-09');

    // ─── State Bảng 2: Ban Quản lý 35% ───────────────────────────────────────
    const [bqlData, setBqlData] = useState(null);
    const [bqlMembers, setBqlMembers] = useState([]);
    const [loadingBql, setLoadingBql] = useState(false);
    const [savingBql, setSavingBql] = useState(false);
    const [dirtyBql, setDirtyBql] = useState(false);
    const [bqlApplyFuture, setBqlApplyFuture] = useState(true);

    // ─── State Bảng 3: Chi GVCN quản lý HS bán trú ──────────────────────────
    const [gvcnData, setGvcnData] = useState(null);
    const [gvcnRows, setGvcnRows] = useState([]);
    const [loadingGvcn, setLoadingGvcn] = useState(false);
    const [savingGvcn, setSavingGvcn] = useState(false);
    const [dirtyGvcn, setDirtyGvcn] = useState(false);
    const [gvcnApplyFuture, setGvcnApplyFuture] = useState(true);
    const [exportingPdf, setExportingPdf] = useState(false);

    // ─── 1. Tải dữ liệu Bảng 1 (Doanh thu tổng quan) ─────────────────────────
    const fetchOverview = useCallback(async () => {
        setLoadingOverview(true);
        try {
            const res = await api.get(`/api/ketoan/doanh-thu/tong-quan?nam_hoc=${encodeURIComponent(namHoc)}`);
            if (res.data?.ok) {
                setOverview(res.data);
                setTonDauDraft(formatInputMoney(res.data.config?.ton_dau ?? 0, true));
                const drafts = {};
                (res.data.months || []).forEach((m) => {
                    drafts[m.key] = {
                        nam: m.nam,
                        thang: m.thang,
                        so_hs_thuc_thu: m.so_hs_thuc_thu || 0,
                        chi_khac: m.chi_khac || 0,
                        ghi_chu: m.ghi_chu || '',
                    };
                });
                setMonthDrafts(drafts);
                setDirtyOverview(false);

                // Ưu tiên chọn tháng đã có nhập doanh thu gần nhất, nếu chưa có thì chọn tháng đầu năm học (T09/2026)
                setSelectedYm((prev) => {
                    const completed = (res.data.months || []).filter((x) => x.is_completed);
                    if (prev && completed.some((x) => x.key === prev)) {
                        const prevItem = completed.find((x) => x.key === prev);
                        if (prevItem && (prevItem.tien_thu_thuc_te || 0) > 0) return prev;
                    }
                    const withRevenue = completed.filter((x) => (x.tien_thu_thuc_te || 0) > 0);
                    if (withRevenue.length > 0) return withRevenue[withRevenue.length - 1].key;
                    if (completed.length > 0) return completed[0].key;
                    return res.data.months?.[0]?.key || '2026-09';
                });
            }
        } catch (err) {
            notifyError(err.response?.data?.error || err.message, 'Lỗi tải bảng doanh thu');
        } finally {
            setLoadingOverview(false);
        }
    }, [namHoc, notifyError]);

    useEffect(() => {
        fetchOverview();
    }, [fetchOverview]);

    const parsedSelectedYm = useMemo(() => {
        const parts = String(selectedYm || '2026-09').split('-');
        return {
            nam: parseInt(parts[0], 10) || 2026,
            thang: parseInt(parts[1], 10) || 9,
        };
    }, [selectedYm]);

    // ─── 2. Tải dữ liệu Bảng 2 (BQL 35%) ─────────────────────────────────────
    const fetchBql = useCallback(async () => {
        setLoadingBql(true);
        try {
            const { nam, thang } = parsedSelectedYm;
            const res = await api.get(
                `/api/ketoan/doanh-thu/bql?nam_hoc=${encodeURIComponent(namHoc)}&nam=${nam}&thang=${thang}`
            );
            if (res.data?.ok) {
                setBqlData(res.data);
                setBqlMembers(res.data.members || []);
                setDirtyBql(false);
            }
        } catch (err) {
            notifyError(err.response?.data?.error || err.message, 'Lỗi tải bảng Ban Quản lý');
        } finally {
            setLoadingBql(false);
        }
    }, [namHoc, parsedSelectedYm, notifyError]);

    // ─── 3. Tải dữ liệu Bảng 3 (Chi GVCN) ────────────────────────────────────
    const fetchGvcn = useCallback(async () => {
        setLoadingGvcn(true);
        try {
            const { nam, thang } = parsedSelectedYm;
            const res = await api.get(
                `/api/ketoan/doanh-thu/gvcn?nam_hoc=${encodeURIComponent(namHoc)}&nam=${nam}&thang=${thang}`
            );
            if (res.data?.ok) {
                setGvcnData(res.data);
                setGvcnRows(res.data.rows || []);
                setDirtyGvcn(false);
            }
        } catch (err) {
            notifyError(err.response?.data?.error || err.message, 'Lỗi tải bảng Chi GVCN');
        } finally {
            setLoadingGvcn(false);
        }
    }, [namHoc, parsedSelectedYm, notifyError]);

    useEffect(() => {
        if (activeSubTab === 'bql_35') {
            fetchBql();
        } else if (activeSubTab === 'gvcn') {
            fetchGvcn();
        }
    }, [activeSubTab, fetchBql, fetchGvcn]);

    // ─── Tính toán Live trên Bảng 1 khi Kế toán đang gõ Thực thu / Chi ───────
    const liveOverview = useMemo(() => {
        if (!overview) return null;
        const cfg = overview.config || {};
        const donGia = cfg.don_gia_ban_tru || 250000;
        const tyLeQlbt = cfg.ty_le_qlbt || 35;
        const tyLeThue = cfg.ty_le_thue ?? 2;
        const tonDau = tonDauDraft === '-' ? 0 : parseCurrencyInput(tonDauDraft);

        const rows = (overview.months || []).map((m) => {
            const draft = monthDrafts[m.key];
            const soHsThucThu =
                draft !== undefined ? Math.max(0, parseInt(draft.so_hs_thuc_thu, 10) || 0) : m.so_hs_thuc_thu || 0;
            const doanhThu = soHsThucThu * donGia;
            const chiKhac = draft !== undefined ? Number(draft.chi_khac) || 0 : m.chi_khac || 0;

            // Cột 4: Thuế (2%) = Cột 3 × 2%
            const thue2 = Math.round((doanhThu * tyLeThue) / 100);
            // Cột 5: Doanh thu tính thu nhập (quy đổi 100%) = Cột 3 - Cột 4
            const tienSauThue = Math.max(0, doanhThu - thue2);

            const bpTrucTiep = m.chi_bp_truc_tiep || 0;
            const chiGvcn = m.chi_gvcn || 0;
            const congChi = bpTrucTiep + chiGvcn + chiKhac;
            const hasActivity = soHsThucThu > 0 || doanhThu > 0 || congChi > 0;
            // Cột 6: QLBT = Quy đổi 100% - DVPVBT (65%) đã chi (còn lại mới chi cho Quản lý)
            const qlbt35 = hasActivity ? Math.max(0, tienSauThue - congChi) : 0;
            // Cột 7: Định mức DVPVBT (65%) = Cột 5 × 65%
            const dvpvbtRate = Math.round((100 - tyLeQlbt) * 100) / 100;
            const dvpvbt65 = Math.round((tienSauThue * dvpvbtRate) / 100);
            const conLai = hasActivity ? tienSauThue - qlbt35 - congChi : 0;

            return {
                ...m,
                don_gia_ban_tru: donGia,
                so_hs_thuc_thu: soHsThucThu,
                tien_thu_thuc_te: doanhThu,
                thue_2: thue2,
                tien_sau_thue: tienSauThue,
                qlbt_35: qlbt35,
                dvpvbt_65: dvpvbt65,
                chi_khac: chiKhac,
                cong_chi: congChi,
                con_lai: conLai,
                ghi_chu: draft?.ghi_chu ?? m.ghi_chu ?? '',
            };
        });

        const totals = rows.reduce(
            (acc, r) => ({
                ...acc,
                tong_so_hs_thuc_thu: acc.tong_so_hs_thuc_thu + (r.so_hs_thuc_thu || 0),
                tien_thu_thuc_te: acc.tien_thu_thuc_te + (r.tien_thu_thuc_te || 0),
                thue_2: acc.thue_2 + (r.thue_2 || 0),
                tien_sau_thue: acc.tien_sau_thue + (r.tien_sau_thue || 0),
                qlbt_35: acc.qlbt_35 + (r.qlbt_35 || 0),
                dvpvbt_65: acc.dvpvbt_65 + (r.dvpvbt_65 || 0),
                chi_bp_truc_tiep: acc.chi_bp_truc_tiep + (r.chi_bp_truc_tiep || 0),
                chi_gvcn: acc.chi_gvcn + (r.chi_gvcn || 0),
                chi_khac: acc.chi_khac + (r.chi_khac || 0),
                cong_chi: acc.cong_chi + (r.cong_chi || 0),
                con_lai_phat_sinh: acc.con_lai_phat_sinh + (r.con_lai || 0),
            }),
            {
                tong_so_hs_thuc_thu: 0,
                tien_thu_thuc_te: 0,
                thue_2: 0,
                tien_sau_thue: 0,
                qlbt_35: 0,
                dvpvbt_65: 0,
                chi_bp_truc_tiep: 0,
                chi_gvcn: 0,
                chi_khac: 0,
                cong_chi: 0,
                con_lai_phat_sinh: 0,
                ton_dau: tonDau,
                so_du_luy_ke: tonDau,
            }
        );
        totals.so_du_luy_ke = tonDau + totals.con_lai_phat_sinh;
        return { rows, totals, cfg };
    }, [overview, monthDrafts, tonDauDraft]);

    // ─── Tính toán Live trên Bảng 2 (Quỹ BQL = Doanh số tính thu nhập 100% − Đã chi DVPVBT 65%) ─────
    const liveBql = useMemo(() => {
        const donGia = Number(overview?.config?.don_gia_ban_tru || 250000);
        const draftHs = monthDrafts[selectedYm]?.so_hs_thuc_thu;
        const doanhThu =
            draftHs !== undefined
                ? (Math.max(0, parseInt(draftHs, 10) || 0)) * donGia
                : Number(bqlData?.doanh_thu) || 0;
        const tyLeThue = Number(bqlData?.ty_le_thue ?? overview?.config?.ty_le_thue ?? 2);
        const thue2 = Math.round((doanhThu * tyLeThue) / 100);
        const tienSauThue = Math.max(0, doanhThu - thue2);
        const tyLe = Number(bqlData?.ty_le_qlbt || overview?.config?.ty_le_qlbt || 35);
        const ovRow = liveOverview?.rows?.find((r) => r.key === selectedYm) || null;
        const chiBpTrucTiep = Number(ovRow ? ovRow.chi_bp_truc_tiep : bqlData?.chi_bp_truc_tiep) || 0;
        const chiGvcn = Number(ovRow ? ovRow.chi_gvcn : bqlData?.chi_gvcn) || 0;
        const chiKhac = Number(ovRow ? ovRow.chi_khac : bqlData?.chi_khac) || 0;
        const daChiDvbt = Math.max(
            0,
            Math.round(Number(ovRow ? ovRow.cong_chi : bqlData?.da_chi_dvbt) || 0)
        );
        const quyQlbt = Math.max(0, tienSauThue - daChiDvbt);

        const rawTongHeSo = bqlMembers.reduce((sum, m) => {
            if (m.kich_hoat === false) return sum;
            return sum + Math.max(0, parseFloat(m.he_so) || 0);
        }, 0);
        const tongHeSo = Math.round(rawTongHeSo * 100) / 100;
        const donGiaHeSo = tongHeSo > 0 ? quyQlbt / tongHeSo : 0;

        const baseMembers = bqlMembers.map((m) => {
            if (m.kich_hoat === false) {
                return { ...m, so_tien: 0 };
            }
            const hs = Math.max(0, parseFloat(m.he_so) || 0);
            const raw = tongHeSo > 0 ? (quyQlbt * hs) / tongHeSo : 0;
            const amt = quyQlbt > 0 ? Math.max(0, Math.round(raw)) : 0;
            return { ...m, so_tien: amt };
        });

        const baseSum = baseMembers.reduce((s, m) => s + (m.so_tien || 0), 0);
        const firstActiveIdx = baseMembers.findIndex(
            (m) => m.kich_hoat !== false && (parseFloat(m.he_so) || 0) > 0
        );
        const diff = quyQlbt > 0 && firstActiveIdx >= 0 ? quyQlbt - baseSum : 0;

        const finalMembers =
            diff !== 0
                ? baseMembers.map((m, idx) =>
                    idx === firstActiveIdx ? { ...m, so_tien: Math.max(0, m.so_tien + diff) } : m
                )
                : baseMembers;
        const finalSum = finalMembers.reduce((s, m) => s + (m.so_tien || 0), 0);

        return {
            doanh_thu: doanhThu,
            ty_le_thue: tyLeThue,
            thue_2: thue2,
            tien_sau_thue: tienSauThue,
            ty_le_qlbt: tyLe,
            chi_bp_truc_tiep: chiBpTrucTiep,
            chi_gvcn: chiGvcn,
            chi_khac: chiKhac,
            da_chi_dvbt: daChiDvbt,
            quy_qlbt: quyQlbt,
            tong_he_so: tongHeSo,
            don_gia_he_so: donGiaHeSo,
            tong_tien_chi: finalSum,
            members: finalMembers,
        };
    }, [bqlData, bqlMembers, monthDrafts, selectedYm, overview, liveOverview]);

    // ─── Tính toán Live trên Bảng 3 (Chi GVCN) ───────────────────────────────
    const liveGvcn = useMemo(() => {
        const defaultCoDinh = Number(gvcnData?.phu_cap_gvcn_co_dinh || overview?.config?.phu_cap_gvcn_co_dinh || 300000);
        const donGiaHs = Number(gvcnData?.don_gia_moi_hs || overview?.config?.phu_cap_gvcn_moi_hs || 10000);

        const rows = gvcnRows.map((r, idx) => {
            const soHs = Math.max(0, Number(r.so_hs_csdl || 0));
            const tienGvcn =
                r.phu_cap_co_dinh !== null && r.phu_cap_co_dinh !== undefined && String(r.phu_cap_co_dinh) !== ''
                    ? Math.max(0, Math.round(parseFloat(r.phu_cap_co_dinh) || 0))
                    : defaultCoDinh;
            const tienTheoHs = soHs * donGiaHs;
            const soTienLanh = tienGvcn + tienTheoHs;

            return {
                ...r,
                stt: idx + 1,
                so_hs: soHs,
                tien_gvcn: tienGvcn,
                tien_theo_hs: tienTheoHs,
                so_tien_lanh: soTienLanh,
            };
        });

        const sums = rows.reduce(
            (acc, r) => ({
                tongHs: acc.tongHs + r.so_hs,
                tongGvcn: acc.tongGvcn + r.tien_gvcn,
                tongTheoHs: acc.tongTheoHs + r.tien_theo_hs,
                tongLanh: acc.tongLanh + r.so_tien_lanh,
            }),
            { tongHs: 0, tongGvcn: 0, tongTheoHs: 0, tongLanh: 0 }
        );

        return {
            defaultCoDinh,
            donGiaHs,
            ...sums,
            rows,
        };
    }, [gvcnData, gvcnRows, overview]);

    // Tự động lưu ngầm từng ô khi rời chuột (onBlur) để nhảy & giữ công thức xuyên suốt các tab
    const autoSaveSingleMonth = async (monthKey, overrideDraft = null) => {
        const d = overrideDraft || monthDrafts[monthKey];
        if (!d || !d.nam || !d.thang) return;
        try {
            await api.put('/api/ketoan/doanh-thu/thang', {
                nam_hoc: namHoc,
                nam: d.nam,
                thang: d.thang,
                so_hs_thuc_thu: Math.max(0, parseInt(d.so_hs_thuc_thu, 10) || 0),
                chi_khac: Number(d.chi_khac) || 0,
                ghi_chu: d.ghi_chu || '',
            });
            setDirtyOverview(false);
        } catch (err) {
            console.warn('Auto-save doanh thu warning:', err);
        }
    };

    const autoSaveTonDau = async (overrideVal = null) => {
        try {
            const tonDauVal =
                typeof overrideVal === 'number'
                    ? overrideVal
                    : tonDauDraft === '-'
                        ? 0
                        : parseCurrencyInput(tonDauDraft);
            await api.put('/api/ketoan/doanh-thu/cau-hinh', {
                nam_hoc: namHoc,
                ton_dau: tonDauVal,
            });
            setDirtyOverview(false);
        } catch (err) {
            console.warn('Auto-save tồn đầu warning:', err);
        }
    };

    // ─── Lưu Bảng 1 (Doanh thu & Tồn đầu) ────────────────────────────────────
    const handleSaveOverview = async () => {
        setSavingOverview(true);
        try {
            const tonDauVal = tonDauDraft === '-' ? 0 : parseCurrencyInput(tonDauDraft);
            await api.put('/api/ketoan/doanh-thu/cau-hinh', {
                nam_hoc: namHoc,
                ton_dau: tonDauVal,
            });
            const items = Object.values(monthDrafts);
            await api.put('/api/ketoan/doanh-thu/thang', {
                nam_hoc: namHoc,
                items,
            });
            await fetchOverview();
            notifySuccess('Đã lưu bảng Doanh thu & Cân đối bán trú thành công!', 'Lưu thành công');
        } catch (err) {
            notifyError(err.response?.data?.error || err.message, 'Lỗi lưu bảng doanh thu');
        } finally {
            setSavingOverview(false);
        }
    };

    // ─── Lưu Bảng 2 (Danh sách & Hệ số BQL) ──────────────────────────────────
    const handleSaveBql = async () => {
        const emptyName = bqlMembers.some((m) => !String(m.ho_ten || '').trim());
        if (emptyName) {
            notifyWarning('Vui lòng nhập đầy đủ họ tên cho tất cả thành viên Ban Quản lý.', 'Thiếu họ tên');
            return;
        }
        setSavingBql(true);
        try {
            const { nam, thang } = parsedSelectedYm;
            await api.put('/api/ketoan/doanh-thu/bql/luu-danh-sach', {
                nam_hoc: namHoc,
                nam,
                thang,
                members: bqlMembers,
                ap_dung_cac_thang_sau: bqlApplyFuture,
            });
            await fetchBql();
            notifySuccess(
                `Đã lưu danh sách & hệ số Ban Quản lý Tháng ${String(thang).padStart(2, '0')}/${nam}!`,
                'Lưu thành công'
            );
        } catch (err) {
            notifyError(err.response?.data?.error || err.message, 'Lỗi lưu Ban Quản lý');
        } finally {
            setSavingBql(false);
        }
    };

    // ─── Lưu Bảng 3 (Danh sách GVCN) ─────────────────────────────────────────
    const handleSaveGvcn = async () => {
        setSavingGvcn(true);
        try {
            const { nam, thang } = parsedSelectedYm;
            await api.put('/api/ketoan/doanh-thu/gvcn/luu-danh-sach', {
                nam_hoc: namHoc,
                nam,
                thang,
                rows: gvcnRows,
                ap_dung_cac_thang_sau: gvcnApplyFuture,
            });
            await Promise.all([fetchGvcn(), fetchOverview()]);
            notifySuccess(
                `Đã lưu bảng chi GVCN Tháng ${String(thang).padStart(2, '0')}/${nam}!`,
                'Lưu thành công'
            );
        } catch (err) {
            notifyError(err.response?.data?.error || err.message, 'Lỗi lưu bảng GVCN');
        } finally {
            setSavingGvcn(false);
        }
    };

    // ═══════════════════════════════════════════════════════════════════════════
    // XUẤT FILE EXCEL & PDF / IN ẤN CHUẨN MẪU TRƯỜNG
    // ═══════════════════════════════════════════════════════════════════════════
    const handleExportDoanhThuExcel = async () => {
        if (!liveOverview) return;
        try {
            const res = await api.post(
                '/api/ketoan/doanh-thu/tong-hop/xuat-excel',
                {
                    nam_hoc: namHoc,
                    cfg: liveOverview.cfg,
                    rows: liveOverview.rows,
                    totals: liveOverview.totals,
                },
                { responseType: 'blob' }
            );
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute(
                'download',
                `Bang_Tong_Hop_Doanh_Thu_Va_Can_Doi_Chi_Phuc_Vu_Ban_Tru_NH_${namHoc}.xlsx`
            );
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            notifyError(err.response?.data?.error || err.message || 'Không thể xuất file Excel', 'Lỗi xuất Excel');
        }
    };

    const SCOPED_REPORT_STYLE = `
        <style>
            .dt-pdf-root { font-family:'Times New Roman',Times,serif; font-size:10pt; color:#000; background:#fff; width:100%; box-sizing:border-box; }
            .dt-pdf-root * { box-sizing:border-box; }
            .dt-pdf-root .tc { text-align:center; }
            .dt-pdf-root .tr { text-align:right; }
            .dt-pdf-root .tl { text-align:left; padding-left:6px; }
            .dt-pdf-root table.hdr { width:100%; border:none; border-collapse:collapse; }
            .dt-pdf-root table.dt { width:100%; border-collapse:collapse; margin-top:8px; }
            .dt-pdf-root table.dt th, .dt-pdf-root table.dt td { border:1px solid #000; padding:4.5px 5px; font-size:9pt; line-height:1.25; vertical-align:middle; }
            .dt-pdf-root table.dt th { background:#e2efda; text-align:center; font-weight:bold; }
            .dt-pdf-root table.dt th.yw { background:#fef08a; }
            .dt-pdf-root table.dt th.bl { background:#dbeafe; }
        </style>
    `;

    const exportPagesToLandscapePdf = async (pagesHtml, fileName, renderWidthPx = 1260) => {
        if (exportingPdf || !pagesHtml || pagesHtml.length === 0) return;
        setExportingPdf(true);
        let container = null;
        try {
            container = document.createElement('div');
            container.style.position = 'fixed';
            container.style.left = '0';
            container.style.top = '0';
            container.style.width = `${renderWidthPx}px`;
            container.style.padding = '14px 18px';
            container.style.background = '#ffffff';
            container.style.zIndex = '-9999';
            container.style.pointerEvents = 'none';
            container.style.boxSizing = 'border-box';
            document.body.appendChild(container);

            const pdf = new jsPDF({
                unit: 'mm',
                format: 'a4',
                orientation: 'landscape',
                compress: true,
            });

            const pageW = 297;
            const pageH = 210;
            const marginX = 5;
            const marginY = 5;
            const maxW = pageW - marginX * 2;
            const maxH = pageH - marginY * 2;

            const renderedPages = [];
            for (let i = 0; i < pagesHtml.length; i++) {
                container.style.width = `${renderWidthPx}px`;
                container.innerHTML = `${SCOPED_REPORT_STYLE}<div class="dt-pdf-root">${pagesHtml[i]}</div>`;
                await new Promise((r) => setTimeout(r, 100));
                const actualW = Math.max(renderWidthPx, container.scrollWidth);
                if (actualW !== renderWidthPx) container.style.width = `${actualW}px`;

                const canvas = await html2canvas(container, {
                    scale: 2.2,
                    useCORS: true,
                    logging: false,
                    backgroundColor: '#ffffff',
                    width: actualW,
                    windowWidth: actualW,
                });
                renderedPages.push({
                    imgData: canvas.toDataURL('image/jpeg', 0.98),
                    width: canvas.width,
                    height: canvas.height,
                });
            }

            // Dùng chung 1 tỷ lệ scale cho mọi trang để Trang 1 và Trang 2 luôn bằng nhau tuyệt đối
            const uniformScale = renderedPages.reduce(
                (minScale, p) => Math.min(minScale, maxW / p.width, maxH / p.height),
                Infinity
            );

            renderedPages.forEach((p, i) => {
                if (i > 0) pdf.addPage('a4', 'landscape');
                const targetW = p.width * uniformScale;
                const targetH = p.height * uniformScale;
                const xOffset = (pageW - targetW) / 2;
                pdf.addImage(p.imgData, 'JPEG', xOffset, marginY, targetW, targetH, undefined, 'FAST');
            });

            pdf.save(fileName);
        } catch (err) {
            notifyError(err.message || 'Không thể tạo file PDF', 'Lỗi xuất PDF');
        } finally {
            if (container && container.parentNode) {
                container.parentNode.removeChild(container);
            }
            setExportingPdf(false);
        }
    };

    const openLandscapePrintPages = (title, pagesHtml) => {
        if (!pagesHtml || pagesHtml.length === 0) return;
        const w = window.open('', '_blank');
        if (!w) return notifyWarning('Trình duyệt đang chặn cửa sổ in (popup).', 'Chặn popup');
        const bodyPages = pagesHtml
            .map(
                (p, idx) =>
                    `<div class="dt-pdf-root" style="${idx < pagesHtml.length - 1 ? 'page-break-after:always;' : ''}">${p}</div>`
            )
            .join('');
        w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>${title}</title>
            ${SCOPED_REPORT_STYLE}
            <style>
                @page { size: A4 landscape; margin: 6mm 8mm; }
                html, body { margin:0; padding:0; width:100%; background:#fff; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
                @media screen { body { padding: 14px 18px; } }
            </style>
        </head><body>${bodyPages}
        <script>window.onload=function(){setTimeout(function(){window.focus();window.print();},300);};</script>
        </body></html>`);
        w.document.close();
    };

    const buildDoanhThuPagesHtml = () => {
        if (!liveOverview) return [];
        const { rows, totals, cfg } = liveOverview;
        const si = resolveSchoolInfo(systemStatus);
        const now = new Date();
        const dateFooter = `TP. Hồ Chí Minh, ngày ${now.getDate()} tháng ${now.getMonth() + 1} năm ${now.getFullYear()}`;
        const keToanSigner = user?.fullname || 'Trần Thị Hồng Cẩm';

        let tbody = `<tr style="background:#fef9c3;font-weight:bold;">
            <td class="tc">TỒN ĐẦU</td>
            <td colspan="11"></td>
            <td class="tr">${formatSignedMoney(totals.ton_dau)}</td>
        </tr>`;
        rows.forEach((r) => {
            const active = r.so_hs_thuc_thu || r.tien_thu_thuc_te || r.cong_chi;
            tbody += `<tr>
                <td class="tc" style="font-weight:bold;">${r.short_label}</td>
                <td class="tc">${r.so_hs_cuoi_thang || ''}</td>
                <td class="tc" style="font-weight:bold;">${r.so_hs_thuc_thu || ''}</td>
                <td class="tr" style="font-weight:bold;">${r.tien_thu_thuc_te ? formatTien(r.tien_thu_thuc_te) : ''}</td>
                <td class="tr">${r.thue_2 ? formatTien(r.thue_2) : ''}</td>
                <td class="tr">${r.tien_sau_thue ? formatTien(r.tien_sau_thue) : ''}</td>
                <td class="tr">${r.qlbt_35 ? formatTien(r.qlbt_35) : ''}</td>
                <td class="tr">${r.dvpvbt_65 ? formatTien(r.dvpvbt_65) : ''}</td>
                <td class="tr">${r.chi_bp_truc_tiep ? formatTien(r.chi_bp_truc_tiep) : ''}</td>
                <td class="tr">${r.chi_gvcn ? formatTien(r.chi_gvcn) : ''}</td>
                <td class="tr">${r.chi_khac ? formatTien(r.chi_khac) : ''}</td>
                <td class="tr" style="font-weight:bold;">${r.cong_chi ? formatTien(r.cong_chi) : ''}</td>
                <td class="tr" style="font-weight:bold;">${active ? formatSignedMoney(r.con_lai) : ''}</td>
            </tr>`;
        });
        tbody += `<tr style="background:#e2e8f0;font-weight:bold;">
            <td class="tc">TỔNG CỘNG</td>
            <td></td>
            <td class="tc">${totals.tong_so_hs_thuc_thu || 0}</td>
            <td class="tr">${formatTien(totals.tien_thu_thuc_te) || '0'}</td>
            <td class="tr">${formatTien(totals.thue_2) || '0'}</td>
            <td class="tr">${formatTien(totals.tien_sau_thue) || '0'}</td>
            <td class="tr">${formatTien(totals.qlbt_35) || '0'}</td>
            <td class="tr">${formatTien(totals.dvpvbt_65) || '0'}</td>
            <td class="tr">${formatTien(totals.chi_bp_truc_tiep) || '0'}</td>
            <td class="tr">${formatTien(totals.chi_gvcn) || '0'}</td>
            <td class="tr">${formatTien(totals.chi_khac) || '0'}</td>
            <td class="tr">${formatTien(totals.cong_chi) || '0'}</td>
            <td class="tr">${formatSignedMoney(totals.con_lai_phat_sinh)}</td>
        </tr>
        <tr style="background:#dcfce7;font-weight:bold;">
            <td colspan="12" class="tr">SỐ DƯ LŨY KẾ CUỐI KỲ (TỒN ĐẦU + CÒN LẠI):</td>
            <td class="tr">${formatSignedMoney(totals.so_du_luy_ke)}</td>
        </tr>`;

        return [
            `<table class="hdr"><tr>
                <td style="width:50%;text-align:center;vertical-align:top;">
                    <div style="font-size:10pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH</div>
                    ${si.tenTruongHeaderBlockHtml}
                </td>
                <td style="width:50%;text-align:center;vertical-align:top;">
                    <div style="font-size:10pt;font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                    <div style="font-size:10pt;font-weight:bold;text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
                </td>
            </tr></table>
            <div style="text-align:center;margin:10px 0 6px;">
                <div style="font-size:13.5pt;font-weight:bold;">BẢNG TỔNG HỢP DOANH THU VÀ CÂN ĐỐI CHI PHỤC VỤ BÁN TRÚ</div>
                <div style="font-size:10pt;margin-top:3px;">Năm học: <strong>${namHoc}</strong> — Mức thu: <strong>${(cfg.don_gia_ban_tru || 250000).toLocaleString('vi-VN')} đ/HS/tháng</strong></div>
            </div>
            <table class="dt">
                <thead>
                    <tr>
                        <th rowspan="2">Tháng</th>
                        <th rowspan="2">SL HS tham gia bán trú</th>
                        <th rowspan="2">Dự Kiến HS</th>
                        <th rowspan="2">DK DOANH THU</th>
                        <th rowspan="2">THUẾ ${cfg.ty_le_thue ?? 2}%</th>
                        <th rowspan="2">Doanh số tính thu nhập (quy đổi 100%)</th>
                        <th rowspan="2" class="yw">QLBT (${cfg.ty_le_qlbt || 35}%)</th>
                        <th rowspan="2" class="yw">DVPVBT (${100 - (cfg.ty_le_qlbt || 35)}%)</th>
                        <th colspan="3" class="yw">DVPVBT (${100 - (cfg.ty_le_qlbt || 35)}%)</th>
                        <th rowspan="2" class="bl">Cộng chi</th>
                        <th rowspan="2">CÒN LẠI</th>
                    </tr>
                    <tr>
                        <th class="yw">Chi BP trực tiếp</th>
                        <th class="yw">Chi GVCN</th>
                        <th class="yw">CHI KHÁC (TVBT, VSBT)</th>
                    </tr>
                </thead>
                <tbody>${tbody}</tbody>
            </table>
            <div style="display:flex;justify-content:space-between;margin-top:16px;">
                <div style="flex:1;text-align:center;">
                    <div style="height:18px;"></div>
                    <div style="font-weight:bold;">PHỤ TRÁCH KẾ TOÁN</div>
                    <div style="font-style:italic;font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
                    <div style="height:50px;"></div>
                    <div style="font-weight:bold;">${keToanSigner}</div>
                </div>
                <div style="flex:1;text-align:center;">
                    <div style="font-style:italic;height:18px;">${dateFooter}</div>
                    <div style="font-weight:bold;">${si.chucVuKyUpper}</div>
                    <div style="font-style:italic;font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
                    <div style="height:50px;"></div>
                    <div style="font-weight:bold;">${si.nguoiKy}</div>
                </div>
            </div>`,
        ];
    };

    const handleExportDoanhThuPDF = () => {
        if (!liveOverview) return;
        exportPagesToLandscapePdf(
            buildDoanhThuPagesHtml(),
            `Bang_Tong_Hop_Doanh_Thu_Va_Can_Doi_Chi_Phuc_Vu_Ban_Tru_NH_${namHoc}.pdf`,
            1280
        );
    };

    const handlePrintDoanhThu = () => {
        if (!liveOverview) return;
        openLandscapePrintPages(
            `Bang_Tong_Hop_Doanh_Thu_Va_Can_Doi_Chi_Phuc_Vu_Ban_Tru_NH_${namHoc}`,
            buildDoanhThuPagesHtml()
        );
    };

    const handleExportBqlExcel = async () => {
        if (bqlData && bqlData.can_export === false) {
            return notifyError(bqlData.export_block_reason, 'Chưa đủ điều kiện xuất báo cáo');
        }
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');
        const activeMembers = liveBql.members.filter((m) => m.kich_hoat !== false);
        try {
            const res = await api.post(
                '/api/ketoan/doanh-thu/bql/xuat-excel',
                {
                    nam,
                    thang,
                    doanh_thu: liveBql.doanh_thu,
                    ty_le_thue: liveBql.ty_le_thue,
                    ty_le_qlbt: liveBql.ty_le_qlbt,
                    da_chi_dvbt: liveBql.da_chi_dvbt,
                    members: activeMembers,
                },
                { responseType: 'blob' }
            );
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute(
                'download',
                `Chi_Ho_Tro_Ban_Quan_Ly_Phuc_Vu_Ban_Tru_35_Thang_${mStr}-${nam}.xlsx`
            );
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            notifyError(err.response?.data?.error || err.message || 'Không thể xuất file Excel', 'Lỗi xuất Excel');
        }
    };

    const buildBqlPagesHtml = () => {
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');
        const si = resolveSchoolInfo(systemStatus, { nam, thang });
        const now = new Date();
        const dateFooter = `TP. Hồ Chí Minh, ngày ${now.getDate()} tháng ${now.getMonth() + 1} năm ${now.getFullYear()}`;
        const activeMembers = liveBql.members.filter((m) => m.kich_hoat !== false);

        const tbody = activeMembers
            .map(
                (m, i) => `<tr>
                <td class="tc">${i + 1}</td>
                <td class="tl" style="font-weight:bold;">${m.ho_ten}</td>
                <td class="tc">${m.nhiem_vu || ''}</td>
                <td class="tc">${Number(m.he_so)}</td>
                <td class="tr" style="font-weight:bold;">${formatTien(m.so_tien) || '0'}</td>
                <td class="tc">${m.so_tai_khoan || ''}</td>
                <td class="tl">${m.ghi_chu || ''}</td>
            </tr>`
            )
            .join('');

        const bqlBigFontCss = `<style>
            .dt-pdf-root .bql-doc-title { font-size: 15pt !important; font-weight: bold; }
            .dt-pdf-root .bql-meta-lines { font-size: 11pt !important; line-height: 1.55 !important; margin-bottom: 12px !important; }
            .dt-pdf-root table.dt.bql-print-tbl th,
            .dt-pdf-root table.dt.bql-print-tbl td { font-size: 11.5pt !important; padding: 6px 7px !important; line-height: 1.3 !important; }
            .dt-pdf-root .bql-words-line { font-size: 11.5pt !important; }
            .dt-pdf-root .bql-sig-block { font-size: 11.5pt !important; }
        </style>`;

        return [
            `${bqlBigFontCss}<table class="hdr"><tr>
                <td style="width:50%;text-align:center;vertical-align:top;">
                    <div style="font-size:11pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH</div>
                    ${si.tenTruongHeaderBlockHtml}
                </td>
                <td style="width:50%;text-align:center;vertical-align:top;">
                    <div style="font-size:11pt;font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                    <div style="font-size:11pt;font-weight:bold;text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
                </td>
            </tr></table>
            <div style="text-align:center;margin:14px 0 12px;">
                <div class="bql-doc-title">CHI HỖ TRỢ BAN QUẢN LÝ PHỤC VỤ BÁN TRÚ - THÁNG ${mStr}/${nam}</div>
            </div>
            <div class="bql-meta-lines">
                <div>• Doanh thu thực thu tháng ${mStr}/${nam}: <strong>${(liveBql.doanh_thu || 0).toLocaleString('vi-VN')} đ</strong> — Trừ thuế ${liveBql.ty_le_thue}% (<strong>${(liveBql.thue_2 || 0).toLocaleString('vi-VN')} đ</strong>) → Doanh số tính thu nhập (quy đổi 100%): <strong>${(liveBql.tien_sau_thue || 0).toLocaleString('vi-VN')} đ</strong></div>
                <div>• Đã chi DVPVBT (${Math.round((100 - (liveBql.ty_le_qlbt || 35)) * 100) / 100}%): <strong>${(liveBql.da_chi_dvbt || 0).toLocaleString('vi-VN')} đ</strong> → Quỹ chi Ban Quản lý (Còn lại): <strong>${(liveBql.quy_qlbt || 0).toLocaleString('vi-VN')} đ</strong> — Tổng hệ số: <strong>${liveBql.tong_he_so}</strong> — Đơn giá bình quân: <strong>${Math.round(liveBql.don_gia_he_so || 0).toLocaleString('vi-VN')} đ</strong></div>
            </div>
            <table class="dt bql-print-tbl" style="table-layout:fixed;">
                <thead>
                    <tr>
                        <th style="width:5%;">STT</th>
                        <th style="width:23%;">HỌ VÀ TÊN</th>
                        <th style="width:20%;">NHIỆM VỤ</th>
                        <th style="width:8%;">HỆ SỐ</th>
                        <th style="width:14%;">SỐ TIỀN</th>
                        <th style="width:16%;">SỐ TÀI KHOẢN</th>
                        <th style="width:14%;">GHI CHÚ</th>
                    </tr>
                </thead>
                <tbody>
                    ${tbody}
                    <tr style="background:#e2e8f0;font-weight:bold;">
                        <td colspan="3" class="tc">Cộng</td>
                        <td class="tc">${liveBql.tong_he_so}</td>
                        <td class="tr">${formatTien(liveBql.tong_tien_chi) || '0'}</td>
                        <td colspan="2"></td>
                    </tr>
                </tbody>
            </table>
            <div class="bql-words-line" style="margin-top:10px;">Số tiền bằng chữ: <strong><em>${docSoThanhChu(liveBql.tong_tien_chi)}</em></strong></div>
            <div class="bql-sig-block" style="display:flex;justify-content:space-between;margin-top:16px;">
                <div style="flex:1;text-align:center;">
                    <div style="height:16px;"></div>
                    <div style="font-weight:bold;">PHỤ TRÁCH KẾ TOÁN</div>
                    <div style="font-style:italic;font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
                    <div style="height:48px;"></div>
                    <div style="font-weight:bold;">Trần Thị Hồng Cẩm</div>
                </div>
                <div style="flex:1;text-align:center;">
                    <div style="font-style:italic;height:16px;">${dateFooter}</div>
                    <div style="font-weight:bold;">${si.chucVuKyUpper}</div>
                    <div style="font-style:italic;font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
                    <div style="height:48px;"></div>
                    <div style="font-weight:bold;">${si.nguoiKy}</div>
                </div>
            </div>`,
        ];
    };

    const handleExportBqlPDF = () => {
        if (bqlData && bqlData.can_export === false) {
            return notifyError(bqlData.export_block_reason, 'Chưa đủ điều kiện xuất báo cáo');
        }
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');
        exportPagesToLandscapePdf(
            buildBqlPagesHtml(),
            `Chi_Ho_Tro_Ban_Quan_Ly_Phuc_Vu_Ban_Tru_35_Thang_${mStr}-${nam}.pdf`,
            980
        );
    };

    const handlePrintBql = () => {
        if (bqlData && bqlData.can_export === false) {
            return notifyError(bqlData.export_block_reason, 'Chưa đủ điều kiện xuất báo cáo');
        }
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');
        openLandscapePrintPages(
            `Chi_Ho_Tro_Ban_Quan_Ly_Phuc_Vu_Ban_Tru_35_Thang_${mStr}-${nam}`,
            buildBqlPagesHtml()
        );
    };

    const handleExportGvcnExcel = async () => {
        if (gvcnData && gvcnData.can_export === false) {
            return notifyError(gvcnData.export_block_reason, 'Chưa đủ điều kiện xuất báo cáo');
        }
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');
        try {
            const res = await api.post(
                '/api/ketoan/doanh-thu/gvcn/xuat-excel',
                {
                    nam,
                    thang,
                    don_gia_hs: liveGvcn.donGiaHs,
                    rows: liveGvcn.rows,
                },
                { responseType: 'blob' }
            );
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute(
                'download',
                `Bang_Chi_GVCN_Cong_Tac_Quan_Ly_Hoc_Sinh_Ban_Tru_Thang_${mStr}-${nam}.xlsx`
            );
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            notifyError(err.response?.data?.error || err.message || 'Không thể xuất file Excel', 'Lỗi xuất Excel');
        }
    };

    const buildGvcnPagesHtml = () => {
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');
        const si = resolveSchoolInfo(systemStatus, { nam, thang });
        const now = new Date();
        const dateFooter = `TP. Hồ Chí Minh, ngày ${now.getDate()} tháng ${now.getMonth() + 1} năm ${now.getFullYear()}`;

        const allRows = liveGvcn.rows || [];
        // Ngắt trang tự nhiên theo khổ A4 ngang cỡ chữ lớn (11pt): 17 dòng vừa đầy trang 1, trang 2 đồng bộ kích thước 100%
        const chunks = [];
        const firstPageFull = 17;
        const maxSinglePageWithFooter = 13;
        const minLastPageRows = 5;
        if (allRows.length <= maxSinglePageWithFooter) {
            chunks.push(allRows);
        } else {
            let start = 0;
            while (start < allRows.length) {
                const remaining = allRows.length - start;
                if (remaining <= maxSinglePageWithFooter) {
                    chunks.push(allRows.slice(start));
                    break;
                }
                if (remaining <= firstPageFull) {
                    // Tránh để trang cuối chỉ còn dòng Tổng cộng hoặc quá ít dòng
                    const take = Math.max(9, remaining - minLastPageRows);
                    chunks.push(allRows.slice(start, start + take));
                    start += take;
                } else {
                    const afterTake = remaining - firstPageFull;
                    const take =
                        afterTake > 0 && afterTake < minLastPageRows
                            ? remaining - minLastPageRows
                            : firstPageFull;
                    chunks.push(allRows.slice(start, start + take));
                    start += take;
                }
            }
        }
        const gvcnBigFontCss = `<style>
            .dt-pdf-root .gvcn-doc-title { font-size: 14.5pt !important; font-weight: bold; }
            .dt-pdf-root table.dt.gvcn-print-tbl th,
            .dt-pdf-root table.dt.gvcn-print-tbl td { font-size: 11pt !important; padding: 4.8px 6px !important; line-height: 1.28 !important; }
            .dt-pdf-root .gvcn-words-line { font-size: 11pt !important; }
            .dt-pdf-root .gvcn-sig-block { font-size: 11pt !important; }
        </style>`;

        return chunks.map((pageRows, pIdx) => {
            const isFirst = pIdx === 0;
            const isLast = pIdx === chunks.length - 1;
            const tbody = pageRows
                .map(
                    (r) => `<tr>
                    <td class="tc">${r.stt}</td>
                    <td class="tl" style="font-weight:bold;">${r.ho_ten || ''}</td>
                    <td class="tc" style="font-weight:bold;">${r.lop}</td>
                    <td class="tc">${r.so_hs}</td>
                    <td class="tr">${formatTien(r.tien_theo_hs) || '0'}</td>
                    <td class="tr">${formatTien(r.tien_gvcn) || '0'}</td>
                    <td class="tr" style="font-weight:bold;">${formatTien(r.so_tien_lanh) || '0'}</td>
                    <td class="tc">${r.so_tai_khoan || ''}</td>
                    <td class="tl">${r.ghi_chu || ''}</td>
                </tr>`
                )
                .join('');

            const headerBlock = isFirst
                ? `<table class="hdr"><tr>
                    <td style="width:50%;text-align:center;vertical-align:top;">
                        <div style="font-size:10pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH</div>
                        ${si.tenTruongHeaderBlockHtml}
                    </td>
                    <td style="width:50%;text-align:center;vertical-align:top;">
                        <div style="font-size:10pt;font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                        <div style="font-size:10pt;font-weight:bold;text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
                    </td>
                </tr></table>
                <div style="text-align:center;margin:14px 0 14px;">
                    <div class="gvcn-doc-title">BẢNG CHI GVCN CÔNG TÁC QUẢN LÝ HỌC SINH BÁN TRÚ THÁNG ${mStr}/${nam}</div>
                </div>`
                : `<div style="text-align:right;font-size:10.5pt;font-style:italic;margin-bottom:8px;">Bảng chi GVCN Tháng ${mStr}/${nam} — Trang ${pIdx + 1}/${chunks.length}</div>`;

            const totalRow = isLast
                ? `<tr style="background:#e2e8f0;font-weight:bold;">
                    <td colspan="3" class="tc">TỔNG CỘNG</td>
                    <td class="tc">${liveGvcn.tongHs}</td>
                    <td class="tr">${formatTien(liveGvcn.tongTheoHs) || '0'}</td>
                    <td class="tr">${formatTien(liveGvcn.tongGvcn) || '0'}</td>
                    <td class="tr">${formatTien(liveGvcn.tongLanh) || '0'}</td>
                    <td></td>
                    <td></td>
                </tr>`
                : '';

            const footerBlock = isLast
                ? `<div class="gvcn-words-line" style="margin-top:10px;">Số tiền bằng chữ: <strong><em>${docSoThanhChu(liveGvcn.tongLanh)}</em></strong></div>
                <div class="gvcn-sig-block" style="display:flex;justify-content:space-between;margin-top:14px;">
                    <div style="flex:1;text-align:center;">
                        <div style="height:16px;"></div>
                        <div style="font-weight:bold;">PHỤ TRÁCH KẾ TOÁN</div>
                        <div style="font-style:italic;font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
                        <div style="height:46px;"></div>
                        <div style="font-weight:bold;">Trần Thị Hồng Cẩm</div>
                    </div>
                    <div style="flex:1;text-align:center;">
                        <div style="font-style:italic;height:16px;font-size:9.5pt;">${dateFooter}</div>
                        <div style="font-weight:bold;">${si.chucVuKyUpper}</div>
                        <div style="font-style:italic;font-size:9.5pt;">(Ký, ghi rõ họ tên)</div>
                        <div style="height:46px;"></div>
                        <div style="font-weight:bold;">${si.nguoiKy}</div>
                    </div>
                </div>`
                : '';

            return `${gvcnBigFontCss}${headerBlock}
            <table class="dt gvcn-print-tbl" style="table-layout:fixed;">
                <thead>
                    <tr>
                        <th style="width:4%;">STT</th>
                        <th style="width:23%;">HỌ VÀ TÊN</th>
                        <th style="width:7%;">GVCN</th>
                        <th style="width:9%;">SL HS BÁN TRÚ</th>
                        <th style="width:13%;">CHI THEO SL HS (${(liveGvcn.donGiaHs / 1000).toFixed(0)}.000Đ/HS)</th>
                        <th style="width:11%;">GVCN</th>
                        <th style="width:11%;">SỐ TIỀN LÃNH</th>
                        <th style="width:13%;">SỐ TÀI KHOẢN</th>
                        <th style="width:9%;">GHI CHÚ</th>
                    </tr>
                </thead>
                <tbody>
                    ${tbody}
                    ${totalRow}
                </tbody>
            </table>
            ${footerBlock}`;
        });
    };

    const handleExportGvcnPDF = () => {
        if (gvcnData && gvcnData.can_export === false) {
            return notifyError(gvcnData.export_block_reason, 'Chưa đủ điều kiện xuất báo cáo');
        }
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');
        exportPagesToLandscapePdf(
            buildGvcnPagesHtml(),
            `Bang_Chi_GVCN_Cong_Tac_Quan_Ly_Hoc_Sinh_Ban_Tru_Thang_${mStr}-${nam}.pdf`,
            980
        );
    };

    const handlePrintGvcn = () => {
        if (gvcnData && gvcnData.can_export === false) {
            return notifyError(gvcnData.export_block_reason, 'Chưa đủ điều kiện xuất báo cáo');
        }
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');
        openLandscapePrintPages(
            `Bang_Chi_GVCN_Cong_Tac_Quan_Ly_Hoc_Sinh_Ban_Tru_Thang_${mStr}-${nam}`,
            buildGvcnPagesHtml()
        );
    };

    const monthOptions = overview?.months || [];

    // ═══════════════════════════════════════════════════════════════════════════
    // RENDER TAB 2: BẢNG 1 - DOANH THU & CÂN ĐỐI BÁN TRÚ (SHEET 1)
    // ═══════════════════════════════════════════════════════════════════════════
    if (activeSubTab === 'doanh_thu') {
        const rows = liveOverview?.rows || [];
        const totals = liveOverview?.totals || {};
        const cfg = liveOverview?.cfg || {};
        const donGia = cfg.don_gia_ban_tru || 250000;

        return (
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
                <div className="thct-toolbar-compact" style={{ padding: '8px 12px', marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>
                                <i className="fas fa-coins" style={{ color: '#0284c7', marginRight: 6 }}></i>
                                Bảng Doanh Thu &amp; Cân Đối Bán Trú ({namHoc})
                            </span>
                            <span style={{ background: '#e0f2fe', color: '#0369a1', fontWeight: 700, fontSize: '0.8rem', padding: '4px 10px', borderRadius: '999px', border: '1px solid #bae6fd' }}>
                                Mức thu: {donGia.toLocaleString('vi-VN')} đ / HS / tháng
                            </span>
                            <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
                                • Chỉ nhập <strong>Dự Kiến HS</strong> và <strong>CHI KHÁC (TVBT, VSBT)</strong>; các cột còn lại tự động nhảy công thức.
                            </span>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <button
                                type="button"
                                className="thct-btn-sm thct-btn-primary"
                                onClick={handleSaveOverview}
                                disabled={savingOverview || loadingOverview}
                            >
                                <i className={savingOverview ? 'fas fa-spinner fa-spin' : 'fas fa-save'}></i>{' '}
                                {savingOverview ? 'Đang lưu...' : dirtyOverview ? 'Lưu thay đổi *' : 'Lưu bảng doanh thu'}
                            </button>
                            <button type="button" className="thct-btn-sm thct-btn-excel" onClick={handleExportDoanhThuExcel}>
                                <i className="fas fa-file-excel"></i> Xuất Excel
                            </button>
                            <button
                                type="button"
                                className="thct-btn-sm thct-btn-pdf"
                                onClick={handleExportDoanhThuPDF}
                                disabled={exportingPdf}
                                title="Tải trực tiếp file PDF khổ A4 Ngang"
                            >
                                <i className={exportingPdf ? 'fas fa-spinner fa-spin' : 'fas fa-file-pdf'}></i>{' '}
                                {exportingPdf ? 'Đang xuất PDF...' : 'Xuất PDF'}
                            </button>
                            <button
                                type="button"
                                className="thct-btn-sm thct-btn-print"
                                onClick={handlePrintDoanhThu}
                                title="In trực tiếp khổ A4 Ngang qua trình duyệt"
                            >
                                <i className="fas fa-print"></i> In
                            </button>
                        </div>
                    </div>

                    {/* KPI Cards */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '10px', marginTop: '12px' }}>
                        <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 10, padding: '10px 14px' }}>
                            <div style={{ fontSize: '0.74rem', color: '#0369a1', fontWeight: 600 }}>DK DOANH THU</div>
                            <div style={{ fontSize: '1.12rem', fontWeight: 800, color: '#0c4a6e', marginTop: 2 }}>
                                {(totals.tien_thu_thuc_te || 0).toLocaleString('vi-VN')} đ
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#0284c7', marginTop: 2 }}>
                                Tổng Dự Kiến HS: <strong>{totals.tong_so_hs_thuc_thu || 0}</strong>
                            </div>
                        </div>
                        <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 10, padding: '10px 14px' }}>
                            <div style={{ fontSize: '0.74rem', color: '#475569', fontWeight: 600 }}>
                                DOANH SỐ TÍNH THU NHẬP (100%)
                            </div>
                            <div style={{ fontSize: '1.12rem', fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                                {(totals.tien_sau_thue || 0).toLocaleString('vi-VN')} đ
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 2 }}>
                                THUẾ {cfg.ty_le_thue ?? 2}%: <strong>{(totals.thue_2 || 0).toLocaleString('vi-VN')} đ</strong>
                            </div>
                        </div>
                        <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: 10, padding: '10px 14px' }}>
                            <div style={{ fontSize: '0.74rem', color: '#6d28d9', fontWeight: 600 }}>QUỸ CHI QLBT (CÒN LẠI)</div>
                            <div style={{ fontSize: '1.12rem', fontWeight: 800, color: '#4c1d95', marginTop: 2 }}>
                                {(totals.qlbt_35 || 0).toLocaleString('vi-VN')} đ
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#7c3aed', marginTop: 2 }}>
                                = Quy đổi 100% − Cộng chi DVBT
                            </div>
                        </div>
                        <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 10, padding: '10px 14px' }}>
                            <div style={{ fontSize: '0.74rem', color: '#047857', fontWeight: 600 }}>DVPVBT ({100 - (cfg.ty_le_qlbt || 35)}%)</div>
                            <div style={{ fontSize: '1.12rem', fontWeight: 800, color: '#064e3b', marginTop: 2 }}>
                                {(totals.dvpvbt_65 || 0).toLocaleString('vi-VN')} đ
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#047857', marginTop: 2 }}>
                                Cộng chi: <strong>{(totals.cong_chi || 0).toLocaleString('vi-VN')} đ</strong>
                            </div>
                        </div>
                        <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, padding: '10px 14px' }}>
                            <div style={{ fontSize: '0.74rem', color: '#c2410c', fontWeight: 600 }}>SỐ DƯ LŨY KẾ (SAU TỒN ĐẦU)</div>
                            <div style={{ fontSize: '1.12rem', fontWeight: 800, color: (totals.so_du_luy_ke || 0) >= 0 ? '#15803d' : '#dc2626', marginTop: 2 }}>
                                {formatSignedMoney(totals.so_du_luy_ke)} đ
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#9a3412', marginTop: 2 }}>
                                CÒN LẠI trong năm: <strong>{formatSignedMoney(totals.con_lai_phat_sinh)} đ</strong>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="thct-table-card" style={{ minHeight: '300px' }}>
                    <div className="thct-table-scroll">
                        <table className="thct-table dt-two-row-thead" style={{ width: '100%', minWidth: '1460px' }}>
                            <thead>
                                <tr>
                                    <th rowSpan={2} style={{ width: 72, minWidth: 72, textAlign: 'center', verticalAlign: 'middle', background: '#e2efda', color: '#1e293b' }}>
                                        Tháng
                                    </th>
                                    <th rowSpan={2} style={{ width: 98, minWidth: 98, textAlign: 'center', verticalAlign: 'middle', background: '#e2efda', color: '#1e293b' }} title="Sĩ số học sinh tham gia bán trú chốt ngày cuối tháng từ CSDL">
                                        SL HS tham gia bán trú
                                    </th>
                                    <th rowSpan={2} style={{ width: 96, minWidth: 96, textAlign: 'center', verticalAlign: 'middle', background: '#e0f2fe', color: '#075985' }} title="Nhập số lượng học sinh">
                                        Dự Kiến HS ✎
                                    </th>
                                    <th rowSpan={2} style={{ width: 120, minWidth: 120, textAlign: 'center', verticalAlign: 'middle', background: '#e2efda', color: '#1e293b' }} title="Công thức tự động: = Dự Kiến HS × 250.000">
                                        DK DOANH THU
                                    </th>
                                    <th rowSpan={2} style={{ width: 94, minWidth: 94, textAlign: 'center', verticalAlign: 'middle', background: '#e2efda', color: '#1e293b' }} title="Công thức tự động: = DK DOANH THU × 2%">
                                        THUẾ {cfg.ty_le_thue ?? 2}%
                                    </th>
                                    <th rowSpan={2} style={{ width: 142, minWidth: 142, textAlign: 'center', verticalAlign: 'middle', background: '#e2efda', color: '#1e293b' }} title="Công thức tự động: = DK DOANH THU - THUẾ 2%">
                                        Doanh số tính thu nhập (quy đổi 100%)
                                    </th>
                                    <th rowSpan={2} style={{ width: 112, minWidth: 112, textAlign: 'center', verticalAlign: 'middle', background: '#fef08a', color: '#1e293b' }} title="Công thức tự động: = Doanh số tính thu nhập (quy đổi 100%) − Cộng chi DVPVBT (65%)">
                                        QLBT ({cfg.ty_le_qlbt || 35}%)
                                    </th>
                                    <th rowSpan={2} style={{ width: 114, minWidth: 114, textAlign: 'center', verticalAlign: 'middle', background: '#fef08a', color: '#1e293b' }} title="Công thức tự động: = Doanh số tính thu nhập × 65%">
                                        DVPVBT ({100 - (cfg.ty_le_qlbt || 35)}%)
                                    </th>
                                    <th colSpan={3} style={{ textAlign: 'center', background: '#fef08a', color: '#1e293b', borderBottom: '1px solid #eab308' }}>
                                        DVPVBT ({100 - (cfg.ty_le_qlbt || 35)}%)
                                    </th>
                                    <th rowSpan={2} style={{ width: 114, minWidth: 114, textAlign: 'center', verticalAlign: 'middle', background: '#dbeafe', color: '#1e3a8a' }} title="Công thức tự động: = Chi BP trực tiếp + Chi GVCN + CHI KHÁC">
                                        Cộng chi
                                    </th>
                                    <th rowSpan={2} style={{ width: 140, minWidth: 140, textAlign: 'center', verticalAlign: 'middle', background: '#e2efda', color: '#1e293b' }} title="Công thức tự động: = Quy đổi 100% − QLBT − Cộng chi">
                                        CÒN LẠI
                                    </th>
                                </tr>
                                <tr>
                                    <th style={{ width: 112, minWidth: 112, textAlign: 'center', background: '#fef9c3', color: '#1e293b' }} title="Tiền công trực GV lấy tự động từ bảng Chi trả công tác bán trú">
                                        Chi BP trực tiếp
                                    </th>
                                    <th style={{ width: 104, minWidth: 104, textAlign: 'center', background: '#fef9c3', color: '#1e293b' }} title="Lấy tự động từ bảng Chi GVCN cuối tháng">
                                        Chi GVCN
                                    </th>
                                    <th style={{ width: 138, minWidth: 138, textAlign: 'center', background: '#fef9c3', color: '#1e293b' }} title="Nhập các khoản chi khác (TVBT, VSBT...)">
                                        CHI KHÁC (TVBT, VSBT) ✎
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {/* DÒNG TỒN ĐẦU */}
                                <tr style={{ background: '#fefce8', fontWeight: 700 }}>
                                    <td style={{ textAlign: 'center', color: '#854d0e' }}>TỒN ĐẦU</td>
                                    <td colSpan={11} style={{ color: '#713f12', fontSize: '0.8rem', fontStyle: 'italic', paddingLeft: 12 }}>
                                        Số dư đầu năm học chuyển sang (nhập âm nếu thâm hụt, ví dụ: -98.566.057)
                                    </td>
                                    <td style={{ textAlign: 'right', padding: '4px 6px', minWidth: 140 }}>
                                        <ClearOnFocusMoneyInput
                                            value={tonDauDraft === '-' ? 0 : parseCurrencyInput(tonDauDraft)}
                                            allowNegative={true}
                                            placeholder="0"
                                            onValueChange={(num) => {
                                                setTonDauDraft(formatInputMoney(num, true));
                                                setDirtyOverview(true);
                                            }}
                                            onCommit={(finalNum, wasTouched) => {
                                                if (wasTouched) autoSaveTonDau(finalNum);
                                            }}
                                            style={{
                                                width: '100%',
                                                minWidth: '124px',
                                                boxSizing: 'border-box',
                                                textAlign: 'right',
                                                fontWeight: 700,
                                                fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
                                                fontVariantNumeric: 'tabular-nums',
                                                color: parseCurrencyInput(tonDauDraft) < 0 ? '#dc2626' : '#0f172a',
                                                border: '1px solid #fde047',
                                                background: '#fff',
                                                borderRadius: 6,
                                                padding: '4px 6px',
                                                fontSize: '0.84rem',
                                            }}
                                        />
                                    </td>
                                </tr>

                                {/* CÁC THÁNG TRONG NĂM HỌC */}
                                {rows.map((r) => {
                                    const isLockedMonth = !r.is_completed;
                                    const draft = monthDrafts[r.key] || {
                                        so_hs_thuc_thu: 0,
                                        chi_khac: 0,
                                    };
                                    return (
                                        <tr
                                            key={r.key}
                                            style={isLockedMonth ? { background: '#f8fafc', color: '#94a3b8' } : undefined}
                                        >
                                            <td style={{ textAlign: 'center', fontWeight: 700, color: isLockedMonth ? '#94a3b8' : '#1e293b' }}>
                                                {r.short_label}
                                                {isLockedMonth && (
                                                    <i
                                                        className="fas fa-lock"
                                                        title="Tháng chưa kết thúc — chưa thể nhập và chốt số liệu cuối tháng"
                                                        style={{ marginLeft: 5, fontSize: '0.7rem', color: '#cbd5e1' }}
                                                    ></i>
                                                )}
                                            </td>
                                            {/* Cột 1: SL HS tham gia BT cuối tháng */}
                                            <td
                                                style={{
                                                    textAlign: 'center',
                                                    background: '#f8fafc',
                                                    cursor: 'default',
                                                    userSelect: 'none',
                                                }}
                                            >
                                                {!isLockedMonth && r.so_hs_cuoi_thang > 0 ? (
                                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                                        <span style={{ fontWeight: 700, color: '#0f172a' }}>{r.so_hs_cuoi_thang}</span>
                                                        <button
                                                            type="button"
                                                            title={`Điền nhanh ${r.so_hs_cuoi_thang} HS sang cột SL HS thực thu`}
                                                            onClick={() => {
                                                                const updated = {
                                                                    ...monthDrafts[r.key],
                                                                    nam: r.nam,
                                                                    thang: r.thang,
                                                                    so_hs_thuc_thu: r.so_hs_cuoi_thang,
                                                                    chi_khac: monthDrafts[r.key]?.chi_khac || 0,
                                                                };
                                                                setMonthDrafts((prev) => ({
                                                                    ...prev,
                                                                    [r.key]: updated,
                                                                }));
                                                                setSelectedYm(r.key);
                                                                setDirtyOverview(true);
                                                                autoSaveSingleMonth(r.key, updated);
                                                            }}
                                                            style={{
                                                                border: '1px solid #bae6fd',
                                                                background: '#f0f9ff',
                                                                color: '#0284c7',
                                                                borderRadius: 4,
                                                                padding: '1px 5px',
                                                                fontSize: '0.68rem',
                                                                fontWeight: 700,
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            →
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <span style={{ color: '#cbd5e1', fontSize: '0.78rem' }}>—</span>
                                                )}
                                            </td>

                                            {/* Cột 2: SL HS thực thu */}
                                            <td style={{ background: isLockedMonth ? '#f1f5f9' : '#f0f9ff', padding: '4px 6px', minWidth: 104 }}>
                                                {isLockedMonth ? (
                                                    <div
                                                        style={{
                                                            textAlign: 'center',
                                                            fontSize: '0.74rem',
                                                            color: '#94a3b8',
                                                            fontStyle: 'italic',
                                                            padding: '4px 0',
                                                        }}
                                                    >
                                                        {r.first_day > (overview?.today || '') ? 'Chưa đến' : 'Chưa hết tháng'}
                                                    </div>
                                                ) : (
                                                    <ClearOnFocusIntInput
                                                        value={draft.so_hs_thuc_thu || 0}
                                                        hideZeroWhenBlurred={true}
                                                        placeholder="0"
                                                        onFocusExtra={() => setSelectedYm(r.key)}
                                                        onValueChange={(hsNum) => {
                                                            setMonthDrafts((prev) => ({
                                                                ...prev,
                                                                [r.key]: {
                                                                    ...prev[r.key],
                                                                    nam: r.nam,
                                                                    thang: r.thang,
                                                                    so_hs_thuc_thu: hsNum,
                                                                },
                                                            }));
                                                            setSelectedYm(r.key);
                                                            setDirtyOverview(true);
                                                        }}
                                                        onCommit={(finalHs, wasTouched) => {
                                                            if (wasTouched) {
                                                                const updated = {
                                                                    ...monthDrafts[r.key],
                                                                    nam: r.nam,
                                                                    thang: r.thang,
                                                                    so_hs_thuc_thu: finalHs,
                                                                };
                                                                setMonthDrafts((prev) => ({
                                                                    ...prev,
                                                                    [r.key]: updated,
                                                                }));
                                                                autoSaveSingleMonth(r.key, updated);
                                                            }
                                                        }}
                                                        style={{
                                                            width: '100%',
                                                            minWidth: '86px',
                                                            boxSizing: 'border-box',
                                                            textAlign: 'center',
                                                            fontWeight: 700,
                                                            fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
                                                            fontVariantNumeric: 'tabular-nums',
                                                            color: '#0369a1',
                                                            border: '1.5px solid #7dd3fc',
                                                            background: '#fff',
                                                            borderRadius: 6,
                                                            padding: '4px 6px',
                                                            fontSize: '0.85rem',
                                                        }}
                                                    />
                                                )}
                                            </td>

                                            {/* Cột 3: Số tiền thực thu = Cột 2 × 250.000 (Công thức tự động) */}
                                            <td
                                                className="money-cell"
                                                style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', fontWeight: 700, color: '#0369a1' }}
                                                title={`Công thức tự động (không sửa tay): = SL HS thực thu × ${donGia.toLocaleString('vi-VN')}đ`}
                                            >
                                                {isLockedMonth ? '' : (r.tien_thu_thuc_te ? formatTien(r.tien_thu_thuc_te) : '0')}
                                            </td>

                                            {/* Cột 4: Thuế (2%) = Cột 3 × 2% */}
                                            <td
                                                className="money-cell"
                                                style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', color: '#b45309', fontWeight: 600 }}
                                                title="Công thức tự động (không sửa tay): = Số tiền thực thu × 2%"
                                            >
                                                {isLockedMonth ? '' : (r.thue_2 ? formatTien(r.thue_2) : '0')}
                                            </td>

                                            {/* Cột 5: Doanh thu tính thu nhập = Cột 3 - Cột 4 */}
                                            <td
                                                className="money-cell"
                                                style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', color: '#0f172a', fontWeight: 700 }}
                                                title="Công thức tự động (không sửa tay): = Số tiền thực thu - Thuế (2%)"
                                            >
                                                {isLockedMonth ? '' : (r.tien_sau_thue ? formatTien(r.tien_sau_thue) : '0')}
                                            </td>

                                            {/* Cột 6: QLBT = Quy đổi 100% - Cộng chi DVPVBT */}
                                            <td
                                                className="money-cell"
                                                style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', color: '#6d28d9', fontWeight: 700 }}
                                                title="Công thức tự động (không sửa tay): = Doanh số tính thu nhập (quy đổi 100%) − Cộng chi DVPVBT (65%)"
                                            >
                                                {isLockedMonth ? '' : (r.qlbt_35 ? formatTien(r.qlbt_35) : '0')}
                                            </td>

                                            {/* Cột 7a: Quỹ DVPVBT (65%) = Cột 5 × 65% */}
                                            <td
                                                className="money-cell"
                                                style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', fontWeight: 700, color: '#047857' }}
                                                title="Công thức tự động (không sửa tay): = Doanh thu tính thu nhập × 65%"
                                            >
                                                {isLockedMonth ? '' : (r.dvpvbt_65 ? formatTien(r.dvpvbt_65) : '0')}
                                            </td>

                                            {/* Cột 7b: Chi BP trực tiếp (Tiền công trực GV) */}
                                            <td
                                                className="money-cell"
                                                style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', color: '#0f172a' }}
                                                title={
                                                    r.ky_chi_tra?.length
                                                        ? `Tự động lấy thành tiền từ kỳ "${r.ky_chi_tra.map((k) => k.ten_ky).join(', ')}" (không sửa tay)`
                                                        : 'Tự động lấy kết quả thành tiền từ Chi trả công tác bán trú'
                                                }
                                            >
                                                {isLockedMonth ? '' : (r.chi_bp_truc_tiep ? formatTien(r.chi_bp_truc_tiep) : '0')}
                                            </td>

                                            {/* Cột 7c: Chi trả GVCN */}
                                            <td
                                                className="money-cell"
                                                style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', color: '#0f766e', fontWeight: 600 }}
                                                title="Tự động lấy từ bảng Chi GVCN cuối tháng (không sửa tay)"
                                            >
                                                {isLockedMonth ? '' : (r.chi_gvcn ? formatTien(r.chi_gvcn) : '0')}
                                            </td>

                                            {/* Cột 7d: Chi khác */}
                                            <td style={{ padding: '4px 6px', minWidth: 132 }}>
                                                {isLockedMonth ? (
                                                    <div style={{ textAlign: 'center', color: '#cbd5e1' }}>—</div>
                                                ) : (
                                                    <ClearOnFocusMoneyInput
                                                        value={draft.chi_khac || 0}
                                                        hideZeroWhenBlurred={true}
                                                        placeholder="0"
                                                        onValueChange={(num) => {
                                                            setMonthDrafts((prev) => ({
                                                                ...prev,
                                                                [r.key]: {
                                                                    ...prev[r.key],
                                                                    nam: r.nam,
                                                                    thang: r.thang,
                                                                    chi_khac: num,
                                                                },
                                                            }));
                                                            setDirtyOverview(true);
                                                        }}
                                                        onCommit={(finalNum, wasTouched) => {
                                                            if (wasTouched) {
                                                                autoSaveSingleMonth(r.key, {
                                                                    ...monthDrafts[r.key],
                                                                    nam: r.nam,
                                                                    thang: r.thang,
                                                                    chi_khac: finalNum,
                                                                });
                                                            }
                                                        }}
                                                        style={{
                                                            width: '100%',
                                                            minWidth: '116px',
                                                            boxSizing: 'border-box',
                                                            textAlign: 'right',
                                                            fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
                                                            fontVariantNumeric: 'tabular-nums',
                                                            border: '1px solid #cbd5e1',
                                                            background: '#fff',
                                                            borderRadius: 6,
                                                            padding: '4px 6px',
                                                            fontSize: '0.84rem',
                                                        }}
                                                    />
                                                )}
                                            </td>

                                            {/* Cộng chi */}
                                            <td
                                                className="money-cell"
                                                style={{
                                                    background: '#eff6ff',
                                                    cursor: 'default',
                                                    userSelect: 'none',
                                                    fontWeight: 700,
                                                    color: '#1e3a8a',
                                                }}
                                                title="Công thức tự động (không sửa tay): = Chi BP trực tiếp + Chi GVCN + CHI KHÁC (TVBT, VSBT)"
                                            >
                                                {isLockedMonth ? '' : (r.cong_chi ? formatTien(r.cong_chi) : '0')}
                                            </td>

                                            {/* CÒN LẠI */}
                                            <td
                                                className="money-cell"
                                                style={{
                                                    cursor: 'default',
                                                    userSelect: 'none',
                                                    fontWeight: 800,
                                                    color: r.con_lai < 0 ? '#dc2626' : '#15803d',
                                                    background: r.con_lai < 0 ? '#fef2f2' : r.con_lai > 0 ? '#f0fdf4' : '#f8fafc',
                                                }}
                                                title="Công thức tự động (không sửa tay): = Quy đổi 100% − QLBT − Cộng chi"
                                            >
                                                {isLockedMonth ? '' : formatSignedMoney(r.con_lai)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                            <tfoot>
                                <tr>
                                    <td style={{ textAlign: 'center', fontWeight: 800 }}>TỔNG CỘNG</td>
                                    <td style={{ textAlign: 'center', fontSize: '0.76rem', color: '#475569' }}>
                                        TB: {overview?.totals?.so_hs_trung_binh || 0} HS
                                    </td>
                                    <td style={{ textAlign: 'center', fontWeight: 800, color: '#0369a1' }}>
                                        {totals.tong_so_hs_thuc_thu || 0}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800, color: '#0369a1' }}>
                                        {formatTien(totals.tien_thu_thuc_te) || '0'}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800, color: '#b45309' }}>
                                        {formatTien(totals.thue_2) || '0'}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800, color: '#0f172a' }}>
                                        {formatTien(totals.tien_sau_thue) || '0'}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800, color: '#6d28d9' }}>
                                        {formatTien(totals.qlbt_35) || '0'}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800, color: '#047857' }}>
                                        {formatTien(totals.dvpvbt_65) || '0'}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800 }}>
                                        {formatTien(totals.chi_bp_truc_tiep) || '0'}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800, color: '#0f766e' }}>
                                        {formatTien(totals.chi_gvcn) || '0'}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800 }}>
                                        {formatTien(totals.chi_khac) || '0'}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 800, color: '#1e3a8a', background: '#eff6ff' }}>
                                        {formatTien(totals.cong_chi) || '0'}
                                    </td>
                                    <td
                                        className="money-cell"
                                        style={{
                                            fontWeight: 800,
                                            color: (totals.con_lai_phat_sinh || 0) < 0 ? '#dc2626' : '#15803d',
                                        }}
                                    >
                                        {formatSignedMoney(totals.con_lai_phat_sinh)}
                                    </td>
                                </tr>
                                <tr style={{ background: '#ecfdf5' }}>
                                    <td colSpan={12} style={{ textAlign: 'right', fontWeight: 800, color: '#065f46', paddingRight: 12 }}>
                                        SỐ DƯ LŨY KẾ CUỐI KỲ (= TỒN ĐẦU + TỔNG CÒN LẠI):
                                    </td>
                                    <td
                                        className="money-cell"
                                        style={{
                                            fontWeight: 900,
                                            fontSize: '0.98rem',
                                            color: (totals.so_du_luy_ke || 0) < 0 ? '#b91c1c' : '#047857',
                                        }}
                                    >
                                        {formatSignedMoney(totals.so_du_luy_ke)}
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>
            </div>
        );
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // RENDER TAB 3: BẢNG 2 - CHI HỖ TRỢ BAN QUẢN LÝ PHỤC VỤ BÁN TRÚ (35%)
    // ═══════════════════════════════════════════════════════════════════════════
    if (activeSubTab === 'bql_35') {
        const { nam, thang } = parsedSelectedYm;
        const mStr = String(thang).padStart(2, '0');

        return (
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
                <div className="thct-toolbar-compact" style={{ padding: '8px 12px', marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>
                                <i className="fas fa-sitemap" style={{ color: '#7c3aed', marginRight: 6 }}></i>
                                Chi Hỗ Trợ Ban Quản Lý Phục Vụ Bán Trú (35%)
                            </span>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <label style={{ fontWeight: 600, fontSize: '0.85rem', color: '#475569' }}>Tháng:</label>
                                <select
                                    className="thct-select-sm"
                                    value={selectedYm}
                                    onChange={(e) => setSelectedYm(e.target.value)}
                                >
                                    {monthOptions.map((m) => (
                                        <option key={m.key} value={m.key} disabled={!m.is_completed}>
                                            {m.label}
                                            {!m.is_completed
                                                ? m.first_day > (overview?.today || '')
                                                    ? ' 🔒 (Chưa đến)'
                                                    : ' 🔒 (Chưa kết thúc tháng)'
                                                : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.8rem', color: '#475569', cursor: 'pointer', marginRight: 4 }}>
                                <input
                                    type="checkbox"
                                    checked={bqlApplyFuture}
                                    onChange={(e) => setBqlApplyFuture(e.target.checked)}
                                />
                                Áp dụng hệ số &amp; STK cho các tháng sau
                            </label>
                            <button
                                type="button"
                                className="thct-btn-sm"
                                onClick={() => {
                                    setBqlMembers((prev) => [
                                        ...prev,
                                        {
                                            ho_ten: '',
                                            nhiem_vu: 'Nhân viên',
                                            he_so: 0.5,
                                            so_tai_khoan: '',
                                            ghi_chu: '',
                                            kich_hoat: true,
                                        },
                                    ]);
                                    setDirtyBql(true);
                                }}
                            >
                                <i className="fas fa-user-plus"></i> Thêm thành viên
                            </button>
                            <button
                                type="button"
                                className="thct-btn-sm thct-btn-primary"
                                onClick={handleSaveBql}
                                disabled={savingBql || loadingBql}
                            >
                                <i className={savingBql ? 'fas fa-spinner fa-spin' : 'fas fa-save'}></i>{' '}
                                {savingBql ? 'Đang lưu...' : dirtyBql ? 'Lưu BQL *' : 'Lưu danh sách BQL'}
                            </button>
                            <button type="button" className="thct-btn-sm thct-btn-excel" onClick={handleExportBqlExcel}>
                                <i className="fas fa-file-excel"></i> Xuất Excel
                            </button>
                            <button
                                type="button"
                                className="thct-btn-sm thct-btn-pdf"
                                onClick={handleExportBqlPDF}
                                disabled={exportingPdf}
                                title="Tải trực tiếp file PDF khổ A4 Ngang"
                            >
                                <i className={exportingPdf ? 'fas fa-spinner fa-spin' : 'fas fa-file-pdf'}></i>{' '}
                                {exportingPdf ? 'Đang xuất PDF...' : 'Xuất PDF'}
                            </button>
                            <button
                                type="button"
                                className="thct-btn-sm thct-btn-print"
                                onClick={handlePrintBql}
                                title="In trực tiếp khổ A4 Ngang qua trình duyệt"
                            >
                                <i className="fas fa-print"></i> In
                            </button>
                        </div>
                    </div>

                    {/* Liên kết tự động từ Bảng Doanh thu — ghi gọn & hiển thị Đơn giá trên màn hình */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginTop: '10px', background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: 10, padding: '8px 12px' }}>
                        <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <div title={`Số tiền thực thu Tháng ${mStr}/${nam}`}>
                                <div style={{ fontSize: '0.72rem', color: '#6d28d9', fontWeight: 600 }}>
                                    THỰC THU T{mStr}/{nam}
                                </div>
                                <div style={{ fontSize: '1.02rem', fontWeight: 800, color: '#1e293b' }}>
                                    {(liveBql.doanh_thu || 0).toLocaleString('vi-VN')} đ
                                </div>
                            </div>
                            <div title={`Doanh số tính thu nhập (quy đổi 100%) = Thực thu - Thuế ${liveBql.ty_le_thue}% (${(liveBql.thue_2 || 0).toLocaleString('vi-VN')} đ)`}>
                                <div style={{ fontSize: '0.72rem', color: '#334155', fontWeight: 600 }}>
                                    QUY ĐỔI 100% (-{liveBql.ty_le_thue}%)
                                </div>
                                <div style={{ fontSize: '1.02rem', fontWeight: 800, color: '#0f172a' }}>
                                    {(liveBql.tien_sau_thue || 0).toLocaleString('vi-VN')} đ
                                </div>
                            </div>
                            <div
                                title={`DVPVBT (${Math.round((100 - (liveBql.ty_le_qlbt || 35)) * 100) / 100}%) đã chi = Chi BP trực tiếp (${(liveBql.chi_bp_truc_tiep || 0).toLocaleString('vi-VN')} đ) + Chi GVCN (${(liveBql.chi_gvcn || 0).toLocaleString('vi-VN')} đ) + Chi khác (${(liveBql.chi_khac || 0).toLocaleString('vi-VN')} đ)`}
                            >
                                <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 600 }}>
                                    ĐÃ CHI DVBT ({Math.round((100 - (liveBql.ty_le_qlbt || 35)) * 100) / 100}%)
                                </div>
                                <div style={{ fontSize: '1.02rem', fontWeight: 800, color: '#b45309' }}>
                                    {(liveBql.da_chi_dvbt || 0).toLocaleString('vi-VN')} đ
                                </div>
                            </div>
                            <div title={`Quỹ chi Ban Quản lý = Quy đổi 100% (${(liveBql.tien_sau_thue || 0).toLocaleString('vi-VN')} đ) − Đã chi DVBT (${(liveBql.da_chi_dvbt || 0).toLocaleString('vi-VN')} đ)`}>
                                <div style={{ fontSize: '0.72rem', color: '#6d28d9', fontWeight: 600 }}>
                                    QUỸ CHI BQL (CÒN LẠI)
                                </div>
                                <div style={{ fontSize: '1.04rem', fontWeight: 900, color: '#5b21b6' }}>
                                    {(liveBql.quy_qlbt || 0).toLocaleString('vi-VN')} đ
                                </div>
                            </div>
                            <div>
                                <div style={{ fontSize: '0.72rem', color: '#6d28d9', fontWeight: 600 }}>TỔNG HỆ SỐ</div>
                                <div style={{ fontSize: '1.02rem', fontWeight: 800, color: '#0f172a' }}>{liveBql.tong_he_so}</div>
                            </div>
                            <div
                                title={`Đơn giá bình quân = Quỹ chi BQL / ${liveBql.tong_he_so || 16.5} — nhân với Hệ số từng người`}
                                style={{ background: '#ede9fe', border: '1px solid #c4b5fd', borderRadius: 8, padding: '3px 10px' }}
                            >
                                <div style={{ fontSize: '0.7rem', color: '#5b21b6', fontWeight: 700 }}>
                                    ĐƠN GIÁ BÌNH QUÂN (/ {liveBql.tong_he_so || 16.5})
                                </div>
                                <div style={{ fontSize: '1.02rem', fontWeight: 900, color: '#4c1d95' }}>
                                    {Math.round(liveBql.don_gia_he_so || 0).toLocaleString('vi-VN')} đ
                                </div>
                            </div>
                        </div>
                        <button
                            type="button"
                            className="thct-btn-sm"
                            onClick={() => onSwitchMainTab('doanh_thu')}
                            title="Chuyển qua tab Doanh thu & Cân đối để nhập/sửa SL HS thực thu"
                            style={{ background: '#fff', borderColor: '#c4b5fd', color: '#6d28d9', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}
                        >
                            <i className="fas fa-edit"></i> Sửa doanh thu
                        </button>
                    </div>
                </div>

                <div className="thct-table-card" style={{ minHeight: '300px' }}>
                    <div className="thct-table-scroll">
                        <table className="thct-table" style={{ width: '100%', minWidth: '980px' }}>
                            <thead>
                                <tr>
                                    <th style={{ width: 46, minWidth: 46, textAlign: 'center' }}>STT</th>
                                    <th style={{ minWidth: 205 }}>Họ và tên</th>
                                    <th style={{ width: 165, minWidth: 155 }}>Nhiệm vụ</th>
                                    <th style={{ width: 95, minWidth: 95, textAlign: 'center' }}>Hệ số ✎</th>
                                    <th
                                        style={{ width: 155, minWidth: 155, textAlign: 'right' }}
                                        title="Công thức tự động (không sửa tay): = Quỹ chi BQL (Quy đổi 100% − Đã chi DVBT) × Hệ số / Tổng hệ số"
                                    >
                                        <div>Số tiền lãnh (VNĐ)</div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 500, color: '#64748b' }}>Công thức tự động</div>
                                    </th>
                                    <th style={{ width: 175, minWidth: 175 }}>Số tài khoản ✎</th>
                                    <th style={{ minWidth: 145 }}>Ghi chú</th>
                                    <th style={{ width: 52, minWidth: 52, textAlign: 'center' }}>Xóa</th>
                                </tr>
                            </thead>
                            <tbody>
                                {liveBql.members.map((m, idx) => (
                                    <tr key={idx}>
                                        <td style={{ textAlign: 'center', fontWeight: 600 }}>{idx + 1}</td>
                                        <td style={{ padding: '4px 8px' }}>
                                            <input
                                                type="text"
                                                value={m.ho_ten || ''}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setBqlMembers((prev) =>
                                                        prev.map((item, i) => (i === idx ? { ...item, ho_ten: val } : item))
                                                    );
                                                    setDirtyBql(true);
                                                }}
                                                style={{ width: '100%', fontWeight: 700, border: '1px solid #cbd5e1', borderRadius: 6, padding: '5px 8px' }}
                                            />
                                        </td>
                                        <td style={{ padding: '4px 8px' }}>
                                            <input
                                                type="text"
                                                value={m.nhiem_vu || ''}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setBqlMembers((prev) =>
                                                        prev.map((item, i) => (i === idx ? { ...item, nhiem_vu: val } : item))
                                                    );
                                                    setDirtyBql(true);
                                                }}
                                                style={{ width: '100%', border: '1px solid #cbd5e1', borderRadius: 6, padding: '5px 8px' }}
                                            />
                                        </td>
                                        <td style={{ padding: '4px 8px' }}>
                                            <ClearOnFocusDecimalInput
                                                value={m.he_so}
                                                onValueChange={(val) => {
                                                    setBqlMembers((prev) =>
                                                        prev.map((item, i) => (i === idx ? { ...item, he_so: val } : item))
                                                    );
                                                    setDirtyBql(true);
                                                }}
                                                style={{ width: '100%', textAlign: 'center', fontWeight: 700, color: '#5b21b6', border: '1px solid #c4b5fd', borderRadius: 6, padding: '5px 6px' }}
                                            />
                                        </td>
                                        <td
                                            className="money-cell"
                                            style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', fontWeight: 800, color: '#0f172a' }}
                                            title="Công thức tự động (không sửa tay): = Quỹ 35% × Hệ số / Tổng hệ số"
                                        >
                                            {m.so_tien ? formatTien(m.so_tien) : '0'}
                                        </td>
                                        <td style={{ padding: '4px 8px' }}>
                                            <input
                                                type="text"
                                                value={m.so_tai_khoan || ''}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setBqlMembers((prev) =>
                                                        prev.map((item, i) => (i === idx ? { ...item, so_tai_khoan: val } : item))
                                                    );
                                                    setDirtyBql(true);
                                                }}
                                                style={{ width: '100%', border: '1px solid #cbd5e1', borderRadius: 6, padding: '5px 8px' }}
                                            />
                                        </td>
                                        <td style={{ padding: '4px 8px' }}>
                                            <input
                                                type="text"
                                                placeholder="Ghi chú..."
                                                value={m.ghi_chu || ''}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setBqlMembers((prev) =>
                                                        prev.map((item, i) => (i === idx ? { ...item, ghi_chu: val } : item))
                                                    );
                                                    setDirtyBql(true);
                                                }}
                                                style={{ width: '100%', border: '1px solid #e2e8f0', borderRadius: 6, padding: '5px 8px' }}
                                            />
                                        </td>
                                        <td style={{ textAlign: 'center' }}>
                                            <button
                                                type="button"
                                                title="Xóa thành viên này"
                                                onClick={() => {
                                                    setBqlMembers((prev) => prev.filter((_, i) => i !== idx));
                                                    setDirtyBql(true);
                                                }}
                                                style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', fontSize: '0.95rem' }}
                                            >
                                                <i className="fas fa-trash-alt"></i>
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr>
                                    <td colSpan={3} style={{ textAlign: 'center', fontWeight: 800 }}>
                                        CỘNG
                                    </td>
                                    <td style={{ textAlign: 'center', fontWeight: 800, color: '#5b21b6' }}>
                                        {liveBql.tong_he_so}
                                    </td>
                                    <td className="money-cell" style={{ fontWeight: 900, color: '#5b21b6' }}>
                                        {formatTien(liveBql.tong_tien_chi) || '0'}
                                    </td>
                                    <td colSpan={3}></td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                    <div className="thct-table-footer-info">
                        <div>
                            Số tiền bằng chữ: <strong>{docSoThanhChu(liveBql.tong_tien_chi)}</strong>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // RENDER TAB 4: BẢNG 3 - BẢNG CHI GVCN QUẢN LÝ HS BÁN TRÚ CUỐI THÁNG
    // ═══════════════════════════════════════════════════════════════════════════
    const { nam, thang } = parsedSelectedYm;
    const mStr = String(thang).padStart(2, '0');

    return (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
            <div className="thct-toolbar-compact" style={{ padding: '8px 12px', marginBottom: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>
                            <i className="fas fa-chalkboard-teacher" style={{ color: '#0d9488', marginRight: 6 }}></i>
                            Bảng Chi GVCN Quản Lý Học Sinh Bán Trú
                        </span>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <label style={{ fontWeight: 600, fontSize: '0.85rem', color: '#475569' }}>Tháng:</label>
                            <select
                                className="thct-select-sm"
                                value={selectedYm}
                                onChange={(e) => setSelectedYm(e.target.value)}
                            >
                                {monthOptions.map((m) => (
                                    <option key={m.key} value={m.key} disabled={!m.is_completed}>
                                        {m.label}
                                        {!m.is_completed
                                            ? m.first_day > (overview?.today || '')
                                                ? ' 🔒 (Chưa đến)'
                                                : ' 🔒 (Chưa kết thúc tháng)'
                                            : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                        {gvcnData?.effective_date && !gvcnData.is_future && (
                            <span style={{ fontSize: '0.8rem', color: gvcnData.is_partial ? '#d97706' : '#0f766e', fontWeight: 600 }}>
                                • Sĩ số chốt tại ngày: <strong>{formatDateDMY(gvcnData.effective_date)}</strong>
                                {gvcnData.is_partial ? ' (Tháng chưa kết thúc — tạm tính)' : ' (Cuối tháng)'}
                            </span>
                        )}
                    </div>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.8rem', color: '#475569', cursor: 'pointer', marginRight: 4 }}>
                            <input
                                type="checkbox"
                                checked={gvcnApplyFuture}
                                onChange={(e) => setGvcnApplyFuture(e.target.checked)}
                            />
                            Kế thừa tên GVCN &amp; STK cho các tháng sau
                        </label>
                        <button
                            type="button"
                            className="thct-btn-sm thct-btn-primary"
                            onClick={handleSaveGvcn}
                            disabled={savingGvcn || loadingGvcn}
                        >
                            <i className={savingGvcn ? 'fas fa-spinner fa-spin' : 'fas fa-save'}></i>{' '}
                            {savingGvcn ? 'Đang lưu...' : dirtyGvcn ? 'Lưu GVCN *' : 'Lưu bảng GVCN'}
                        </button>
                        <button type="button" className="thct-btn-sm thct-btn-excel" onClick={handleExportGvcnExcel}>
                            <i className="fas fa-file-excel"></i> Xuất Excel
                        </button>
                        <button
                            type="button"
                            className="thct-btn-sm thct-btn-pdf"
                            onClick={handleExportGvcnPDF}
                            disabled={exportingPdf}
                            title="Tải trực tiếp file PDF khổ A4 Ngang"
                        >
                            <i className={exportingPdf ? 'fas fa-spinner fa-spin' : 'fas fa-file-pdf'}></i>{' '}
                            {exportingPdf ? 'Đang xuất PDF...' : 'Xuất PDF'}
                        </button>
                        <button
                            type="button"
                            className="thct-btn-sm thct-btn-print"
                            onClick={handlePrintGvcn}
                            title="In trực tiếp khổ A4 Ngang qua trình duyệt"
                        >
                            <i className="fas fa-print"></i> In
                        </button>
                    </div>
                </div>

                {/* Summary Bar */}
                <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', marginTop: '12px', background: '#f0fdfa', border: '1px solid #99f6e4', borderRadius: 10, padding: '10px 14px' }}>
                    <div>
                        <div style={{ fontSize: '0.74rem', color: '#0f766e', fontWeight: 600 }}>TỔNG SỐ LỚP</div>
                        <div style={{ fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>{liveGvcn.rows.length} lớp</div>
                    </div>
                    <div>
                        <div style={{ fontSize: '0.74rem', color: '#0f766e', fontWeight: 600 }}>TỔNG SL HS BÁN TRÚ CUỐI THÁNG {mStr}/{nam}</div>
                        <div style={{ fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>{liveGvcn.tongHs} HS</div>
                    </div>
                    <div>
                        <div style={{ fontSize: '0.74rem', color: '#0f766e', fontWeight: 600 }}>PHỤ CẤP GVCN ({liveGvcn.defaultCoDinh.toLocaleString('vi-VN')}đ/lớp)</div>
                        <div style={{ fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>{liveGvcn.tongGvcn.toLocaleString('vi-VN')} đ</div>
                    </div>
                    <div>
                        <div style={{ fontSize: '0.74rem', color: '#0f766e', fontWeight: 600 }}>CHI THEO SL HS ({liveGvcn.donGiaHs.toLocaleString('vi-VN')}đ/HS)</div>
                        <div style={{ fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>{liveGvcn.tongTheoHs.toLocaleString('vi-VN')} đ</div>
                    </div>
                    <div>
                        <div style={{ fontSize: '0.74rem', color: '#0f766e', fontWeight: 600 }}>TỔNG SỐ TIỀN LÃNH</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#047857' }}>{liveGvcn.tongLanh.toLocaleString('vi-VN')} đ</div>
                    </div>
                </div>
            </div>

            <div className="thct-table-card" style={{ minHeight: '300px' }}>
                <div className="thct-table-scroll">
                        <table className="thct-table" style={{ width: '100%', minWidth: '1040px' }}>
                            <thead>
                                <tr>
                                    <th style={{ width: 44, minWidth: 44, textAlign: 'center' }}>STT</th>
                                    <th style={{ minWidth: 205 }}>Họ và tên GVCN ✎</th>
                                    <th style={{ width: 72, minWidth: 72, textAlign: 'center' }}>Lớp</th>
                                    <th style={{ width: 105, minWidth: 105, textAlign: 'center' }} title="Lấy tự động từ CSDL cuối tháng (không sửa tay)">
                                        <div>SL HS cuối tháng</div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 500, color: '#64748b' }}>Từ CSDL</div>
                                    </th>
                                    <th style={{ width: 138, minWidth: 138, textAlign: 'right' }} title="Công thức tự động (không sửa tay): = SL HS cuối tháng × 10.000đ">
                                        <div>Chi theo SL HS ({(liveGvcn.donGiaHs / 1000).toFixed(0)}k/HS)</div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 500, color: '#64748b' }}>Công thức tự động</div>
                                    </th>
                                    <th style={{ width: 110, minWidth: 110, textAlign: 'right' }} title="Phụ cấp cứng GVCN (không sửa tay)">
                                        <div>Phụ cấp GVCN</div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 500, color: '#64748b' }}>Cố định</div>
                                    </th>
                                    <th style={{ width: 125, minWidth: 125, textAlign: 'right' }} title="Công thức tự động (không sửa tay): = Phụ cấp GVCN + Chi theo SL HS">
                                        <div>Số tiền lãnh</div>
                                        <div style={{ fontSize: '0.68rem', fontWeight: 500, color: '#64748b' }}>Công thức tự động</div>
                                    </th>
                                    <th style={{ width: 170, minWidth: 170 }}>Số tài khoản thụ hưởng ✎</th>
                                    <th style={{ minWidth: 140 }}>Ghi chú ✎</th>
                                </tr>
                            </thead>
                        <tbody>
                            {liveGvcn.rows.map((r, idx) => (
                                <tr key={r.lop}>
                                    <td style={{ textAlign: 'center', fontWeight: 600 }}>{r.stt}</td>
                                    <td style={{ padding: '4px 8px' }}>
                                        <input
                                            type="text"
                                            placeholder="Nhập họ tên GVCN..."
                                            value={r.ho_ten || ''}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setGvcnRows((prev) =>
                                                    prev.map((item, i) => (i === idx ? { ...item, ho_ten: val } : item))
                                                );
                                                setDirtyGvcn(true);
                                            }}
                                            style={{ width: '100%', fontWeight: 700, border: '1px solid #cbd5e1', borderRadius: 6, padding: '5px 8px' }}
                                        />
                                    </td>
                                    <td style={{ textAlign: 'center', fontWeight: 800, color: '#0f766e' }}>{r.lop}</td>
                                    <td style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', textAlign: 'center', fontWeight: 700, color: '#0f172a' }}>
                                        {r.so_hs}
                                    </td>
                                    <td className="money-cell" style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none' }}>{formatTien(r.tien_theo_hs) || '0'}</td>
                                    <td className="money-cell" style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none' }}>{formatTien(r.tien_gvcn) || '0'}</td>
                                    <td className="money-cell" style={{ background: '#f8fafc', cursor: 'default', userSelect: 'none', fontWeight: 800, color: '#047857' }}>
                                        {formatTien(r.so_tien_lanh) || '0'}
                                    </td>
                                    <td style={{ padding: '4px 8px' }}>
                                        <input
                                            type="text"
                                            placeholder="Số tài khoản..."
                                            value={r.so_tai_khoan || ''}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setGvcnRows((prev) =>
                                                    prev.map((item, i) => (i === idx ? { ...item, so_tai_khoan: val } : item))
                                                );
                                                setDirtyGvcn(true);
                                            }}
                                            style={{ width: '100%', border: '1px solid #cbd5e1', borderRadius: 6, padding: '5px 8px' }}
                                        />
                                    </td>
                                    <td style={{ padding: '4px 8px' }}>
                                        <input
                                            type="text"
                                            placeholder="Ghi chú..."
                                            value={r.ghi_chu || ''}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setGvcnRows((prev) =>
                                                    prev.map((item, i) => (i === idx ? { ...item, ghi_chu: val } : item))
                                                );
                                                setDirtyGvcn(true);
                                            }}
                                            style={{ width: '100%', border: '1px solid #e2e8f0', borderRadius: 6, padding: '5px 8px' }}
                                        />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot>
                            <tr>
                                <td colSpan={3} style={{ textAlign: 'center', fontWeight: 800 }}>
                                    TỔNG CỘNG
                                </td>
                                <td style={{ textAlign: 'center', fontWeight: 800 }}>{liveGvcn.tongHs}</td>
                                <td className="money-cell" style={{ fontWeight: 800 }}>
                                    {formatTien(liveGvcn.tongTheoHs) || '0'}
                                </td>
                                <td className="money-cell" style={{ fontWeight: 800 }}>
                                    {formatTien(liveGvcn.tongGvcn) || '0'}
                                </td>
                                <td className="money-cell" style={{ fontWeight: 900, color: '#047857' }}>
                                    {formatTien(liveGvcn.tongLanh) || '0'}
                                </td>
                                <td></td>
                                <td></td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
                <div className="thct-table-footer-info">
                    <div>
                        Số tiền bằng chữ: <strong>{docSoThanhChu(liveGvcn.tongLanh)}</strong>
                    </div>
                </div>
            </div>
        </div>
    );
}
