import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import api from '../services/api';

export default function ThongKeSiSoThangPanel({ user }) {
    const [loading, setLoading] = useState(true);
    const [data, setData] = useState(null);
    const [selectedMonthKey, setSelectedMonthKey] = useState(() => {
        const now = new Date();
        const y = now.getFullYear();
        const m = now.getMonth() + 1;
        return `${y}-${String(m).padStart(2, '0')}`;
    });
    const [khoiFilter, setKhoiFilter] = useState('ALL'); // 'ALL' | 10 | 11 | 12
    const [searchLop, setSearchLop] = useState('');
    const [viewMode, setViewMode] = useState('both'); // 'detail' | 'matrix' | 'both'
    const [detailModalClass, setDetailModalClass] = useState(null);
    const [confirmingChot, setConfirmingChot] = useState(false);

    const isAdminOrQuanLy = Boolean(
        user?.role === 'admin' || user?.role === 'quan_ly' || user?.role === 'hoc_vu' || user?.is_admin || user?.is_superuser
    );

    const fetchSiSoThang = useCallback(async (monthKey) => {
        setLoading(true);
        try {
            const [y, m] = String(monthKey || selectedMonthKey).split('-').map(Number);
            const res = await api.get(`/api/baocao/thong-ke-si-so-thang/?thang=${m}&nam=${y}`);
            if (res.data?.ok) {
                setData(res.data);
            }
        } catch (err) {
            console.error('Lỗi tải thống kê sĩ số tháng:', err);
        } finally {
            setLoading(false);
        }
    }, [selectedMonthKey]);

    useEffect(() => {
        fetchSiSoThang(selectedMonthKey);
    }, [selectedMonthKey, fetchSiSoThang]);

    const handleConfirmAllUnfinalizedInMonth = async () => {
        if (!data?.selected_month) return;
        const sm = data.selected_month;
        const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
        const capEnd = sm.last_day > todayStr ? todayStr : sm.last_day;
        if (!window.confirm(`Xác nhận chốt sổ điểm danh chính thức cho tất cả các phòng chưa chốt (hoặc Hệ thống tự chốt) của ${sm.label} (đến ngày ${capEnd})?`)) {
            return;
        }
        setConfirmingChot(true);
        try {
            // Lấy ngày đầu tiên trong summary_by_date nếu thuộc tuần giao thoa tháng trước
            const firstUnfinalized = data.chot_status?.summary_by_date?.[0]?.ngay;
            const startConfirm = (firstUnfinalized && firstUnfinalized < sm.first_day) ? firstUnfinalized : sm.first_day;
            const res = await api.post('/api/diemdanh/xac-nhan-chot-nhanh/', {
                tu_ngay: startConfirm,
                den_ngay: capEnd,
            });
            if (res.data?.ok) {
                alert(res.data.message || 'Đã xác nhận chốt điểm danh thành công!');
                await fetchSiSoThang(selectedMonthKey);
            }
        } catch (err) {
            alert(err.response?.data?.error || 'Lỗi khi xác nhận chốt điểm danh');
        } finally {
            setConfirmingChot(false);
        }
    };

    const filteredClasses = useMemo(() => {
        if (!data?.classes) return [];
        return data.classes.filter(c => {
            if (khoiFilter !== 'ALL' && Number(c.khoi) !== Number(khoiFilter)) return false;
            if (searchLop.trim() && !c.lop.toLowerCase().includes(searchLop.trim().toLowerCase())) return false;
            return true;
        });
    }, [data, khoiFilter, searchLop]);

    const groupedByKhoi = useMemo(() => {
        const groups = [];
        [10, 11, 12].forEach(k => {
            const rows = filteredClasses.filter(c => Number(c.khoi) === k);
            if (rows.length > 0) {
                const summary = (data?.khoi_summaries || []).find(s => Number(s.khoi) === k);
                groups.push({ khoi: k, rows, summary });
            }
        });
        return groups;
    }, [filteredClasses, data]);

    const isChotOk = Boolean(data?.chot_status?.is_finalized);

    const handleExportExcel = () => {
        if (!data) return;
        if (!isChotOk) {
            alert(data.chot_status?.error_message || 'Tháng này chưa chốt điểm danh đầy đủ (Hệ thống tự chốt tính là chưa chốt). Không thể xuất bảng thống kê!');
            return;
        }
        const sm = data.selected_month;
        const wb = XLSX.utils.book_new();

        // Sheet 1: Chi tiết tháng đang chọn (chốt ngày cuối tháng)
        const aoa1 = [
            ['SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH', '', '', '', '', 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'],
            [data.ten_truong || 'TRƯỜNG THPT LÊ THỊ HỒNG GẤM', '', '', '', '', 'Độc lập - Tự do - Hạnh phúc'],
            ['BỘ PHẬN BÁN TRÚ', '', '', '', '', ''],
            [],
            [`BẢNG THỐNG KÊ SĨ SỐ HỌC SINH BÁN TRÚ ${sm.label.toUpperCase()} (TÍNH VÀO NGÀY CUỐI THÁNG ${sm.last_day_dmy})`],
            [`Năm học: ${data.nam_hoc} — Ngày chốt sĩ số cuối tháng: ${sm.last_day_dmy}`],
            [],
            [
                'STT',
                'Lớp',
                'Khối',
                `Đầu tháng (01/${String(sm.month).padStart(2, '0')})`,
                'Vào mới (+)',
                'Rút BT (-)',
                'Biến động',
                'Nam (Cuối tháng)',
                'Nữ (Cuối tháng)',
                'Đăng ký Ăn',
                'Đăng ký Ngủ',
                `SĨ SỐ CUỐI THÁNG (${sm.last_day_short})`,
            ],
        ];

        groupedByKhoi.forEach(g => {
            g.rows.forEach((r, idx) => {
                aoa1.push([
                    idx + 1,
                    r.lop,
                    `Khối ${r.khoi}`,
                    r.dau_thang,
                    r.vao_moi || 0,
                    r.rut_bt || 0,
                    r.bien_dong > 0 ? `+${r.bien_dong}` : r.bien_dong,
                    r.nam,
                    r.nu,
                    r.co_an,
                    r.co_ngu,
                    r.cuoi_thang,
                ]);
            });
            if (g.summary) {
                aoa1.push([
                    '',
                    `CỘNG KHỐI ${g.khoi} (${g.rows.length} lớp)`,
                    '',
                    g.summary.dau_thang,
                    g.summary.vao_moi,
                    g.summary.rut_bt,
                    g.summary.bien_dong > 0 ? `+${g.summary.bien_dong}` : g.summary.bien_dong,
                    g.summary.nam,
                    g.summary.nu,
                    g.summary.co_an,
                    g.summary.co_ngu,
                    g.summary.cuoi_thang,
                ]);
            }
        });

        if (data.total_summary) {
            const ts = data.total_summary;
            aoa1.push([
                '',
                `TỔNG CỘNG TOÀN TRƯỜNG (${ts.so_lop} lớp)`,
                '',
                ts.dau_thang,
                ts.vao_moi,
                ts.rut_bt,
                ts.bien_dong > 0 ? `+${ts.bien_dong}` : ts.bien_dong,
                ts.nam,
                ts.nu,
                ts.co_an,
                ts.co_ngu,
                ts.cuoi_thang,
            ]);
        }

        const ws1 = XLSX.utils.aoa_to_sheet(aoa1);
        ws1['!cols'] = [
            { wch: 6 }, { wch: 18 }, { wch: 10 }, { wch: 16 },
            { wch: 13 }, { wch: 13 }, { wch: 12 }, { wch: 15 },
            { wch: 15 }, { wch: 14 }, { wch: 14 }, { wch: 24 },
        ];
        XLSX.utils.book_append_sheet(wb, ws1, `SiSo_Thang_${sm.month}_${sm.year}`);

        // Sheet 2: Bảng tổng hợp các tháng trong năm học
        const months = data.months_meta || [];
        const header2 = [
            'STT',
            'Lớp',
            'Khối',
            ...months.map(m => `T${m.month}/${m.year} (Chốt ${m.last_day_short})`),
        ];
        const aoa2 = [
            [`BẢNG TỔNG HỢP SĨ SỐ HỌC SINH BÁN TRÚ TỪNG THÁNG — NĂM HỌC ${data.nam_hoc} (TÍNH VÀO NGÀY CUỐI THÁNG)`],
            [],
            header2,
        ];
        (data.classes || []).forEach((r, i) => {
            aoa2.push([
                i + 1,
                r.lop,
                `Khối ${r.khoi}`,
                ...months.map(m => (m.is_future ? '' : (r.by_month?.[m.key]?.cuoi_thang ?? 0))),
            ]);
        });
        (data.khoi_summaries || []).forEach(ks => {
            aoa2.push([
                '',
                `CỘNG ${ks.label.toUpperCase()}`,
                '',
                ...months.map(m => (m.is_future ? '' : (ks.by_month?.[m.key]?.cuoi_thang ?? 0))),
            ]);
        });
        if (data.total_summary) {
            aoa2.push([
                '',
                'TỔNG TOÀN TRƯỜNG',
                '',
                ...months.map(m => (m.is_future ? '' : (data.total_summary.by_month?.[m.key]?.cuoi_thang ?? 0))),
            ]);
        }
        const ws2 = XLSX.utils.aoa_to_sheet(aoa2);
        ws2['!cols'] = [{ wch: 6 }, { wch: 18 }, { wch: 10 }, ...months.map(() => ({ wch: 18 }))];
        XLSX.utils.book_append_sheet(wb, ws2, `TongHop_CaNam`);

        const mPad = String(sm.month).padStart(2, '0');
        XLSX.writeFile(wb, `Bang_Thong_Ke_Si_So_Hoc_Sinh_Ban_Tru_Thang_${mPad}-${sm.year}.xlsx`);
    };

    const handlePrintPDF = () => {
        if (!data) return;
        if (!isChotOk) {
            alert(data.chot_status?.error_message || 'Tháng này chưa chốt điểm danh đầy đủ (Hệ thống tự chốt tính là chưa chốt). Không thể in bảng thống kê!');
            return;
        }
        const sm = data.selected_month;
        const today = new Date();
        const todayStr = `TP. Hồ Chí Minh, ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}`;

        let rowsHtml = '';
        groupedByKhoi.forEach(g => {
            g.rows.forEach((r, idx) => {
                rowsHtml += `
                <tr>
                    <td class="tc">${idx + 1}</td>
                    <td class="tc" style="font-weight:700;">${r.lop}</td>
                    <td class="tc">${r.dau_thang}</td>
                    <td class="tc">${r.vao_moi > 0 ? `+${r.vao_moi}` : '-'}</td>
                    <td class="tc">${r.rut_bt > 0 ? `-${r.rut_bt}` : '-'}</td>
                    <td class="tc">${r.nam}</td>
                    <td class="tc">${r.nu}</td>
                    <td class="tc">${r.co_an}</td>
                    <td class="tc">${r.co_ngu}</td>
                    <td class="tc" style="font-weight:800; font-size:11pt; background:#f0fdf4;">${r.cuoi_thang}</td>
                </tr>`;
            });
            if (g.summary) {
                const s = g.summary;
                rowsHtml += `
                <tr style="background:#f1f5f9; font-weight:700;">
                    <td colspan="2" class="tc">CỘNG KHỐI ${g.khoi} (${g.rows.length} lớp)</td>
                    <td class="tc">${s.dau_thang}</td>
                    <td class="tc">${s.vao_moi > 0 ? `+${s.vao_moi}` : '0'}</td>
                    <td class="tc">${s.rut_bt > 0 ? `-${s.rut_bt}` : '0'}</td>
                    <td class="tc">${s.nam}</td>
                    <td class="tc">${s.nu}</td>
                    <td class="tc">${s.co_an}</td>
                    <td class="tc">${s.co_ngu}</td>
                    <td class="tc" style="font-weight:800; font-size:11pt;">${s.cuoi_thang}</td>
                </tr>`;
            }
        });

        if (data.total_summary) {
            const ts = data.total_summary;
            rowsHtml += `
            <tr style="background:#dcfce7; font-weight:800; font-size:11pt;">
                <td colspan="2" class="tc">TỔNG CỘNG TOÀN TRƯỜNG (${ts.so_lop} lớp)</td>
                <td class="tc">${ts.dau_thang}</td>
                <td class="tc">${ts.vao_moi > 0 ? `+${ts.vao_moi}` : '0'}</td>
                <td class="tc">${ts.rut_bt > 0 ? `-${ts.rut_bt}` : '0'}</td>
                <td class="tc">${ts.nam}</td>
                <td class="tc">${ts.nu}</td>
                <td class="tc">${ts.co_an}</td>
                <td class="tc">${ts.co_ngu}</td>
                <td class="tc" style="font-weight:900; font-size:12pt; color:#15803d;">${ts.cuoi_thang}</td>
            </tr>`;
        }

        const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<title>Bang_Thong_Ke_Si_So_Hoc_Sinh_Ban_Tru_Thang_${String(sm.month).padStart(2, '0')}-${sm.year}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Times New Roman', Times, serif; font-size: 10.5pt; color: #000; padding: 15px; }
  .tc { text-align: center; }
  table.dt { width: 100%; border-collapse: collapse; margin-top: 12px; }
  table.dt th, table.dt td { border: 1px solid #000; padding: 5px 6px; vertical-align: middle; }
  table.dt th { background: #e2e8f0; font-weight: bold; font-size: 9.5pt; text-transform: uppercase; }
  @page { size: A4 portrait; margin: 12mm; }
  @media print { body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
</head>
<body>
  <table style="width:100%; border:none; margin-bottom:10px;">
    <tr>
      <td style="width:45%; text-align:center; vertical-align:top;">
        <div style="font-size:9.5pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH</div>
        <div style="font-size:10.5pt; font-weight:bold; text-transform:uppercase;">${data.ten_truong || 'TRƯỜNG THPT LÊ THỊ HỒNG GẤM'}</div>
        <div style="font-size:9.5pt; font-weight:bold;">BỘ PHẬN BÁN TRÚ</div>
      </td>
      <td style="width:55%; text-align:center; vertical-align:top;">
        <div style="font-size:10pt; font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
        <div style="font-size:10pt; font-weight:bold;">Độc lập - Tự do - Hạnh phúc</div>
      </td>
    </tr>
  </table>
  <div style="text-align:center; margin: 14px 0 10px;">
    <h1 style="font-size:14pt; font-weight:bold; text-transform:uppercase;">
      BẢNG THỐNG KÊ SĨ SỐ HỌC SINH BÁN TRÚ ${sm.label.toUpperCase()}
    </h1>
    <div style="font-size:10.5pt; font-style:italic; margin-top:3px;">
      (Chốt tính vào ngày cuối tháng: <strong>${sm.last_day_dmy}</strong> — Năm học ${data.nam_hoc})
    </div>
  </div>
  <table class="dt">
    <thead>
      <tr>
        <th style="width:38px;">STT</th>
        <th style="width:70px;">Lớp</th>
        <th>Đầu tháng<br>(01/${String(sm.month).padStart(2, '0')})</th>
        <th>Vào mới<br>(+)</th>
        <th>Rút BT<br>(-)</th>
        <th>Nam</th>
        <th>Nữ</th>
        <th>ĐK Ăn</th>
        <th>ĐK Ngủ</th>
        <th style="width:125px; background:#bbf7d0;">Sĩ số cuối tháng<br>(${sm.last_day_dmy})</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
  <div style="margin-top:20px; page-break-inside:avoid;">
    <div style="text-align:right; font-style:italic; margin-bottom:6px; padding-right:20px;">${todayStr}</div>
    <table style="width:100%; text-align:center; border:none;">
      <tr>
        <td style="width:50%;">
          <div style="font-weight:bold;">NGƯỜI LẬP BẢNG</div>
          <div style="font-style:italic; font-size:9pt;">(Ký và ghi rõ họ tên)</div>
          <div style="height:65px;"></div>
          <div style="font-weight:bold;">${user?.fullname || user?.username || ''}</div>
        </td>
        <td style="width:50%;">
          <div style="font-weight:bold;">${data.chuc_vu_ky || 'TRƯỞNG BAN QUẢN LÝ BÁN TRÚ'}</div>
          <div style="font-style:italic; font-size:9pt;">(Ký và ghi rõ họ tên)</div>
          <div style="height:65px;"></div>
          <div style="font-weight:bold;">${data.nguoi_phu_trach || 'Huỳnh Đức Vịnh'}</div>
        </td>
      </tr>
    </table>
  </div>
  <script>window.onload=function(){setTimeout(window.print,350);}</script>
</body>
</html>`;
        const w = window.open('', '_blank');
        if (!w) return alert('Trình duyệt chặn popup! Vui lòng cho phép mở popup.');
        w.document.write(html);
        w.document.close();
    };

    const sm = data?.selected_month;
    const ts = data?.total_summary;
    const monthsMeta = data?.months_meta || [];

    return (
        <div className="bc-main-panel active">
            {/* Thanh điều khiển chọn Tháng / Khối / Chế độ xem */}
            <div style={{
                background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '14px 18px',
                marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                flexWrap: 'wrap', gap: 12, boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <label style={{ fontWeight: 700, fontSize: '0.88rem', color: '#1e293b' }}>
                            <i className="fas fa-calendar-check" style={{ color: '#2563eb', marginRight: 5 }}></i>
                            Tháng chốt cuối tháng:
                        </label>
                        <select
                            value={selectedMonthKey}
                            onChange={e => setSelectedMonthKey(e.target.value)}
                            style={{
                                padding: '7px 12px', borderRadius: 8, border: '1.5px solid #3b82f6',
                                fontWeight: 700, fontSize: '0.9rem', color: '#1e3a8a', background: '#eff6ff', cursor: 'pointer'
                            }}
                        >
                            {monthsMeta.map(m => (
                                <option key={m.key} value={m.key}>
                                    {m.label} — Tính vào ngày {m.last_day_dmy} {m.is_current ? '(Tháng hiện tại)' : ''}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f1f5f9', padding: 4, borderRadius: 8 }}>
                        {[
                            { val: 'ALL', label: 'Tất cả Khối' },
                            { val: 10, label: 'Khối 10' },
                            { val: 11, label: 'Khối 11' },
                            { val: 12, label: 'Khối 12' },
                        ].map(item => (
                            <button
                                key={item.val}
                                type="button"
                                onClick={() => setKhoiFilter(item.val)}
                                style={{
                                    border: 'none', padding: '5px 12px', borderRadius: 6, cursor: 'pointer',
                                    fontWeight: 700, fontSize: '0.82rem',
                                    background: String(khoiFilter) === String(item.val) ? '#2563eb' : 'transparent',
                                    color: String(khoiFilter) === String(item.val) ? '#fff' : '#475569',
                                }}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>

                    <input
                        type="text"
                        placeholder="🔍 Tìm lớp (VD: 10A1)..."
                        value={searchLop}
                        onChange={e => setSearchLop(e.target.value)}
                        style={{ padding: '6px 12px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: '0.85rem', width: 165 }}
                    />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', background: '#f1f5f9', padding: 3, borderRadius: 8 }}>
                        <button
                            type="button"
                            onClick={() => setViewMode('both')}
                            style={{
                                border: 'none', padding: '5px 10px', borderRadius: 6, cursor: 'pointer',
                                fontSize: '0.8rem', fontWeight: 700,
                                background: viewMode === 'both' ? '#0f172a' : 'transparent',
                                color: viewMode === 'both' ? '#fff' : '#64748b',
                            }}
                        >
                            Hiển thị cả 2 bảng
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('detail')}
                            style={{
                                border: 'none', padding: '5px 10px', borderRadius: 6, cursor: 'pointer',
                                fontSize: '0.8rem', fontWeight: 700,
                                background: viewMode === 'detail' ? '#0f172a' : 'transparent',
                                color: viewMode === 'detail' ? '#fff' : '#64748b',
                            }}
                        >
                            Chi tiết {sm?.short_label || 'Tháng'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('matrix')}
                            style={{
                                border: 'none', padding: '5px 10px', borderRadius: 6, cursor: 'pointer',
                                fontSize: '0.8rem', fontWeight: 700,
                                background: viewMode === 'matrix' ? '#0f172a' : 'transparent',
                                color: viewMode === 'matrix' ? '#fff' : '#64748b',
                            }}
                        >
                            So sánh các tháng
                        </button>
                    </div>

                    <button
                        type="button"
                        className="btn btn-success btn-sm"
                        onClick={handleExportExcel}
                        disabled={loading || !isChotOk}
                        title={!isChotOk ? 'Phải chốt điểm danh đầy đủ các ngày liên quan trong tháng mới được xuất Excel' : 'Xuất bảng thống kê sĩ số ra Excel'}
                        style={{ background: '#10b981', borderColor: '#10b981', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: !isChotOk ? 0.6 : 1 }}
                    >
                        <i className="fas fa-file-excel"></i> Xuất Excel
                    </button>

                    <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handlePrintPDF}
                        disabled={loading || !isChotOk}
                        title={!isChotOk ? 'Phải chốt điểm danh đầy đủ các ngày liên quan trong tháng mới được In PDF' : 'In bảng thống kê sĩ số (A4)'}
                        style={{ background: '#ef4444', borderColor: '#ef4444', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: !isChotOk ? 0.6 : 1 }}
                    >
                        <i className="fas fa-print"></i> In Bảng Sĩ Số
                    </button>
                </div>
            </div>

            {/* Cảnh báo nếu tháng đang chọn chưa chốt điểm danh đầy đủ (Hệ thống chốt tính là chưa chốt) */}
            {data && !isChotOk && (
                <div style={{
                    background: '#fef2f2', border: '1.5px solid #fecaca', borderRadius: 12,
                    padding: '14px 18px', marginBottom: 16, color: '#991b1b'
                }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                        <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                                <i className="fas fa-exclamation-triangle" style={{ color: '#dc2626', fontSize: '1.1rem' }}></i>
                                <span>CHƯA CHỐT ĐIỂM DANH ĐẦY ĐỦ CHO {sm?.label?.toUpperCase()} (HỆ THỐNG TỰ CHỐT TÍNH LÀ CHƯA CHỐT)</span>
                            </div>
                            <div style={{ fontSize: '0.85rem', lineHeight: 1.55, whiteSpace: 'pre-line', color: '#7f1d1d' }}>
                                {data.chot_status?.error_message}
                            </div>
                        </div>
                        {isAdminOrQuanLy && (
                            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                                {data.chot_status?.summary_by_date?.[0]?.ngay && (
                                    <Link
                                        to={`/giam-sat-chot?ngay=${data.chot_status.summary_by_date[0].ngay}`}
                                        className="btn btn-outline btn-sm"
                                        style={{ background: '#fff', borderColor: '#fca5a5', color: '#b91c1c', fontWeight: 700 }}
                                    >
                                        <i className="fas fa-tasks"></i> Mở Giám sát chốt
                                    </Link>
                                )}
                                <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={handleConfirmAllUnfinalizedInMonth}
                                    disabled={confirmingChot}
                                    style={{ background: '#dc2626', borderColor: '#dc2626', fontWeight: 700 }}
                                >
                                    <i className="fas fa-check-double"></i>
                                    {confirmingChot ? ' Đang xác nhận chốt...' : ` Xác nhận chốt ${sm?.label}`}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* 4 Thẻ KPI Tóm tắt Sĩ số Cuối tháng */}
            {ts && sm && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 18 }}>
                    <div style={{ background: 'linear-gradient(135deg, #eff6ff, #dbeafe)', border: '1px solid #bfdbfe', borderRadius: 12, padding: '14px 16px' }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1e40af', textTransform: 'uppercase' }}>
                            Sĩ số cuối {sm.label} ({sm.last_day_dmy})
                        </div>
                        <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#1e3a8a', marginTop: 4 }}>
                            {ts.cuoi_thang} <span style={{ fontSize: '0.9rem', fontWeight: 700 }}>học sinh</span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#1d4ed8', marginTop: 4 }}>
                            Đầu tháng: <strong>{ts.dau_thang} HS</strong> • Vào mới: <strong>+{ts.vao_moi}</strong> • Rút BT: <strong>-{ts.rut_bt}</strong>
                        </div>
                    </div>

                    {(data.khoi_summaries || []).map(ks => (
                        <div key={ks.khoi} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '14px 16px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#334155', textTransform: 'uppercase' }}>
                                    {ks.label} ({ks.so_lop} lớp)
                                </span>
                                <span style={{ fontSize: '0.72rem', background: '#f0fdf4', color: '#15803d', padding: '2px 8px', borderRadius: 20, fontWeight: 700, border: '1px solid #bbf7d0' }}>
                                    Chốt {sm.last_day_short}
                                </span>
                            </div>
                            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', marginTop: 4 }}>
                                {ks.cuoi_thang} <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#64748b' }}>HS</span>
                            </div>
                            <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: 4 }}>
                                Nam: <strong>{ks.nam}</strong> • Nữ: <strong>{ks.nu}</strong> • Biến động: <strong style={{ color: ks.bien_dong >= 0 ? '#16a34a' : '#dc2626' }}>{ks.bien_dong > 0 ? `+${ks.bien_dong}` : ks.bien_dong}</strong>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* BẢNG 1: BẢNG CHI TIẾT SĨ SỐ TỪNG LỚP TRONG THÁNG ĐÃ CHỌN (TÍNH VÀO NGÀY CUỐI THÁNG) */}
            {(viewMode === 'both' || viewMode === 'detail') && sm && (
                <div style={{
                    background: '#fff', borderRadius: 12, border: '1px solid #cbd5e1',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.04)', overflow: 'hidden', marginBottom: 22
                }}>
                    <div style={{
                        padding: '14px 18px', background: 'linear-gradient(90deg, #1e3a8a, #2563eb)',
                        color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10
                    }}>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#fff', display: 'flex', alignItems: 'center', gap: 8 }}>
                                <i className="fas fa-table"></i>
                                BẢNG THỐNG KÊ SĨ SỐ HỌC SINH BÁN TRÚ TỪNG LỚP — {sm.label.toUpperCase()} (TÍNH VÀO NGÀY CUỐI THÁNG {sm.last_day_dmy})
                            </h3>
                            <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: 'rgba(255,255,255,0.88)' }}>
                                Quy tắc tính: Học sinh có ngày vào ≤ {sm.last_day_dmy} và chưa rút bán trú tính đến hết ngày {sm.last_day_dmy}.
                            </p>
                        </div>
                        <span style={{ background: 'rgba(255,255,255,0.18)', padding: '5px 12px', borderRadius: 20, fontSize: '0.82rem', fontWeight: 700 }}>
                            Mốc chốt cuối tháng: {sm.last_day_dmy}
                        </span>
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                        <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
                            <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                                    <th style={{ width: 48, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>STT</th>
                                    <th style={{ width: 95, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>LỚP</th>
                                    <th style={{ width: 85, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>KHỐI</th>
                                    <th style={{ textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>
                                        ĐẦU THÁNG<br />
                                        <small style={{ fontWeight: 500, color: '#64748b' }}>(01/{String(sm.month).padStart(2, '0')})</small>
                                    </th>
                                    <th style={{ textAlign: 'center', borderRight: '1px solid #e2e8f0', color: '#16a34a' }}>VÀO MỚI (+)</th>
                                    <th style={{ textAlign: 'center', borderRight: '1px solid #e2e8f0', color: '#dc2626' }}>RÚT BT (-)</th>
                                    <th style={{ textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>NAM</th>
                                    <th style={{ textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>NỮ</th>
                                    <th style={{ textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>ĐK ĂN</th>
                                    <th style={{ textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>ĐK NGỦ</th>
                                    <th style={{
                                        textAlign: 'center', width: 185, background: '#dcfce7', color: '#14532d',
                                        borderRight: '1px solid #bbf7d0', fontWeight: 800
                                    }}>
                                        SĨ SỐ CUỐI THÁNG<br />
                                        <small style={{ fontWeight: 700, color: '#15803d' }}>(Tính ngày {sm.last_day_dmy})</small>
                                    </th>
                                    <th style={{ width: 120, textAlign: 'center' }}>CHI TIẾT</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr>
                                        <td colSpan={12} style={{ textAlign: 'center', padding: 36, color: '#64748b' }}>
                                            <i className="fas fa-spinner fa-spin" style={{ fontSize: '1.5rem', color: '#2563eb', marginBottom: 8 }}></i>
                                            <div>Đang tính toán sĩ số học sinh cuối tháng...</div>
                                        </td>
                                    </tr>
                                ) : groupedByKhoi.map(group => (
                                    <React.Fragment key={group.khoi}>
                                        {group.rows.map((r, idx) => (
                                            <tr key={r.lop} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                                <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600, borderRight: '1px solid #f1f5f9' }}>{idx + 1}</td>
                                                <td style={{ textAlign: 'center', fontWeight: 800, color: '#1e293b', fontSize: '0.94rem', borderRight: '1px solid #f1f5f9' }}>
                                                    {r.lop}
                                                </td>
                                                <td style={{ textAlign: 'center', borderRight: '1px solid #f1f5f9' }}>
                                                    <span style={{
                                                        fontSize: '0.75rem', fontWeight: 700, padding: '2px 8px', borderRadius: 6,
                                                        background: r.khoi === 10 ? '#dbeafe' : r.khoi === 11 ? '#fef3c7' : '#ede9fe',
                                                        color: r.khoi === 10 ? '#1e40af' : r.khoi === 11 ? '#92400e' : '#5b21b6'
                                                    }}>
                                                        Khối {r.khoi}
                                                    </span>
                                                </td>
                                                <td style={{ textAlign: 'center', fontWeight: 600, color: '#475569', borderRight: '1px solid #f1f5f9' }}>{r.dau_thang}</td>
                                                <td style={{ textAlign: 'center', fontWeight: 700, color: r.vao_moi > 0 ? '#16a34a' : '#cbd5e1', borderRight: '1px solid #f1f5f9' }}>
                                                    {r.vao_moi > 0 ? `+${r.vao_moi}` : '-'}
                                                </td>
                                                <td style={{ textAlign: 'center', fontWeight: 700, color: r.rut_bt > 0 ? '#dc2626' : '#cbd5e1', borderRight: '1px solid #f1f5f9' }}>
                                                    {r.rut_bt > 0 ? `-${r.rut_bt}` : '-'}
                                                </td>
                                                <td style={{ textAlign: 'center', color: '#334155', borderRight: '1px solid #f1f5f9' }}>{r.nam}</td>
                                                <td style={{ textAlign: 'center', color: '#334155', borderRight: '1px solid #f1f5f9' }}>{r.nu}</td>
                                                <td style={{ textAlign: 'center', color: '#0284c7', fontWeight: 600, borderRight: '1px solid #f1f5f9' }}>{r.co_an}</td>
                                                <td style={{ textAlign: 'center', color: '#6366f1', fontWeight: 600, borderRight: '1px solid #f1f5f9' }}>{r.co_ngu}</td>
                                                <td style={{
                                                    textAlign: 'center', fontWeight: 900, fontSize: '1.05rem',
                                                    color: '#15803d', background: '#f0fdf4', borderRight: '1px solid #dcfce7'
                                                }}>
                                                    {r.cuoi_thang} <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>HS</span>
                                                </td>
                                                <td style={{ textAlign: 'center' }}>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline btn-sm"
                                                        onClick={() => setDetailModalClass(r)}
                                                        style={{ fontSize: '0.76rem', padding: '3px 9px', fontWeight: 700, color: '#2563eb', borderColor: '#bfdbfe', background: '#eff6ff' }}
                                                    >
                                                        <i className="fas fa-eye"></i> Xem DS
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                        {group.summary && (
                                            <tr style={{ background: '#f1f5f9', fontWeight: 800, borderBottom: '2px solid #cbd5e1' }}>
                                                <td colSpan={3} style={{ textAlign: 'center', color: '#0f172a', padding: '9px 12px', borderRight: '1px solid #cbd5e1' }}>
                                                    CỘNG KHỐI {group.khoi} ({group.rows.length} lớp)
                                                </td>
                                                <td style={{ textAlign: 'center', borderRight: '1px solid #cbd5e1' }}>{group.summary.dau_thang}</td>
                                                <td style={{ textAlign: 'center', color: '#16a34a', borderRight: '1px solid #cbd5e1' }}>
                                                    {group.summary.vao_moi > 0 ? `+${group.summary.vao_moi}` : '0'}
                                                </td>
                                                <td style={{ textAlign: 'center', color: '#dc2626', borderRight: '1px solid #cbd5e1' }}>
                                                    {group.summary.rut_bt > 0 ? `-${group.summary.rut_bt}` : '0'}
                                                </td>
                                                <td style={{ textAlign: 'center', borderRight: '1px solid #cbd5e1' }}>{group.summary.nam}</td>
                                                <td style={{ textAlign: 'center', borderRight: '1px solid #cbd5e1' }}>{group.summary.nu}</td>
                                                <td style={{ textAlign: 'center', color: '#0284c7', borderRight: '1px solid #cbd5e1' }}>{group.summary.co_an}</td>
                                                <td style={{ textAlign: 'center', color: '#6366f1', borderRight: '1px solid #cbd5e1' }}>{group.summary.co_ngu}</td>
                                                <td style={{ textAlign: 'center', fontSize: '1.08rem', color: '#15803d', background: '#dcfce7', borderRight: '1px solid #bbf7d0' }}>
                                                    {group.summary.cuoi_thang} HS
                                                </td>
                                                <td></td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                ))}
                            </tbody>
                            {ts && !loading && (
                                <tfoot>
                                    <tr style={{ background: '#1e293b', color: '#fff', fontWeight: 900, fontSize: '0.96rem' }}>
                                        <td colSpan={3} style={{ textAlign: 'center', padding: '12px', color: '#fff' }}>
                                            TỔNG CỘNG TOÀN TRƯỜNG ({ts.so_lop} LỚP)
                                        </td>
                                        <td style={{ textAlign: 'center', color: '#e2e8f0' }}>{ts.dau_thang}</td>
                                        <td style={{ textAlign: 'center', color: '#4ade80' }}>{ts.vao_moi > 0 ? `+${ts.vao_moi}` : '0'}</td>
                                        <td style={{ textAlign: 'center', color: '#f87171' }}>{ts.rut_bt > 0 ? `-${ts.rut_bt}` : '0'}</td>
                                        <td style={{ textAlign: 'center', color: '#fff' }}>{ts.nam}</td>
                                        <td style={{ textAlign: 'center', color: '#fff' }}>{ts.nu}</td>
                                        <td style={{ textAlign: 'center', color: '#38bdf8' }}>{ts.co_an}</td>
                                        <td style={{ textAlign: 'center', color: '#a5b4fc' }}>{ts.co_ngu}</td>
                                        <td style={{ textAlign: 'center', fontSize: '1.15rem', color: '#4ade80', background: '#064e3b' }}>
                                            {ts.cuoi_thang} HS
                                        </td>
                                        <td></td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                </div>
            )}

            {/* BẢNG 2: BẢNG SO SÁNH SĨ SỐ TỪNG THÁNG CẢ NĂM HỌC (CHỐT NGÀY CUỐI MỖI THÁNG) */}
            {(viewMode === 'both' || viewMode === 'matrix') && monthsMeta.length > 0 && (
                <div style={{
                    background: '#fff', borderRadius: 12, border: '1px solid #cbd5e1',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.04)', overflow: 'hidden'
                }}>
                    <div style={{
                        padding: '14px 18px', background: 'linear-gradient(90deg, #0f172a, #334155)',
                        color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10
                    }}>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#fff', display: 'flex', alignItems: 'center', gap: 8 }}>
                                <i className="fas fa-calendar-alt"></i>
                                BẢNG TỔNG HỢP SĨ SỐ HỌC SINH TỪNG THÁNG TRONG NĂM HỌC {data?.nam_hoc} (TÍNH VÀO NGÀY CUỐI MỖI THÁNG)
                            </h3>
                            <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: 'rgba(255,255,255,0.82)' }}>
                                Bấm vào tiêu đề tháng bất kỳ để chuyển xem bảng chi tiết của tháng đó.
                            </p>
                        </div>
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                        <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
                            <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                                    <th style={{ width: 45, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>STT</th>
                                    <th style={{ width: 85, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>LỚP</th>
                                    <th style={{ width: 80, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>KHỐI</th>
                                    {monthsMeta.map(m => {
                                        const isSelected = m.key === selectedMonthKey;
                                        return (
                                            <th
                                                key={m.key}
                                                onClick={() => setSelectedMonthKey(m.key)}
                                                style={{
                                                    textAlign: 'center', cursor: 'pointer', minWidth: 92,
                                                    borderRight: '1px solid #e2e8f0',
                                                    background: isSelected ? '#dbeafe' : m.is_future ? '#f8fafc' : '#fff',
                                                    color: isSelected ? '#1e3a8a' : m.is_future ? '#94a3b8' : '#1e293b',
                                                }}
                                                title={`Bấm để xem chi tiết ${m.label} (Chốt ngày ${m.last_day_dmy})`}
                                            >
                                                <div>Tháng {m.month}/{String(m.year).slice(-2)}</div>
                                                <small style={{ fontSize: '0.72rem', fontWeight: 600, color: isSelected ? '#2563eb' : '#64748b' }}>
                                                    ({m.last_day_short})
                                                </small>
                                            </th>
                                        );
                                    })}
                                </tr>
                            </thead>
                            <tbody>
                                {groupedByKhoi.map(group => (
                                    <React.Fragment key={group.khoi}>
                                        {group.rows.map((r, idx) => (
                                            <tr key={r.lop} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                                <td style={{ textAlign: 'center', color: '#64748b', borderRight: '1px solid #f1f5f9' }}>{idx + 1}</td>
                                                <td style={{ textAlign: 'center', fontWeight: 800, color: '#1e293b', borderRight: '1px solid #f1f5f9' }}>{r.lop}</td>
                                                <td style={{ textAlign: 'center', color: '#475569', borderRight: '1px solid #f1f5f9' }}>Khối {r.khoi}</td>
                                                {monthsMeta.map(m => {
                                                    const isSelected = m.key === selectedMonthKey;
                                                    const cell = r.by_month?.[m.key];
                                                    return (
                                                        <td
                                                            key={m.key}
                                                            style={{
                                                                textAlign: 'center',
                                                                borderRight: '1px solid #f1f5f9',
                                                                background: isSelected ? '#eff6ff' : 'transparent',
                                                                fontWeight: isSelected ? 800 : 600,
                                                                color: m.is_future ? '#cbd5e1' : isSelected ? '#1d4ed8' : '#0f172a',
                                                            }}
                                                        >
                                                            {m.is_future ? '-' : (cell?.cuoi_thang ?? 0)}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                        {group.summary && (
                                            <tr style={{ background: '#f1f5f9', fontWeight: 800, borderBottom: '2px solid #cbd5e1' }}>
                                                <td colSpan={3} style={{ textAlign: 'center', padding: '8px 10px', borderRight: '1px solid #cbd5e1' }}>
                                                    CỘNG KHỐI {group.khoi}
                                                </td>
                                                {monthsMeta.map(m => (
                                                    <td
                                                        key={m.key}
                                                        style={{
                                                            textAlign: 'center',
                                                            borderRight: '1px solid #cbd5e1',
                                                            background: m.key === selectedMonthKey ? '#dbeafe' : '#f1f5f9',
                                                            color: m.is_future ? '#94a3b8' : '#0f172a',
                                                        }}
                                                    >
                                                        {m.is_future ? '-' : (group.summary.by_month?.[m.key]?.cuoi_thang ?? 0)}
                                                    </td>
                                                ))}
                                            </tr>
                                        )}
                                    </React.Fragment>
                                ))}
                            </tbody>
                            {ts && (
                                <tfoot>
                                    <tr style={{ background: '#0f172a', color: '#fff', fontWeight: 900 }}>
                                        <td colSpan={3} style={{ textAlign: 'center', padding: '11px', color: '#fff' }}>
                                            TỔNG TOÀN TRƯỜNG
                                        </td>
                                        {monthsMeta.map(m => (
                                            <td
                                                key={m.key}
                                                style={{
                                                    textAlign: 'center',
                                                    color: m.is_future ? '#64748b' : m.key === selectedMonthKey ? '#4ade80' : '#fff',
                                                    fontSize: m.key === selectedMonthKey ? '1.02rem' : '0.92rem',
                                                }}
                                            >
                                                {m.is_future ? '-' : (ts.by_month?.[m.key]?.cuoi_thang ?? 0)}
                                            </td>
                                        ))}
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                </div>
            )}

            {/* MODAL XEM DANH SÁCH HỌC SINH CỦA LỚP TẠI NGÀY CUỐI THÁNG */}
            {detailModalClass && sm && (
                <div className="export-modal-overlay" onClick={() => setDetailModalClass(null)}>
                    <div
                        className="export-modal"
                        style={{ maxWidth: 820, width: '95%' }}
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="export-modal-header" style={{ background: 'linear-gradient(90deg, #1e3a8a, #2563eb)' }}>
                            <div className="icon"><i className="fas fa-user-graduate"></i></div>
                            <div>
                                <h3>Danh sách Học sinh Lớp {detailModalClass.lop} — {sm.label}</h3>
                                <p>
                                    Sĩ số tính vào ngày cuối tháng ({sm.last_day_dmy}): <strong>{detailModalClass.cuoi_thang} học sinh</strong> (Nam: {detailModalClass.nam}, Nữ: {detailModalClass.nu})
                                </p>
                            </div>
                        </div>
                        <div className="export-modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                            {(detailModalClass.hoc_sinh_vao_moi?.length > 0 || detailModalClass.hoc_sinh_rut_bt?.length > 0) && (
                                <div style={{
                                    background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8,
                                    padding: '10px 14px', marginBottom: 12, fontSize: '0.84rem'
                                }}>
                                    <div style={{ fontWeight: 700, marginBottom: 4, color: '#334155' }}>Biến động trong {sm.label}:</div>
                                    {detailModalClass.hoc_sinh_vao_moi?.map(h => (
                                        <div key={`vao-${h.id}`} style={{ color: '#16a34a' }}>
                                            • Vào mới: <strong>{h.ho_ten}</strong> (Ngày vào: {h.ngay_vao?.split('-').reverse().join('/')})
                                        </div>
                                    ))}
                                    {detailModalClass.hoc_sinh_rut_bt?.map(h => (
                                        <div key={`rut-${h.id}`} style={{ color: '#dc2626' }}>
                                            • Rút bán trú: <strong>{h.ho_ten}</strong> (Ngày rút: {h.ngay_rut?.split('-').reverse().join('/')})
                                        </div>
                                    ))}
                                </div>
                            )}

                            <table className="data-table" style={{ width: '100%', fontSize: '0.85rem' }}>
                                <thead>
                                    <tr>
                                        <th style={{ width: 45, textAlign: 'center' }}>STT</th>
                                        <th style={{ width: 70, textAlign: 'center' }}>Mã BT</th>
                                        <th>Họ và tên học sinh</th>
                                        <th style={{ width: 65, textAlign: 'center' }}>Phái</th>
                                        <th style={{ width: 70, textAlign: 'center' }}>Lớp</th>
                                        <th style={{ width: 85, textAlign: 'center' }}>Phòng Ăn</th>
                                        <th style={{ width: 85, textAlign: 'center' }}>Phòng Ngủ</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(detailModalClass.hoc_sinh_cuoi_thang || []).map(h => (
                                        <tr key={h.id}>
                                            <td style={{ textAlign: 'center', color: '#64748b' }}>{h.stt}</td>
                                            <td style={{ textAlign: 'center', fontWeight: 700, color: '#dc2626' }}>{h.id}</td>
                                            <td style={{ fontWeight: 600 }}>{h.ho_ten}</td>
                                            <td style={{ textAlign: 'center' }}>{h.gioi_tinh}</td>
                                            <td style={{ textAlign: 'center', fontWeight: 600 }}>{h.lop}</td>
                                            <td style={{ textAlign: 'center', fontWeight: 600, color: '#0284c7' }}>{h.phong_an || '-'}</td>
                                            <td style={{ textAlign: 'center', fontWeight: 600, color: '#6366f1' }}>{h.phong_ngu || '-'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="export-modal-footer">
                            <button className="btn btn-outline" onClick={() => setDetailModalClass(null)}>Đóng</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
