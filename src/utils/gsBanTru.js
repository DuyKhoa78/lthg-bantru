/**
 * Quy tắc tính công Trực Giám sát Bán trú (ĐG mặc định 250.000đ/ngày):
 *  - Vũ Quốc Phong : Thứ 2 (dow = 1), Thứ 3 (dow = 2)
 *  - Huỳnh Đức Vịnh: Thứ 4 (dow = 3), Thứ 5 (dow = 4)
 */

export const DEFAULT_DON_GIA_GS_BAN_TRU = 250000;

export function getDayOfWeekFromYMD(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return -1;
  const parts = dateStr.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return -1;
  const [y, m, d] = parts;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function computeGsBanTruFromDates(dateStrings, donGia = DEFAULT_DON_GIA_GS_BAN_TRU) {
  const uniqueDates = Array.from(
    new Set((dateStrings || []).filter((d) => typeof d === 'string' && d.length >= 10))
  ).sort();

  const phongDates = [];
  const vinhDates = [];

  uniqueDates.forEach((dateStr) => {
    const dow = getDayOfWeekFromYMD(dateStr);
    if (dow === 1 || dow === 2) {
      phongDates.push(dateStr);
    } else if (dow === 3 || dow === 4) {
      vinhDates.push(dateStr);
    }
  });

  const unitPrice = Number(donGia) > 0 ? Number(donGia) : DEFAULT_DON_GIA_GS_BAN_TRU;
  const rows = [
    {
      id: 'gs_vu_quoc_phong',
      ho_ten: 'Vũ Quốc Phong',
      ho_ten_hien_thi: 'Vũ Quốc Phong (Thứ 2, 3)',
      lich_truc: 'Thứ 2, 3',
      ngay_gs: phongDates,
      so_ca: phongDates.length,
      thanh_tien: phongDates.length * unitPrice,
    },
    {
      id: 'gs_huynh_duc_vinh',
      ho_ten: 'Huỳnh Đức Vịnh',
      ho_ten_hien_thi: 'Huỳnh Đức Vịnh (Thứ 4, 5)',
      lich_truc: 'Thứ 4, 5',
      ngay_gs: vinhDates,
      so_ca: vinhDates.length,
      thanh_tien: vinhDates.length * unitPrice,
    },
  ];

  return {
    donGia: unitPrice,
    phongDates,
    vinhDates,
    soNgayGsPhong: phongDates.length,
    soNgayGsVinh: vinhDates.length,
    tienGsPhong: phongDates.length * unitPrice,
    tienGsVinh: vinhDates.length * unitPrice,
    totalDays: phongDates.length + vinhDates.length,
    totalMoney: (phongDates.length + vinhDates.length) * unitPrice,
    rows,
  };
}
