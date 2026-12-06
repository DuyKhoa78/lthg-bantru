import * as XLSX from 'xlsx';
import { formatDateDMY, formatDateFileTag } from './stringUtils';
import { resolveSchoolInfo } from './schoolInfo';

export const DEFAULT_DON_GIA_Y_TE = 70000;
export const DEFAULT_DON_GIA_THIET_BI = 100000;

export const getYTeTimeRangeLabel = (start, end) => {
  if (!start || !end) return '';
  const [y1, m1] = String(start).split('-');
  const [y2, m2] = String(end).split('-');
  if (y1 && m1 && y1 === y2 && m1 === m2) {
    return `Tháng ${parseInt(m1, 10)}/${y1}`;
  }
  return '';
};

export const buildYTeFallbackData = (
  activeDays = [],
  donGiaYTe = DEFAULT_DON_GIA_Y_TE,
  donGiaThietBi = DEFAULT_DON_GIA_THIET_BI
) => {
  const safeDays = Array.isArray(activeDays) ? activeDays : [];
  const unitYTe = Number(donGiaYTe) > 0 ? Number(donGiaYTe) : DEFAULT_DON_GIA_Y_TE;
  const unitTb = Number(donGiaThietBi) > 0 ? Number(donGiaThietBi) : DEFAULT_DON_GIA_THIET_BI;
  const totalDays = safeDays.length;
  const dates = safeDays.map((d) => d.dateStr);

  return {
    yTeWorkDays: safeDays,
    yTeList: totalDays > 0
      ? [
          {
            id: 'y_te_mai_quynh_chau',
            loai_cong_tac: 'y_te',
            ho_ten: 'Mai Quỳnh Châu',
            ho_ten_hien_thi: 'Mai Quỳnh Châu',
            nhiem_vu_label: 'Công tác Y tế',
            ngay_y_te: dates,
            so_ca: totalDays,
            don_gia: unitYTe,
            thanh_tien: totalDays * unitYTe,
          },
          {
            id: 'thiet_bi_tran_nhat_tan',
            loai_cong_tac: 'thiet_bi',
            ho_ten: 'Trần Nhật Tân',
            ho_ten_hien_thi: 'Trần Nhật Tân',
            nhiem_vu_label: 'Công tác thiết bị điện',
            ngay_y_te: dates,
            so_ca: totalDays,
            don_gia: unitTb,
            thanh_tien: totalDays * unitTb,
          },
        ]
      : [],
    dailyTotalsYTe: safeDays.map(() => 2),
    totalDaysYTe: totalDays,
    totalMoneyYTe: totalDays * unitYTe,
    totalDaysThietBi: totalDays,
    totalMoneyThietBi: totalDays * unitTb,
    totalDaysCombined: totalDays * 2,
    don_gia_y_te: unitYTe,
    don_gia_thiet_bi: unitTb,
  };
};

const normalizeSpecialRows = (yTeList) => {
  if (Array.isArray(yTeList) && yTeList.length > 0) return yTeList;
  return [
    {
      ho_ten: 'Mai Quỳnh Châu',
      nhiem_vu_label: 'Công tác Y tế',
      ngay_y_te: [],
      so_ca: 0,
    },
    {
      ho_ten: 'Trần Nhật Tân',
      nhiem_vu_label: 'Công tác thiết bị điện',
      ngay_y_te: [],
      so_ca: 0,
    },
  ];
};

/**
 * Tạo sheet Excel "BẢNG CHẤM CÔNG CÔNG TÁC Y TẾ VÀ CÔNG TÁC THIẾT BỊ ĐIỆN"
 * Bố cục giống bảng chấm công GV bình thường (không có cột Thành tiền): STT | Họ và tên | T2..T6 | Tổng | Ký tên.
 */
export function buildYTeExcelWorksheet({
  tuNgay,
  denNgay,
  namHoc,
  timeLabel = '',
  yTeWorkDays = [],
  yTeList = [],
  nguoiLap = '',
  chucVuKy = '',
  nguoiKy = '',
}) {
  const tuDMY = formatDateDMY(tuNgay);
  const denDMY = formatDateDMY(denNgay);
  const days = (Array.isArray(yTeWorkDays) ? yTeWorkDays : []).map((d) => {
    const parts = (d.dateStr || '').split('-');
    const dayMonth = d.dayMonth || (parts.length === 3 ? `${parts[2]}/${parts[1]}` : '');
    return {
      ...d,
      dowStr: d.dowStr || '',
      dayMonth,
    };
  });

  const rows = normalizeSpecialRows(yTeList);

  const headerRow = [
    'STT',
    'Họ và tên',
    ...days.map((d) => `T${d.dowStr} (${d.dayMonth})`),
    'Tổng',
    'Ký tên',
  ];

  const dataRows = rows.map((g, idx) => {
    const roleSuffix = g.nhiem_vu_label ? ` (${g.nhiem_vu_label})` : '';
    return [
      idx + 1,
      `${g.ho_ten || ''}${roleSuffix}`,
      ...days.map((wd) => ((g.ngay_y_te || []).includes(wd.dateStr) ? 1 : '')),
      g.so_ca || 0,
      '',
    ];
  });

  const totalDays = rows.reduce((s, r) => s + (r.so_ca || 0), 0);

  dataRows.push([
    '',
    'TỔNG CỘNG',
    ...days.map((wd) => rows.filter((g) => (g.ngay_y_te || []).includes(wd.dateStr)).length || ''),
    totalDays,
    '',
  ]);

  const aoa = [
    [`BẢNG CHẤM CÔNG CÔNG TÁC Y TẾ VÀ CÔNG TÁC THIẾT BỊ ĐIỆN${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''} - NĂM HỌC ${namHoc}`],
    [`(Từ ngày ${tuDMY} đến ${denDMY})`],
    [],
    headerRow,
    ...dataRows,
    [],
    ['Người lập bảng', '', '', '', chucVuKy || 'Ban Giám Đốc'],
    [nguoiLap || '', '', '', '', nguoiKy || ''],
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(0, headerRow.length - 1) } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: Math.max(0, headerRow.length - 1) } },
  ];
  return ws;
}

/**
 * Tạo cặp thead/tbody HTML cho BẢNG CHẤM CÔNG CÔNG TÁC Y TẾ VÀ CÔNG TÁC THIẾT BỊ ĐIỆN
 * Bố cục giống bảng chấm công GV bình thường (bỏ cột Thành tiền).
 */
export function buildYTePdfTableMarkup({
  yTeWorkDays = [],
  yTeList = [],
  sttWidth = '36px',
  dayMinWidth = '28px',
  daySubFont = '7.5pt',
  tongWidth = '55px',
  kyTenWidth = '95px',
}) {
  const days = (Array.isArray(yTeWorkDays) ? yTeWorkDays : []).map((d) => {
    const parts = (d.dateStr || '').split('-');
    const dayMonth = d.dayMonth || (parts.length === 3 ? `${parts[2]}/${parts[1]}` : '');
    return { ...d, dayMonth };
  });

  const rows = normalizeSpecialRows(yTeList);

  let theadHtml = `<tr><th class="c" style="width:${sttWidth};">STT</th><th class="name-hdr">Giáo viên / Công tác</th>`;
  days.forEach((wd) => {
    theadHtml += `<th class="c" style="min-width:${dayMinWidth}; padding:3px 1px; line-height:1.15;">
      <div>T${wd.dowStr}</div>
      <div style="font-size:${daySubFont}; font-weight:normal; margin-top:2px;">${wd.dayMonth}</div>
    </th>`;
  });
  theadHtml += `<th class="c" style="width:${tongWidth}; font-weight:bold; color:#0f766e;">Tổng</th>`;
  theadHtml += `<th class="c" style="width:${kyTenWidth}; font-weight:bold;">Ký tên</th></tr>`;

  let tbodyHtml = '';
  rows.forEach((g, idx) => {
    const roleLabel = g.nhiem_vu_label || (idx === 0 ? 'Công tác Y tế' : 'Công tác thiết bị điện');
    let tr = `<tr><td class="c">${idx + 1}</td><td class="name"><strong>${g.ho_ten || ''}</strong> <span style="font-size:8pt;color:#475569;">(${roleLabel})</span></td>`;
    days.forEach((wd) => {
      const hasDuty = (g.ngay_y_te || []).includes(wd.dateStr);
      tr += `<td class="c">${hasDuty ? '✓' : ''}</td>`;
    });
    tr += `<td class="c" style="font-weight:bold; color:#0f766e;">${g.so_ca || 0}</td>`;
    tr += `<td class="c" style="height:28px;"></td></tr>`;
    tbodyHtml += tr;
  });

  const totalDays = rows.reduce((s, r) => s + (r.so_ca || 0), 0);

  tbodyHtml += `<tr style="font-weight:bold; background:#f9fafb;">
    <td class="c" colspan="2">TỔNG CỘNG</td>
    ${days.map((wd) => {
      const cnt = rows.filter((g) => (g.ngay_y_te || []).includes(wd.dateStr)).length;
      return `<td class="c">${cnt || ''}</td>`;
    }).join('')}
    <td class="c" style="font-weight:bold; color:#0f766e; font-size:10.5pt;">${totalDays}</td>
    <td class="c"></td>
  </tr>`;

  return { theadHtml, tbodyHtml, totalDays };
}

/** Xuất file Excel BẢNG CHẤM CÔNG CÔNG TÁC Y TẾ VÀ CÔNG TÁC THIẾT BỊ ĐIỆN (không cột Thành tiền) */
export function exportYTeExcel({
  tuNgay,
  denNgay,
  yTeWorkDays = [],
  yTeList = [],
  systemStatus = null,
  quanLyName = '',
  keToanName = '',
  nguoiLap = '',
}) {
  if (!yTeWorkDays || yTeWorkDays.length === 0) {
    alert('Chưa có ngày bán trú hoặc ngày chấm công Y tế & Thiết bị điện trong khoảng thời gian này!');
    return;
  }
  const [yStart, mStart] = String(tuNgay || '').split('-');
  const year = parseInt(yStart, 10) || new Date().getFullYear();
  const month = parseInt(mStart, 10) || (new Date().getMonth() + 1);
  const namHoc = month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
  const timeLabel = getYTeTimeRangeLabel(tuNgay, denNgay);
  const schoolInfo = resolveSchoolInfo(systemStatus, { tu_ngay: tuNgay, den_ngay: denNgay });
  const signerName = schoolInfo.isNewPeriod ? schoolInfo.nguoiKy : (quanLyName || schoolInfo.nguoiKy);

  const ws = buildYTeExcelWorksheet({
    tuNgay,
    denNgay,
    namHoc,
    timeLabel,
    yTeWorkDays,
    yTeList,
    nguoiLap: nguoiLap || keToanName || '',
    chucVuKy: schoolInfo.chucVuKy,
    nguoiKy: signerName,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'ChamCongYT_TB');
  XLSX.writeFile(wb, `Bang_Cham_Cong_Cong_Tac_Y_Te_Va_Thiet_Bi_Dien_${formatDateFileTag(tuNgay)}_den_${formatDateFileTag(denNgay)}.xlsx`);
}

/** Xuất / In PDF A4 Landscape BẢNG CHẤM CÔNG CÔNG TÁC Y TẾ VÀ CÔNG TÁC THIẾT BỊ ĐIỆN (không cột Thành tiền) */
export function exportYTePDF({
  tuNgay,
  denNgay,
  yTeWorkDays = [],
  yTeList = [],
  systemStatus = null,
  quanLyName = '',
  nguoiLap = '',
  nguoiLapRole = '',
}) {
  if (!yTeWorkDays || yTeWorkDays.length === 0) {
    alert('Chưa có ngày bán trú hoặc ngày chấm công Y tế & Thiết bị điện trong khoảng thời gian này!');
    return;
  }

  const tuDMY = formatDateDMY(tuNgay);
  const denDMY = formatDateDMY(denNgay);
  const [yStart, mStart] = String(tuNgay || '').split('-');
  const year = parseInt(yStart, 10) || new Date().getFullYear();
  const month = parseInt(mStart, 10) || (new Date().getMonth() + 1);
  const namHoc = month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
  const timeLabel = getYTeTimeRangeLabel(tuNgay, denNgay);
  const subtitle = `${timeLabel ? timeLabel + ' - ' : ''}Năm học ${namHoc} (Từ ngày ${tuDMY} đến ${denDMY})`;

  const schoolInfo = resolveSchoolInfo(systemStatus, { tu_ngay: tuNgay, den_ngay: denNgay });
  const managerName = schoolInfo.isNewPeriod ? schoolInfo.nguoiKy : (quanLyName || schoolInfo.nguoiKy);
  const todayStr = `TP Hồ Chí Minh, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`;

  const { theadHtml, tbodyHtml } = buildYTePdfTableMarkup({
    yTeWorkDays,
    yTeList,
  });

  const css = `*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Times New Roman',Times,serif;font-size:10.5pt;color:#000;padding:15px;}
.hdr-inner-an{margin-bottom:12px;}
h1{font-size:14pt;font-weight:bold;text-align:center;text-transform:uppercase;margin-bottom:4px;color:#000;}
.sub{font-size:10.5pt;text-align:center;font-style:italic;margin-bottom:12px;color:#333;}
.dt{width:100%;border-collapse:collapse;margin-bottom:14px;border:1px solid #000;font-size:9.5pt;}
.dt th,.dt td{border:1px solid #000;padding:4px 3px;text-align:center;vertical-align:middle;color:#000;}
.dt th{font-weight:bold;background:#ececec;}
.dt .name{text-align:left;padding-left:8px;white-space:nowrap;}
.dt th.name-hdr{text-align:left;padding-left:8px;}
.c{text-align:center}
.ft-wrap-an{width:100%;margin-top:18px;font-size:10.5pt;display:flex;justify-content:space-between;page-break-inside:avoid;break-inside:avoid;}
.ft-left-an,.ft-right-an{flex:1;text-align:center;}
.sig-space-an{height:55px;}
@page{size:A4 landscape;margin:8mm 10mm;}
@media print{body{padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}*{color:#000!important}.dt th{background:#ececec!important}}`;

  const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Bang_Cham_Cong_Cong_Tac_Y_Te_Va_Thiet_Bi_Dien_${formatDateFileTag(tuNgay)}_den_${formatDateFileTag(denNgay)}</title><style>${css}</style></head>
<body>
  <div class="hdr-inner-an">
    <table style="width:100%; border:none;">
      <tr>
        <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
          <div style="font-size:10pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO<br>THÀNH PHỐ HỒ CHÍ MINH</div>
          ${schoolInfo.tenTruongHeaderBlockHtml}
        </td>
        <td style="width:50%; text-align:center; vertical-align:top; border:none; padding:0;">
          <div style="font-size:10pt; font-weight:bold;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div style="font-size:10pt; font-weight:bold; text-decoration:underline;">Độc lập - Tự do - Hạnh phúc</div>
        </td>
      </tr>
    </table>
  </div>
  <h1>BẢNG CHẤM CÔNG CÔNG TÁC Y TẾ VÀ CÔNG TÁC THIẾT BỊ ĐIỆN${timeLabel ? ' - ' + timeLabel.toUpperCase() : ''}</h1>
  <div class="sub">${subtitle}</div>
  <table class="dt">
    <thead>${theadHtml}</thead>
    <tbody>${tbodyHtml}</tbody>
  </table>
  <div class="ft-wrap-an">
    <div class="ft-left-an">
      <div style="height:20px;"></div>
      <div style="font-weight:bold; margin-top:2px;">${nguoiLapRole || 'NGƯỜI LẬP BẢNG'}</div>
      <div style="font-style:italic; font-size:10pt;">(Ký, ghi rõ họ tên)</div>
      <div class="sig-space-an"></div>
      <div style="font-weight:bold; font-style:italic; font-size:11pt;">${nguoiLap || ''}</div>
    </div>
    <div class="ft-right-an">
      <div style="font-style:italic; height:20px; line-height:20px;">${todayStr}</div>
      <div style="font-weight:bold; margin-top:2px;">${schoolInfo.chucVuKyUpper}</div>
      <div style="font-style:italic; font-size:10pt;">(Ký, ghi rõ họ tên)</div>
      <div class="sig-space-an"></div>
      <div style="font-weight:bold; font-style:italic; font-size:11pt;">${managerName}</div>
    </div>
  </div>
  <script>window.onload=function(){setTimeout(window.print,400);}</script>
</body></html>`;

  const w = window.open('', '_blank');
  if (!w) {
    alert('Trình duyệt chặn popup!');
    return;
  }
  w.document.write(html);
  w.document.close();
}
