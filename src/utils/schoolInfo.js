export const DEFAULT_TRANSITION_DATE = '2026-12-01';
export const DEFAULT_NEW_SCHOOL_NAME = 'Trường THCS và THPT Lê Thị Hồng Gấm';
export const DEFAULT_NEW_TITLE = 'Phó Hiệu Trưởng';
export const DEFAULT_NEW_SIGNER = 'Huỳnh Đức Vịnh';
export const DEFAULT_OLD_SCHOOL_NAME = 'Trường THPT Lê Thị Hồng Gấm';
export const DEFAULT_OLD_TITLE = 'Giám Đốc';
export const DEFAULT_OLD_SIGNER = 'Vũ Quốc Phong';
export const DEFAULT_ADDRESS = '147 Pasteur, Phường Xuân Hòa, TP. Hồ Chí Minh';
export const DEFAULT_TAX_CODE = '0305777633';

export function getTodayIsoVN() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

/**
 * Chuẩn hóa ngày tham chiếu (YYYY-MM-DD | YYYY-MM | Date | { tu_ngay, den_ngay } | { nam, thang })
 */
export function normalizeRefDate(refDate) {
  if (!refDate) return getTodayIsoVN();
  if (typeof refDate === 'object' && !(refDate instanceof Date)) {
    if (refDate.nam && refDate.thang) {
      return `${refDate.nam}-${String(refDate.thang).padStart(2, '0')}-01`;
    }
    const pick = refDate.den_ngay || refDate.end || refDate.tu_ngay || refDate.start || refDate.ngay;
    return normalizeRefDate(pick);
  }
  if (refDate instanceof Date && !isNaN(refDate.getTime())) {
    const y = refDate.getFullYear();
    const m = String(refDate.getMonth() + 1).padStart(2, '0');
    const d = String(refDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(refDate).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
  // DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return getTodayIsoVN();
}

function formatOldSchoolName(raw) {
  const s = String(raw || '').trim();
  if (!s) return DEFAULT_OLD_SCHOOL_NAME;
  const upper = s.toUpperCase();
  if (upper.includes('TRƯỜNG') || upper.includes('TRUNG TÂM') || upper.includes('PHÂN HIỆU')) {
    return s;
  }
  if (upper.includes('THPT')) return `Trường ${s}`;
  return `Trường THPT ${s}`;
}

/**
 * Giải quyết tên trường, chức danh và người ký cho báo cáo/file xuất dựa trên mốc ngày áp dụng (mặc định 01/12/2026).
 * Kể từ ngày áp dụng trở đi (ngày xuất báo cáo hôm nay >= mốc áp dụng, hoặc kỳ báo cáo >= mốc áp dụng),
 * mọi báo cáo & file xuất mới đều tự động áp dụng tên trường mới và Phó Hiệu Trưởng mới.
 */
export function resolveSchoolInfo(heThong = null, refDate = null) {
  const cfg = heThong || {};
  const today = getTodayIsoVN();
  const cutoff = normalizeRefDate(cfg.ngay_ap_dung_ten_moi || DEFAULT_TRANSITION_DATE);
  const target = normalizeRefDate(refDate);
  const isNewPeriod = today >= cutoff || target >= cutoff;

  const diaChi = (cfg.dia_chi_truong && String(cfg.dia_chi_truong).trim()) || DEFAULT_ADDRESS;
  const maSoThue = (cfg.ma_so_thue && String(cfg.ma_so_thue).trim()) || DEFAULT_TAX_CODE;
  const namHoc = cfg.nam_hoc || '2026-2027';

  if (isNewPeriod) {
    const tenTruong = (cfg.ten_truong_moi && String(cfg.ten_truong_moi).trim()) || DEFAULT_NEW_SCHOOL_NAME;
    const chucVuKy = (cfg.chuc_vu_ky_moi && String(cfg.chuc_vu_ky_moi).trim()) || DEFAULT_NEW_TITLE;
    const nguoiKy = (cfg.nguoi_ky_moi && String(cfg.nguoi_ky_moi).trim()) || DEFAULT_NEW_SIGNER;

    return {
      isNewPeriod: true,
      cutoff,
      refDate: target,
      namHoc,
      soGD: 'SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH',
      tenTruong,
      tenTruongUpper: tenTruong.toUpperCase(),
      tenTruongShort: tenTruong.replace(/^Trường\s+/i, '').trim(),
      tenTruongHtml2Lines: 'Trường THCS và THPT<br><strong>Lê Thị Hồng Gấm</strong>',
      tenTruongHeaderBlockHtml: `<div style="font-size:10pt; font-weight:bold; text-transform:uppercase;"><span style="text-decoration:underline;">${tenTruong.toUpperCase()}</span></div>`,
      chucVuKy,
      chucVuKyUpper: chucVuKy.toUpperCase(),
      nguoiKy,
      diaChi,
      maSoThue,
    };
  }

  const tenTruongCu = formatOldSchoolName(cfg.ten_truong);
  const nguoiKyCu = (cfg.nguoi_phu_trach && String(cfg.nguoi_phu_trach).trim()) || DEFAULT_OLD_SIGNER;

  return {
    isNewPeriod: false,
    cutoff,
    refDate: target,
    namHoc,
    soGD: 'SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH',
    tenTruong: tenTruongCu,
    tenTruongUpper: tenTruongCu.toUpperCase(),
    tenTruongShort: 'Phân hiệu THPT Lê Thị Hồng Gấm',
    tenTruongHtml2Lines: 'Phân hiệu THPT<br><strong>Lê Thị Hồng Gấm</strong>',
    tenTruongHeaderBlockHtml: '<div style="font-size:10pt; font-weight:bold;">TRUNG TÂM GIÁO DỤC KỸ THUẬT<br>TỔNG HỢP VÀ HƯỚNG NGHIỆP<br><span style="text-decoration:underline;">LÊ THỊ HỒNG GẤM</span></div>',
    chucVuKy: DEFAULT_OLD_TITLE,
    chucVuKyUpper: DEFAULT_OLD_TITLE.toUpperCase(),
    nguoiKy: nguoiKyCu,
    diaChi,
    maSoThue,
  };
}
