export const removeAccents = (str) => {
  return str ? str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D") : "";
};

export const toSafeAsciiFilename = (str) => {
  if (!str) return "Tai_Lieu_Ban_Tru";
  return removeAccents(String(str))
    .replace(/\//g, "-")
    .replace(/[\\:*?"<>|–—()[\]{}%]+/g, " ")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/_*-_*/g, "-")
    .replace(/_{2,}/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "");
};

export const formatDateFileTag = (dateStr) => {
  if (!dateStr) return "";
  const clean = String(dateStr).split("T")[0];
  const parts = clean.split("-");
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return toSafeAsciiFilename(clean);
};

export const formatDateDMY = (dateStr) => {
  if (!dateStr) return '';
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
};

export const getSortNames = (fullName) => {
  if (!fullName) return { first: '', middle: '', last: '' };
  const cleanName = fullName.replace(/\s*\(.*?\)\s*/g, '').trim();
  const parts = cleanName.split(/\s+/);
  const first = parts.pop() || '';
  const last = parts.length > 0 ? parts[0] : '';
  const middle = parts.slice(1).join(' ');
  return { first, middle, last };
};

export const formatLopList = (lopList) => {
  if (!lopList || lopList.length === 0) return '';
  if (lopList.length <= 6) return lopList.join(', ');
  
  const khoiMap = {};
  lopList.forEach(lop => {
      const match = lop.match(/^(\d+)/);
      const khoi = match ? match[1] : 'Khác';
      if (!khoiMap[khoi]) khoiMap[khoi] = [];
      khoiMap[khoi].push(lop);
  });

  const parts = Object.keys(khoiMap).sort((a, b) => {
      const numA = parseInt(a);
      const numB = parseInt(b);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.localeCompare(b);
  }).map(k => {
      const list = khoiMap[k];
      if (list.length > 3) {
          return `Khối ${k} (${list.length} lớp)`;
      }
      return list.join(', ');
  });
  
  return parts.join(' | ');
};

// ── Cấu hình & Helper sắp xếp học sinh phòng ăn Sảnh / HT.A ───────────────
export const isHTARoom = (roomCode) => {
  if (!roomCode) return false;
  const clean = String(roomCode).replace(/[.\s_-]/g, '').toUpperCase();
  return clean === 'HTA' || clean === 'SANH' || clean === 'SANHAN' || clean.startsWith('SANH');
};

// Nhóm danh sách lớp theo yêu cầu:
// Danh sách 1: 10A10, 12A2, 12A5, 12A7
// Danh sách 2: 10A9, 12A4, 12A9, 12A10
// Danh sách 3: 11A9, 12A1, 12A3, 12A6, 12A8
export const HTA_DS_CONFIG = [
  { ds: 1, classes: ['10A10', '12A2', '12A5', '12A7'] },
  { ds: 2, classes: ['10A9', '12A4', '12A9', '12A10'] },
  { ds: 3, classes: ['11A9', '12A1', '12A3', '12A6', '12A8'] },
];

export const normalizeClassName = (cls) => {
  return String(cls || '').trim().toUpperCase().replace(/\s+/g, '');
};

const HTA_CLASS_ORDER_MAP = (() => {
  const map = {};
  let idx = 0;
  HTA_DS_CONFIG.forEach(group => {
    group.classes.forEach(c => {
      map[normalizeClassName(c)] = idx++;
    });
  });
  return map;
})();

export const getHTAClassOrder = (cls) => {
  const key = normalizeClassName(cls);
  return HTA_CLASS_ORDER_MAP[key] !== undefined ? HTA_CLASS_ORDER_MAP[key] : 999;
};

export const getHTAGroupNumber = (cls) => {
  const key = normalizeClassName(cls);
  // 1. Khớp chính xác theo 13 lớp quy định
  for (const group of HTA_DS_CONFIG) {
    if (group.classes.some(c => normalizeClassName(c) === key)) {
      return group.ds;
    }
  }
  // 2. Học sinh lẻ/lớp mới được add linh hoạt vào phòng Sảnh / HT.A:
  // - Khối 11: Xếp vào DS3 (vì DS3 có 11A9)
  if (key.startsWith('11')) return 3;
  // - Khối 10: 10A10 ở DS1, 10A9 ở DS2
  if (key.startsWith('10')) {
    const numMatch = key.match(/\d+A?(\d+)/i);
    const num = numMatch ? parseInt(numMatch[1], 10) : 0;
    return (num >= 10 || num % 2 === 0) ? 1 : 2;
  }
  // - Khối 12:
  // DS1: 12A2, 12A5, 12A7
  // DS2: 12A4, 12A9, 12A10
  // DS3: 12A1, 12A3, 12A6, 12A8
  if (key.startsWith('12')) {
    const numMatch = key.match(/\d+A?(\d+)/i);
    const num = numMatch ? parseInt(numMatch[1], 10) : 0;
    if ([2, 5, 7].includes(num)) return 1;
    if ([4, 9, 10].includes(num)) return 2;
    if ([1, 3, 6, 8].includes(num)) return 3;
    return 1;
  }
  // Mặc định các trường hợp khác vào DS1
  return 1;
};

// Sắp xếp danh sách học sinh: Nếu là phòng HT.A thì sắp xếp theo 3 nhóm (DS1 -> DS2 -> DS3), trong mỗi nhóm sort thuần theo Mã số bán trú (MSBT)
// Các phòng khác sắp xếp theo MSBT
export const sortStudentsForRoom = (students, roomCode) => {
  if (!students || students.length === 0) return [];
  if (isHTARoom(roomCode)) {
    return [...students].sort((a, b) => {
      const gA = getHTAGroupNumber(a.lop);
      const gB = getHTAGroupNumber(b.lop);
      if (gA !== gB) return gA - gB;
      return Number(a.id) - Number(b.id);
    });
  }
  return [...students].sort((a, b) => Number(a.id) - Number(b.id));
};

// Chia danh sách học sinh theo GV / tờ in:
// Đối với phòng HT.A: chia chính xác theo 3 tờ tương ứng với DS1, DS2, DS3; trong mỗi tờ sort theo Mã bán trú
// Đối với phòng khác: chia đều theo số lượng giáo viên điểm danh
export const splitStudentsByTeachers = (students, numTeachers, roomCode) => {
  if (!students || students.length === 0) return [];
  if (isHTARoom(roomCode)) {
    const g1 = [], g2 = [], g3 = [];
    students.forEach(s => {
      const g = getHTAGroupNumber(s.lop);
      if (g === 1) g1.push(s);
      else if (g === 2) g2.push(s);
      else g3.push(s);
    });
    const sortById = (a, b) => Number(a.id) - Number(b.id);
    g1.sort(sortById);
    g2.sort(sortById);
    g3.sort(sortById);
    const groups = [g1, g2, g3].filter(g => g.length > 0);
    if (groups.length > 0) return groups;
  }

  if (!numTeachers || numTeachers <= 1) return [students];
  const sorted = [...students].sort((a, b) => Number(a.id) - Number(b.id));
  const total = sorted.length;
  const groups = [];
  let start = 0;
  for (let i = 0; i < numTeachers; i++) {
    const count = Math.floor(total / numTeachers) + (i < (total % numTeachers) ? 1 : 0);
    if (count > 0) {
      groups.push(sorted.slice(start, start + count));
      start += count;
    }
  }
  return groups.filter(g => g.length > 0);
};
export const escapeHtml = (str) => {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

export const docSoThanhChu = (soTien) => {
  if (!soTien || isNaN(soTien) || Number(soTien) <= 0) return 'Không đồng';
  const chuSo = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const doc3So = (baso, showKhong = false) => {
    let tram = Math.floor(baso / 100);
    let chuc = Math.floor((baso % 100) / 10);
    let donvi = baso % 10;
    let res = '';
    if (tram > 0 || showKhong) {
      res += chuSo[tram] + ' trăm ';
    }
    if (chuc > 1) {
      res += chuSo[chuc] + ' mươi ';
      if (donvi === 1) res += 'mốt ';
      else if (donvi === 5) res += 'lăm ';
      else if (donvi > 0) res += chuSo[donvi] + ' ';
    } else if (chuc === 1) {
      res += 'mười ';
      if (donvi === 5) res += 'lăm ';
      else if (donvi > 0) res += chuSo[donvi] + ' ';
    } else if (tram > 0 && donvi > 0) {
      res += 'lẻ ' + chuSo[donvi] + ' ';
    } else if (donvi > 0) {
      res += chuSo[donvi] + ' ';
    }
    return res.trim();
  };

  const donViLop = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];
  let s = Math.round(Number(soTien)).toString();
  let groups = [];
  while (s.length > 0) {
    groups.unshift(s.slice(-3));
    s = s.slice(0, -3);
  }

  let str = '';
  for (let i = 0; i < groups.length; i++) {
    let num = parseInt(groups[i], 10);
    let lop = donViLop[groups.length - 1 - i];
    if (num > 0) {
      let doc = doc3So(num, i > 0);
      str += doc + ' ' + (lop ? lop + ' ' : '');
    }
  }
  str = str.trim() + ' đồng.';
  str = str.replace(/\s+/g, ' ');
  return str.charAt(0).toUpperCase() + str.slice(1);
};

// Định dạng tiền tệ VNĐ (ví dụ: 180.000 đ, 0 đ)
export const formatVND = (val) => {
  if (val === null || val === undefined || val === '') return '0 đ';
  const num = Math.round(Number(val));
  if (isNaN(num)) return '0 đ';
  return num.toLocaleString('vi-VN') + ' đ';
};

// Định dạng đơn giá trong cấu hình kế toán: nếu > 0 hiển thị '180.000 đ', nếu 0 hoặc rỗng hiển thị trống
export const formatDonGia = (val) => {
  if (val === null || val === undefined || val === '' || val === '-' || val === '—') return '';
  const num = Math.round(Number(val));
  if (isNaN(num) || num === 0) return '';
  return num.toLocaleString('vi-VN') + ' đ';
};

// Định dạng số tiền trong bảng dữ liệu: nếu > 0 hiển thị '180.000', nếu 0 hoặc rỗng hiển thị trống
export const formatTien = (val) => {
  if (val === null || val === undefined || val === '' || val === '-' || val === '—') return '';
  const num = Math.round(Number(val));
  if (isNaN(num) || num === 0) return '';
  return num.toLocaleString('vi-VN');
};


