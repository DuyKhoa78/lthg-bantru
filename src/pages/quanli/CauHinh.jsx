import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useAlert } from '../../hooks/useAlert.jsx';
import { cacheDelete } from '../../utils/cache';
import api from '../../services/api';
import '../../styles/admin.css';
import './CauHinh.css';

export default function CauHinh() {
  const { user, refreshSystemStatus } = useAuth();
  const { showAlert, AlertUI } = useAlert();
  const canEdit = user?.is_admin || user?.is_superuser;
  const isSuperAdmin = Boolean(user?.is_superuser || user?.role === 'super_admin');

  const [heThong, setHeThong] = useState({
    nam_hoc: '',
    nguoi_phu_trach: '',
    ten_truong: '',
    ma_bao_mat_gv: 'BT789',
    bao_tri: false,
    thong_bao_bao_tri: '',
    thoi_gian_bao_tri: '',
    tien_an: 35000,
    phu_cap_truc_tbi: 100000,
    phu_cap_gs_ban_tru: 250000,
    phu_cap_gs_an: 100000,
    phu_cap_y_te: 70000,
    gio_bat_dau_an: '10:55',
    gio_ket_thuc_an: '11:30',
    gio_bat_dau_ngu: '11:20',
    gio_ket_thuc_ngu: '12:00',
  });
  const [managers, setManagers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get('/api/cauhinh/'),
      api.get('/api/nguoidung/quanly/').catch(() => ({ data: { ok: false } }))
    ])
      .then(([resCauHinh, resUsers]) => {
        if (resCauHinh.data?.ok) {
          const { he_thong } = resCauHinh.data;
          if (he_thong) setHeThong({
            nam_hoc:           (he_thong.nam_hoc && he_thong.nam_hoc !== '2025-2026') ? he_thong.nam_hoc : '2026-2027',
            nguoi_phu_trach:   he_thong.nguoi_phu_trach   || '',
            ten_truong:        he_thong.ten_truong         || '',
            ma_bao_mat_gv:     he_thong.ma_bao_mat_gv      || 'BT789',
            bao_tri:           Boolean(he_thong.bao_tri),
            thong_bao_bao_tri: he_thong.thong_bao_bao_tri  || 'Hệ thống Quản lý Bán trú đang được bảo trì và nâng cấp định kỳ. Quý Thầy Cô vui lòng quay lại sau ít phút!',
            thoi_gian_bao_tri: he_thong.thoi_gian_bao_tri  || 'Dự kiến hoàn tất trong 15-30 phút',
            tien_an:           he_thong.tien_an !== undefined ? parseInt(he_thong.tien_an) : 35000,
            phu_cap_truc_tbi:  he_thong.phu_cap_truc_tbi !== undefined ? parseInt(he_thong.phu_cap_truc_tbi) : 100000,
            phu_cap_gs_ban_tru: he_thong.phu_cap_gs_ban_tru !== undefined ? parseInt(he_thong.phu_cap_gs_ban_tru) : 250000,
            phu_cap_gs_an:     he_thong.phu_cap_gs_an !== undefined ? parseInt(he_thong.phu_cap_gs_an) : 100000,
            phu_cap_y_te:      he_thong.phu_cap_y_te !== undefined ? parseInt(he_thong.phu_cap_y_te) : 70000,
            gio_bat_dau_an:    he_thong.gio_bat_dau_an    || '10:55',
            gio_ket_thuc_an:   he_thong.gio_ket_thuc_an   || '11:30',
            gio_bat_dau_ngu:   he_thong.gio_bat_dau_ngu   || '11:20',
            gio_ket_thuc_ngu:  he_thong.gio_ket_thuc_ngu  || '12:00',
          });
        }
        if (resUsers.data?.ok) {
          setManagers(resUsers.data.users || []);
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    if (isSuperAdmin) {
      if ((heThong.gio_bat_dau_an || '10:55') >= (heThong.gio_ket_thuc_an || '11:30')) {
        return showAlert('Giờ mở điểm danh Ca Ăn phải nhỏ hơn giờ đóng!', 'warning');
      }
      if ((heThong.gio_bat_dau_ngu || '11:20') >= (heThong.gio_ket_thuc_ngu || '12:00')) {
        return showAlert('Giờ mở điểm danh Ca Ngủ phải nhỏ hơn giờ đóng!', 'warning');
      }
    }
    setSaving(true);
    try {
      const payloadHeThong = { ...heThong };
      if (!isSuperAdmin) {
        delete payloadHeThong.bao_tri;
        delete payloadHeThong.thong_bao_bao_tri;
        delete payloadHeThong.thoi_gian_bao_tri;
        delete payloadHeThong.gio_bat_dau_an;
        delete payloadHeThong.gio_ket_thuc_an;
        delete payloadHeThong.gio_bat_dau_ngu;
        delete payloadHeThong.gio_ket_thuc_ngu;
      }
      await api.post('/api/hethong/save/', payloadHeThong);
      cacheDelete('cache_cauhinh');
      if (refreshSystemStatus) await refreshSystemStatus();
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      showAlert(err.response?.data?.error || 'Lưu thất bại');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMaintenance = async (newStatus) => {
    setSaving(true);
    try {
      const payload = {
        ...heThong,
        bao_tri: newStatus,
      };
      await api.post('/api/hethong/save/', payload);
      setHeThong(prev => ({ ...prev, bao_tri: newStatus }));
      if (refreshSystemStatus) await refreshSystemStatus();
      showAlert(
        newStatus
          ? 'ĐÃ BẬT CHẾ ĐỘ BẢO TRÌ THÀNH CÔNG! Chỉ tài khoản Super Admin mới có thể truy cập hệ thống lúc này.'
          : 'ĐÃ TẮT CHẾ ĐỘ BẢO TRÌ THÀNH CÔNG! Hệ thống đã mở lại hoạt động bình thường.',
        'success'
      );
    } catch (err) {
      showAlert(err.response?.data?.error || 'Lỗi khi cập nhật trạng thái bảo trì', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div style={{ padding: 60, textAlign: 'center' }}><i className="fas fa-spinner fa-spin" style={{ fontSize: '2rem', color: 'var(--primary)' }}></i></div>;

  return (
    <>
      <div className="page-header">
        <div className="page-header-left">
          <div className="breadcrumb"><Link to="/">Dashboard</Link><span className="breadcrumb-sep"><i className="fas fa-chevron-right"></i></span><span>Thiết lập</span></div>
          <h2><i className="fas fa-sliders-h" style={{ color: 'var(--primary)' }}></i> Thiết lập Hệ thống</h2>
          <p>Cấu hình thông tin chung, năm học, Giám đốc và đơn giá bán trú.</p>
        </div>
        {canEdit && (
          <div className="page-header-actions">
            <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
              <i className={`fas ${saved ? 'fa-check' : saving ? 'fa-spinner fa-spin' : 'fa-save'}`}></i>
              {saved ? 'Đã lưu!' : saving ? 'Đang lưu...' : 'Lưu cấu hình'}
            </button>
          </div>
        )}
      </div>

      <div className="cauhinh-grid">
        {/* Thông tin trường */}
        <div className="cauhinh-section">
          <div className="cauhinh-section-header"><i className="fas fa-school"></i> Thông tin Trường</div>
          <div className="cauhinh-section-body">
            <div className="form-group">
              <label className="form-label">Tên trường</label>
              <input className="form-control" value={heThong.ten_truong} disabled={!canEdit} onChange={(e) => setHeThong({ ...heThong, ten_truong: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Năm học</label>
              <select className="form-control" value={heThong.nam_hoc || '2026-2027'} disabled={!canEdit} onChange={(e) => setHeThong({ ...heThong, nam_hoc: e.target.value })}>
                {Array.from({ length: 10 }, (_, i) => {
                  const y = 2026 + i;
                  return `${y}-${y + 1}`;
                }).map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Giám Đốc</label>
              <select className="form-control" value={heThong.nguoi_phu_trach} disabled={!canEdit} onChange={(e) => setHeThong({ ...heThong, nguoi_phu_trach: e.target.value })}>
                <option value="">-- Chọn Giám đốc --</option>
                {managers.map(m => (
                  <option key={m.id} value={m.fullname}>{m.fullname}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Cấu hình tiền ăn học sinh */}
        <div className="cauhinh-section">
          <div className="cauhinh-section-header"><i className="fas fa-utensils"></i> Tiền ăn Học sinh</div>
          <div className="cauhinh-section-body">
            <div className="form-group" style={{ background: '#f0fdf4', padding: '12px 14px', borderRadius: 8, border: '1.5px solid #86efac' }}>
              <label className="form-label" style={{ fontWeight: 700, color: '#15803d', display: 'flex', alignItems: 'center', gap: 6 }}>
                <i className="fas fa-utensils" style={{ color: '#16a34a' }}></i> Tiền ăn Học sinh (VNĐ/ngày)
              </label>
              <input
                type="text"
                className="form-control"
                style={{ fontWeight: 700, fontSize: '1.1rem', color: '#166534', background: '#fff', borderColor: '#86efac' }}
                value={heThong.tien_an ? Number(heThong.tien_an).toLocaleString('vi-VN') : ''}
                disabled={!canEdit}
                onChange={(e) => setHeThong({ ...heThong, tien_an: parseInt(e.target.value.replace(/\D/g, '')) || 0 })}
                placeholder="VD: 35.000"
              />
              <small style={{ color: '#15803d', display: 'block', marginTop: 6, lineHeight: 1.4 }}>
                <i className="fas fa-info-circle"></i> Giá tiền ăn áp dụng tính thanh toán bán trú theo chu kỳ: <strong>Thành tiền = (Tổng số buổi - Phép) × Tiền ăn</strong>.
              </small>
            </div>
          </div>
        </div>

        {/* Cấu hình Mã bảo mật Báo cáo trực GV */}
        <div className="cauhinh-section">
          <div className="cauhinh-section-header">
            <i className="fas fa-shield-alt" style={{ color: '#10b981' }}></i> Xác thực Báo cáo Trực GV (Google Form)
          </div>
          <div className="cauhinh-section-body">
            <div className="form-group">
              <label className="form-label">
                Mã bảo mật ca trực (Đúng 5 ký tự)
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  maxLength={5}
                  className="form-control"
                  style={{
                    fontWeight: 700,
                    letterSpacing: '3px',
                    fontSize: '1.15rem',
                    textTransform: 'uppercase',
                    maxWidth: 180,
                    color: '#047857',
                    background: '#f0fdf4',
                    borderColor: '#a7f3d0'
                  }}
                  value={heThong.ma_bao_mat_gv || ''}
                  disabled={!canEdit}
                  onChange={(e) => setHeThong({ ...heThong, ma_bao_mat_gv: e.target.value.toUpperCase().slice(0, 5) })}
                  placeholder="BT789"
                />
                {canEdit && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    title="Tạo mã 5 ký tự ngẫu nhiên"
                    onClick={() => {
                      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                      let res = 'BT';
                      for (let i = 0; i < 3; i++) {
                        res += chars.charAt(Math.floor(Math.random() * chars.length));
                      }
                      setHeThong({ ...heThong, ma_bao_mat_gv: res });
                    }}
                  >
                    <i className="fas fa-dice"></i> Đổi mã ngẫu nhiên
                  </button>
                )}
              </div>
              <small style={{ display: 'block', marginTop: 8, color: '#64748b', lineHeight: 1.5 }}>
                <i className="fas fa-info-circle" style={{ color: '#0284c7' }}></i> <strong>Chống học sinh giả mạo:</strong> Mã bí mật 5 ký tự này chỉ cung cấp nội bộ cho các Giáo viên trực ca điền vào Google Form. Nếu học sinh gửi form mà không biết mã hoặc nhập sai, hệ thống sẽ tự động gắn cờ cảnh báo <em>⚠️ Sai mã</em> trên bảng duyệt.
              </small>
            </div>
          </div>
        </div>

        {/* Thiết lập Khung Giờ Điểm Danh Ăn & Ngủ - Dành riêng cho Super Admin */}
        {isSuperAdmin && (
          <div className="cauhinh-section" style={{ border: '1.5px solid #c7d2fe', boxShadow: '0 4px 14px rgba(99, 102, 241, 0.08)' }}>
            <div className="cauhinh-section-header" style={{ background: '#eef2ff', color: '#3730a3' }}>
              <i className="fas fa-clock" style={{ color: '#4f46e5' }}></i>
              <span>Thiết lập Giờ Điểm Danh Ăn & Ngủ (Super Admin)</span>
              <span style={{
                marginLeft: 'auto',
                background: '#e0e7ff',
                color: '#3730a3',
                border: '1px solid #a5b4fc',
                padding: '2px 8px',
                borderRadius: 4,
                fontSize: '.74rem',
                fontWeight: 700
              }}>
                Ăn: {heThong.gio_bat_dau_an}–{heThong.gio_ket_thuc_an} • Ngủ: {heThong.gio_bat_dau_ngu}–{heThong.gio_ket_thuc_ngu}
              </span>
            </div>
            <div className="cauhinh-section-body">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                {/* Khung giờ Ca Ăn */}
                <div style={{ background: '#fff7ed', border: '1.5px solid #fed7aa', borderRadius: 10, padding: '12px 14px' }}>
                  <div style={{ fontWeight: 700, color: '#c2410c', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6, fontSize: '.95rem' }}>
                    <i className="fas fa-utensils" style={{ color: '#ea580c' }}></i>
                    <span>Ca Ăn Trưa ({heThong.gio_bat_dau_an} – {heThong.gio_ket_thuc_an})</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <label className="form-label" style={{ fontSize: '.8rem', color: '#9a3412', marginBottom: 4 }}>Giờ mở điểm danh</label>
                      <input
                        type="time"
                        className="form-control"
                        style={{ fontWeight: 700, fontSize: '1rem', color: '#9a3412', background: '#fff', borderColor: '#fdba74' }}
                        value={heThong.gio_bat_dau_an || '10:55'}
                        onChange={(e) => setHeThong({ ...heThong, gio_bat_dau_an: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '.8rem', color: '#9a3412', marginBottom: 4 }}>Giờ đóng / khóa sổ</label>
                      <input
                        type="time"
                        className="form-control"
                        style={{ fontWeight: 700, fontSize: '1rem', color: '#9a3412', background: '#fff', borderColor: '#fdba74' }}
                        value={heThong.gio_ket_thuc_an || '11:30'}
                        onChange={(e) => setHeThong({ ...heThong, gio_ket_thuc_an: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                {/* Khung giờ Ca Ngủ */}
                <div style={{ background: '#eef2ff', border: '1.5px solid #c7d2fe', borderRadius: 10, padding: '12px 14px' }}>
                  <div style={{ fontWeight: 700, color: '#3730a3', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6, fontSize: '.95rem' }}>
                    <i className="fas fa-bed" style={{ color: '#4f46e5' }}></i>
                    <span>Ca Ngủ Trưa ({heThong.gio_bat_dau_ngu} – {heThong.gio_ket_thuc_ngu})</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <label className="form-label" style={{ fontSize: '.8rem', color: '#312e81', marginBottom: 4 }}>Giờ mở điểm danh</label>
                      <input
                        type="time"
                        className="form-control"
                        style={{ fontWeight: 700, fontSize: '1rem', color: '#312e81', background: '#fff', borderColor: '#a5b4fc' }}
                        value={heThong.gio_bat_dau_ngu || '11:20'}
                        onChange={(e) => setHeThong({ ...heThong, gio_bat_dau_ngu: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '.8rem', color: '#312e81', marginBottom: 4 }}>Giờ đóng / khóa sổ</label>
                      <input
                        type="time"
                        className="form-control"
                        style={{ fontWeight: 700, fontSize: '1rem', color: '#312e81', background: '#fff', borderColor: '#a5b4fc' }}
                        value={heThong.gio_ket_thuc_ngu || '12:00'}
                        onChange={(e) => setHeThong({ ...heThong, gio_ket_thuc_ngu: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: '.82rem', padding: '6px 12px' }}
                    onClick={() => setHeThong(prev => ({
                      ...prev,
                      gio_bat_dau_an: '10:55',
                      gio_ket_thuc_an: '11:30',
                      gio_bat_dau_ngu: '11:20',
                      gio_ket_thuc_ngu: '12:00',
                    }))}
                    title="Đặt lại khung giờ mặc định chuẩn của trường"
                  >
                    <i className="fas fa-undo"></i> Mặc định chuẩn (Ăn 10:55–11:30 • Ngủ 11:20–12:00)
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: '.82rem', padding: '6px 12px', color: '#4f46e5', borderColor: '#a5b4fc', background: '#f5f3ff' }}
                    onClick={() => {
                      const now = new Date();
                      const startD = new Date(now.getTime() - 5 * 60000);
                      const endD = new Date(now.getTime() + 55 * 60000);
                      const fmt = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                      const sStr = fmt(startD);
                      const eStr = fmt(endD);
                      setHeThong(prev => ({
                        ...prev,
                        gio_bat_dau_an: sStr,
                        gio_ket_thuc_an: eStr,
                        gio_bat_dau_ngu: sStr,
                        gio_ket_thuc_ngu: eStr,
                      }));
                    }}
                    title="Điền nhanh khung giờ mở ngay lúc này trong 60 phút để kiểm thử hoặc cho GV điểm danh bù"
                  >
                    <i className="fas fa-bolt"></i> Mở ngay bây giờ (60 phút)
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSave}
                  disabled={saving}
                  style={{ background: '#4f46e5', borderColor: '#4f46e5', fontWeight: 700, padding: '7px 16px', borderRadius: 8, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <i className={`fas ${saved ? 'fa-check' : saving ? 'fa-spinner fa-spin' : 'fa-save'}`}></i>
                  {saved ? 'Đã lưu khung giờ!' : 'Áp dụng khung giờ'}
                </button>
              </div>

              <small style={{ display: 'block', marginTop: 10, color: '#64748b', lineHeight: 1.5 }}>
                <i className="fas fa-info-circle" style={{ color: '#4f46e5' }}></i> Khung giờ này áp dụng tức thì cho cổng điểm danh của Giáo viên (mở quét QR, lưu điểm danh, chốt sổ và tự động khóa sổ khi hết giờ).
              </small>
            </div>
          </div>
        )}

        {/* Chế độ bảo trì hệ thống - Chỉ Super Admin mới thấy và thao tác */}
        {isSuperAdmin && (
          <div className="cauhinh-section" style={{
            border: heThong.bao_tri ? '2px solid #f59e0b' : '1px solid var(--border)',
            boxShadow: heThong.bao_tri ? '0 0 16px rgba(245, 158, 11, 0.25)' : undefined,
          }}>
            <div className="cauhinh-section-header" style={{
              background: heThong.bao_tri ? '#fffbeb' : undefined,
              color: heThong.bao_tri ? '#b45309' : undefined,
            }}>
              <i className="fas fa-tools" style={{ color: '#f59e0b' }}></i>
              <span>Chế độ Bảo trì Hệ thống (Maintenance Mode)</span>
              {heThong.bao_tri ? (
                <span style={{
                  marginLeft: 'auto',
                  background: '#fef3c7',
                  color: '#b45309',
                  border: '1px solid #fcd34d',
                  padding: '2px 8px',
                  borderRadius: 4,
                  fontSize: '.75rem',
                  fontWeight: 700
                }}>
                  ĐANG BẬT
                </span>
              ) : (
                <span style={{
                  marginLeft: 'auto',
                  background: '#f1f5f9',
                  color: '#64748b',
                  padding: '2px 8px',
                  borderRadius: 4,
                  fontSize: '.75rem',
                  fontWeight: 600
                }}>
                  Đang tắt
                </span>
              )}
            </div>
            <div className="cauhinh-section-body">
              <div className="form-group">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <label style={{ cursor: canEdit ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={heThong.bao_tri}
                        disabled={!canEdit || saving}
                        onChange={(e) => handleToggleMaintenance(e.target.checked)}
                        style={{ width: 20, height: 20, accentColor: '#f59e0b', cursor: 'pointer' }}
                      />
                      <strong style={{ color: heThong.bao_tri ? '#b45309' : '#15803d', fontSize: '1rem' }}>
                        {heThong.bao_tri ? 'CHẾ ĐỘ BẢO TRÌ ĐANG BẬT (Khóa truy cập)' : 'CHẾ ĐỘ BẢO TRÌ ĐANG TẮT (Bình thường)'}
                      </strong>
                    </label>
                  </div>
                  <div>
                    {heThong.bao_tri ? (
                      <button
                        type="button"
                        onClick={() => handleToggleMaintenance(false)}
                        disabled={saving}
                        style={{
                          background: '#16a34a',
                          color: '#ffffff',
                          fontWeight: 700,
                          padding: '8px 18px',
                          borderRadius: 8,
                          border: 'none',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          boxShadow: '0 2px 6px rgba(22, 163, 74, 0.3)',
                          fontSize: '.88rem'
                        }}
                      >
                        <i className="fas fa-check-circle"></i> TẮT BẢO TRÌ (MỞ LẠI HỆ THỐNG)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleMaintenance(true)}
                        disabled={saving}
                        style={{
                          background: '#d97706',
                          color: '#ffffff',
                          fontWeight: 700,
                          padding: '8px 18px',
                          borderRadius: 8,
                          border: 'none',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          boxShadow: '0 2px 6px rgba(217, 119, 6, 0.3)',
                          fontSize: '.88rem'
                        }}
                      >
                        <i className="fas fa-tools"></i> BẬT BẢO TRÌ NGAY
                      </button>
                    )}
                  </div>
                </div>
                <p style={{ fontSize: '.84rem', color: '#64748b', marginTop: 8, lineHeight: 1.5 }}>
                  Khi bật, toàn bộ người dùng khác (kể cả admin thường, quản lý, học vụ, giáo viên) khi vào web sẽ thấy màn hình <strong>"Hệ thống đang bảo trì vui lòng quay lại sau"</strong>. Chỉ duy nhất tài khoản <strong>Super Admin</strong> mới có thể đăng nhập để kiểm tra và cấu hình.
                </p>
              </div>

              {heThong.bao_tri && (
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px dashed #e2e8f0' }}>
                  <div className="form-group">
                    <label className="form-label">Nội dung thông báo bảo trì gửi người dùng</label>
                    <textarea
                      className="form-control"
                      rows={3}
                      disabled={!canEdit}
                      value={heThong.thong_bao_bao_tri}
                      onChange={(e) => setHeThong({ ...heThong, thong_bao_bao_tri: e.target.value })}
                      placeholder="Nhập lời nhắn gửi đến Thầy Cô và cán bộ quản lý..."
                    />
                  </div>
                  <div className="form-group" style={{ marginTop: 12 }}>
                    <label className="form-label">Thời gian dự kiến hoàn tất</label>
                    <input
                      type="text"
                      className="form-control"
                      disabled={!canEdit}
                      value={heThong.thoi_gian_bao_tri}
                      onChange={(e) => setHeThong({ ...heThong, thoi_gian_bao_tri: e.target.value })}
                      placeholder="VD: 15-30 phút, hoặc Đến 15h00 ngày hôm nay"
                    />
                  </div>
                  <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleSave}
                      disabled={saving}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, padding: '7px 16px', borderRadius: 8 }}
                    >
                      <i className={`fas ${saved ? 'fa-check' : saving ? 'fa-spinner fa-spin' : 'fa-save'}`}></i>
                      {saved ? 'Đã lưu thông báo!' : 'Lưu nội dung thông báo bảo trì'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {!canEdit && (
        <div className="info-banner" style={{ marginTop: 16 }}>
          <i className="fas fa-lock"></i> Bạn không có quyền chỉnh sửa cấu hình hệ thống.
        </div>
      )}
      {AlertUI}
    </>
  );
}

