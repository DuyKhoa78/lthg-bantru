import { useState, useEffect, useRef, useCallback } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import './QRScannerModal.css';

let sharedAudioCtx = null;

function playChime(type = 'success') {
    try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
            sharedAudioCtx = new AudioContextClass();
        }
        if (sharedAudioCtx.state === 'suspended') {
            sharedAudioCtx.resume();
        }
        const ctx = sharedAudioCtx;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);

        if (type === 'success') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
            osc.frequency.setValueAtTime(1318.5, ctx.currentTime + 0.045);
            gain.gain.setValueAtTime(0.26, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
            osc.start();
            osc.stop(ctx.currentTime + 0.21);
        } else if (type === 'info') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(784, ctx.currentTime);
            gain.gain.setValueAtTime(0.2, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
            osc.start();
            osc.stop(ctx.currentTime + 0.17);
        } else {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(260, ctx.currentTime);
            osc.frequency.setValueAtTime(180, ctx.currentTime + 0.08);
            gain.gain.setValueAtTime(0.22, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.26);
            osc.start();
            osc.stop(ctx.currentTime + 0.27);
        }
    } catch {
        // ignore audio errors
    }
}

const isMobileDevice =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

function selectBestBackCamera(cameras) {
    if (!Array.isArray(cameras) || cameras.length === 0) return null;
    let bestCam = null;
    let highestScore = -999;

    cameras.forEach((cam) => {
        const label = String(cam.label || '').toLowerCase();
        let score = 0;
        if (label.includes('back') || label.includes('rear') || label.includes('environment') || label.includes('sau') || label.includes('facing back')) score += 50;
        if (label.includes('main') || label.includes('camera 0') || label.includes('chính') || label.includes('primary') || label.includes('1x')) score += 20;
        if (label.includes('wide') || label.includes('ultra') || label.includes('0.5') || label.includes('0.6')) score -= 25;
        if (label.includes('macro')) score -= 25;
        if (label.includes('front') || label.includes('user') || label.includes('trước') || label.includes('selfie') || label.includes('facing front') || label.includes('integrated') || label.includes('webcam') || label.includes('facetime')) score -= 200;

        if (score > highestScore) {
            highestScore = score;
            bestCam = cam;
        }
    });

    return bestCam || cameras[0];
}

export default function TeacherQRScannerModal({
    isOpen,
    onClose,
    dateLabel = '',
    targetCa = '0',
    onChangeTargetCa,
    onScanTeacherQr, // async (decodedText) => { type: 'success'|'info'|'warning'|'error', text: string }
}) {
    const html5QrCodeRef = useRef(null);
    const sessionIdRef = useRef(0);
    const fileInputRef = useRef(null);
    const lastScanRef = useRef({ key: '', ts: 0 });
    const handlerRef = useRef(null);
    const currentCamIdxRef = useRef(-1);

    const [scannerActive, setScannerActive] = useState(false);
    const [cameraError, setCameraError] = useState(null);
    const [boxFlash, setBoxFlash] = useState(null);
    const [torchOn, setTorchOn] = useState(false);
    const [hasTorch, setHasTorch] = useState(false);
    const [zoomLevel, setZoomLevel] = useState(1);
    const [hasZoom, setHasZoom] = useState(false);
    const [zoomLimits, setZoomLimits] = useState({ min: 1, max: 3, step: 0.1 });
    const [focusRing, setFocusRing] = useState(null);
    const [cameras, setCameras] = useState([]);
    const [manualCamIndex, setManualCamIndex] = useState(-1);
    const [currentCamLabel, setCurrentCamLabel] = useState('');

    const [showManualInput, setShowManualInput] = useState(false);
    const [manualText, setManualText] = useState('');
    const [isScanningFile, setIsScanningFile] = useState(false);
    const [feedback, setFeedback] = useState(null);
    const [scanCount, setScanCount] = useState(0);

    const triggerFlash = useCallback((type) => {
        setBoxFlash(type === 'success' ? 'success' : 'warning');
        setTimeout(() => setBoxFlash(null), 650);
    }, []);

    const processCode = useCallback(async (decodedText) => {
        const clean = String(decodedText || '').trim();
        if (!clean) return;

        const dedupeKey = `${targetCa}::${clean}`;
        const now = Date.now();
        if (lastScanRef.current.key === dedupeKey && now - lastScanRef.current.ts < 2200) {
            return;
        }
        lastScanRef.current = { key: dedupeKey, ts: now };

        if (!onScanTeacherQr) return;
        const result = await onScanTeacherQr(clean);
        if (!result) return;

        playChime(result.type);
        triggerFlash(result.type);
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(result.type === 'success' ? 60 : [40, 40, 40]);
        }

        const timeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setFeedback({ ...result, time: timeStr });
        setScanCount((c) => c + 1);
    }, [targetCa, onScanTeacherQr, triggerFlash]);

    useEffect(() => {
        handlerRef.current = processCode;
    }, [processCode]);

    useEffect(() => {
        if (!isOpen) return undefined;

        const currentSession = ++sessionIdRef.current;
        let qrScannerInstance = null;

        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (AudioContextClass) {
                if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
                    sharedAudioCtx = new AudioContextClass();
                }
                if (sharedAudioCtx.state === 'suspended') {
                    sharedAudioCtx.resume();
                }
            }
        } catch {
            // ignore
        }

        setCameraError(null);
        setFeedback(null);
        setZoomLevel(1);

        // Dùng đúng ID #zalo-qr-viewport của QRScannerModal.css để viewport & <video> full màn hình 100%
        const qrCodeId = 'zalo-qr-viewport';

        async function initCamera() {
            try {
                qrScannerInstance = new Html5Qrcode(qrCodeId, {
                    formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
                    useBarCodeDetectorIfSupported: true,
                    verbose: false,
                });
                html5QrCodeRef.current = qrScannerInstance;

                let availableCameras = [];
                try {
                    availableCameras = await Html5Qrcode.getCameras();
                    if (currentSession !== sessionIdRef.current) return;
                    if (Array.isArray(availableCameras) && availableCameras.length > 0) {
                        setCameras(availableCameras);
                    }
                } catch {
                    // ignore enum error
                }

                let targetCam = null;
                if (availableCameras.length > 0) {
                    if (manualCamIndex >= 0 && manualCamIndex < availableCameras.length) {
                        targetCam = availableCameras[manualCamIndex];
                        currentCamIdxRef.current = manualCamIndex;
                    } else {
                        targetCam = selectBestBackCamera(availableCameras);
                        if (targetCam) {
                            currentCamIdxRef.current = availableCameras.findIndex((c) => c.id === targetCam.id);
                        }
                    }
                }

                const baseQrBox = (viewfinderWidth, viewfinderHeight) => {
                    const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
                    const boxSize = Math.floor(minEdge * 0.82);
                    const safeEdge = Math.max(100, Math.min(boxSize, minEdge - 12));
                    return { width: safeEdge, height: safeEdge };
                };
                const makeConfig = (hdConstraints = null) => ({
                    fps: 25,
                    qrbox: baseQrBox,
                    disableFlip: false,
                    ...(hdConstraints ? { videoConstraints: hdConstraints } : {}),
                });

                const onScanSuccess = (decodedText) => {
                    if (currentSession === sessionIdRef.current && handlerRef.current) {
                        handlerRef.current(decodedText);
                    }
                };
                const onScanError = () => {};

                let started = false;
                const preferredCam = (manualCamIndex >= 0 && availableCameras[manualCamIndex]?.id)
                    ? availableCameras[manualCamIndex]
                    : targetCam;

                const attempts = [];
                if (preferredCam && preferredCam.id) {
                    attempts.push({
                        cam: preferredCam.id,
                        cfg: makeConfig({ deviceId: { exact: preferredCam.id }, width: { ideal: 1280 }, height: { ideal: 720 } }),
                        label: preferredCam.label || 'Camera sau',
                    });
                    attempts.push({
                        cam: preferredCam.id,
                        cfg: makeConfig(null),
                        label: preferredCam.label || 'Camera sau',
                    });
                }
                attempts.push({
                    cam: { facingMode: 'environment' },
                    cfg: makeConfig({ facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }),
                    label: 'Camera sau',
                });
                attempts.push({
                    cam: { facingMode: 'environment' },
                    cfg: makeConfig(null),
                    label: 'Camera sau',
                });
                attempts.push({
                    cam: {},
                    cfg: makeConfig(null),
                    label: 'Camera',
                });

                for (const att of attempts) {
                    if (currentSession !== sessionIdRef.current) return;
                    try {
                        await qrScannerInstance.start(att.cam, att.cfg, onScanSuccess, onScanError);
                        started = true;
                        setCurrentCamLabel(att.label);
                        break;
                    } catch {
                        // try next fallback
                    }
                }

                if (!started) {
                    throw new Error('Không thể khởi động camera. Vui lòng cấp quyền truy cập máy ảnh cho trình duyệt và thử lại.');
                }

                if (currentSession !== sessionIdRef.current) {
                    try { await qrScannerInstance.stop(); } catch { /* ignore */ }
                    return;
                }

                setScannerActive(true);

                try {
                    const caps = qrScannerInstance.getRunningTrackCapabilities();
                    const advancedConstraints = [];
                    if (caps.focusMode && caps.focusMode.includes('continuous')) {
                        advancedConstraints.push({ focusMode: 'continuous' });
                    }
                    if (caps.exposureMode && caps.exposureMode.includes('continuous')) {
                        advancedConstraints.push({ exposureMode: 'continuous' });
                    }
                    if (caps.whiteBalanceMode && caps.whiteBalanceMode.includes('continuous')) {
                        advancedConstraints.push({ whiteBalanceMode: 'continuous' });
                    }

                    if (caps.torch) {
                        setHasTorch(true);
                    } else {
                        setHasTorch(false);
                        setTorchOn(false);
                    }

                    if (caps.zoom) {
                        const minZ = caps.zoom.min || 1;
                        const maxZ = Math.min(caps.zoom.max || 3, 4);
                        setHasZoom(true);
                        setZoomLimits({ min: minZ, max: maxZ, step: caps.zoom.step || 0.1 });
                        if (minZ <= 1.3 && maxZ >= 1.5) {
                            advancedConstraints.push({ zoom: 1.3 });
                            setZoomLevel(1.3);
                        } else {
                            setZoomLevel(minZ);
                        }
                    } else {
                        setHasZoom(false);
                    }

                    if (advancedConstraints.length > 0) {
                        try {
                            await qrScannerInstance.applyVideoConstraints({ advanced: advancedConstraints });
                        } catch {
                            // ignore
                        }
                    }
                } catch {
                    // ignore capabilities errors
                }
            } catch (err) {
                if (currentSession !== sessionIdRef.current) return;
                setCameraError(err?.message || 'Không thể mở camera. Bạn có thể bấm Nhập mã tay hoặc Quét từ ảnh.');
            }
        }

        initCamera();

        return () => {
            if (qrScannerInstance) {
                const doCleanup = async () => {
                    try {
                        const state = qrScannerInstance.getState ? qrScannerInstance.getState() : null;
                        if (qrScannerInstance.isScanning || state === 2 || state === 3) {
                            await qrScannerInstance.stop();
                        }
                    } catch { /* ignore */ }
                    try {
                        qrScannerInstance.clear();
                    } catch { /* ignore */ }
                };
                doCleanup();
            }
            html5QrCodeRef.current = null;
            setScannerActive(false);
        };
    }, [isOpen, manualCamIndex]);

    const handleSwitchCamera = () => {
        if (cameras.length <= 1) return;
        const baseIdx = currentCamIdxRef.current >= 0 ? currentCamIdxRef.current : 0;
        setManualCamIndex((baseIdx + 1) % cameras.length);
    };

    const toggleTorch = async () => {
        if (!html5QrCodeRef.current || !hasTorch) return;
        try {
            const nextState = !torchOn;
            await html5QrCodeRef.current.applyVideoConstraints({
                torch: nextState,
                advanced: [{ torch: nextState }],
            });
            setTorchOn(nextState);
        } catch {
            // ignore
        }
    };

    const toggleZoom = async () => {
        if (!html5QrCodeRef.current || !hasZoom) return;
        const steps = [1.0, 1.3, 1.6, 2.0].filter((z) => z >= zoomLimits.min && z <= zoomLimits.max);
        if (steps.length === 0) return;
        const curIdx = steps.findIndex((z) => Math.abs(z - zoomLevel) < 0.15);
        const nextZoom = steps[(curIdx + 1) % steps.length];
        try {
            await html5QrCodeRef.current.applyVideoConstraints({
                zoom: nextZoom,
                advanced: [{ zoom: nextZoom }],
            });
            setZoomLevel(nextZoom);
        } catch {
            // ignore
        }
    };

    const handleTapToFocus = async (e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setFocusRing({ x: e.clientX - rect.left, y: e.clientY - rect.top });
        setTimeout(() => setFocusRing(null), 650);
        if (!html5QrCodeRef.current) return;
        try {
            const caps = html5QrCodeRef.current.getRunningTrackCapabilities();
            if (caps.focusMode && caps.focusMode.includes('continuous')) {
                await html5QrCodeRef.current.applyVideoConstraints({ advanced: [{ focusMode: 'continuous' }] });
            }
        } catch {
            // ignore
        }
    };

    const handleFileScan = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setIsScanningFile(true);
        try {
            const tempId = 'gv-qr-file-temp';
            let tempEl = document.getElementById(tempId);
            if (!tempEl) {
                tempEl = document.createElement('div');
                tempEl.id = tempId;
                tempEl.style.display = 'none';
                document.body.appendChild(tempEl);
            }
            const fileScanner = new Html5Qrcode(tempId, {
                formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
                verbose: false,
            });
            const decodedText = await fileScanner.scanFile(file, false);
            await processCode(decodedText);
        } catch {
            playChime('warning');
            setFeedback({
                type: 'warning',
                text: 'Không tìm thấy mã QR trong ảnh vừa chọn.',
                time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            });
        } finally {
            setIsScanningFile(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleManualSubmit = (e) => {
        e.preventDefault();
        if (!manualText.trim()) return;
        processCode(manualText.trim());
        setManualText('');
    };

    if (!isOpen) return null;

    return (
        <div className="zalo-scanner-fullscreen" onClick={handleTapToFocus}>
            <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleFileScan}
            />

            {/* 1. Camera Viewport Fullscreen (dùng đúng ID #zalo-qr-viewport của QRScannerModal.css) */}
            <div id="zalo-qr-viewport" />

            {/* Hiệu ứng vòng tròn lấy nét khi chạm */}
            {focusRing && (
                <div
                    className="zalo-focus-ring"
                    style={{ left: `${focusRing.x}px`, top: `${focusRing.y}px` }}
                />
            )}

            {/* 2. Top Header Bar (chuẩn Zalo giống quét HS) */}
            <div className="zalo-top-bar" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="zalo-btn-icon" onClick={onClose} title="Đóng máy quét">
                    ✕
                </button>
                <div className="zalo-title-group">
                    <span className="zalo-room-pill">📅 {dateLabel || 'Hôm nay'}</span>
                    <span className="zalo-header-title">Quét QR Điểm Danh GV</span>
                </div>
                <div className="zalo-header-right-btns">
                    {cameras.length > 1 && (
                        <button type="button" className="zalo-btn-icon" onClick={handleSwitchCamera} title="Đổi camera">
                            🔄
                        </button>
                    )}
                    {hasZoom && (
                        <button
                            type="button"
                            className={`zalo-btn-icon zalo-zoom-btn ${zoomLevel > 1 ? 'on' : ''}`}
                            onClick={toggleZoom}
                            title="Chỉnh mức thu phóng"
                        >
                            {zoomLevel.toFixed(1)}x
                        </button>
                    )}
                    {hasTorch ? (
                        <button
                            type="button"
                            className={`zalo-btn-icon zalo-torch-btn ${torchOn ? 'on' : ''}`}
                            onClick={toggleTorch}
                            title="Bật/Tắt đèn flash"
                        >
                            {torchOn ? '🔦' : '⚡'}
                        </button>
                    ) : (
                        <div style={{ width: 40 }} />
                    )}
                </div>
            </div>

            {/* 3. Thanh chọn Ca Ăn / Ca Ngủ nổi ngay dưới Top Bar */}
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    position: 'absolute',
                    top: 'max(68px, calc(env(safe-area-inset-top, 0px) + 64px))',
                    left: 16,
                    right: 16,
                    zIndex: 25,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                }}
            >
                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: 6,
                        background: 'rgba(15, 23, 42, 0.85)',
                        backdropFilter: 'blur(8px)',
                        padding: 4,
                        borderRadius: 12,
                        border: '1px solid rgba(255,255,255,0.22)',
                        width: '100%',
                        maxWidth: 320,
                    }}
                >
                    {[
                        { key: '0', label: '🍽️ Ca Ăn', activeBg: '#ea580c' },
                        { key: '1', label: '🛏️ Ca Ngủ', activeBg: '#4338ca' },
                    ].map((opt) => {
                        const active = targetCa === opt.key;
                        return (
                            <button
                                key={opt.key}
                                type="button"
                                onClick={() => {
                                    if (onChangeTargetCa) onChangeTargetCa(opt.key);
                                    setFeedback(null);
                                }}
                                style={{
                                    border: 'none',
                                    borderRadius: 9,
                                    padding: '8px 12px',
                                    fontWeight: 800,
                                    fontSize: '0.88rem',
                                    cursor: 'pointer',
                                    background: active ? opt.activeBg : 'transparent',
                                    color: active ? '#ffffff' : 'rgba(255,255,255,0.75)',
                                    boxShadow: active ? '0 2px 8px rgba(0,0,0,0.35)' : 'none',
                                    transition: 'all 0.15s ease',
                                }}
                            >
                                {opt.label}
                            </button>
                        );
                    })}
                </div>
                {currentCamLabel && (
                    <div
                        style={{
                            fontSize: '0.72rem',
                            color: 'rgba(255,255,255,0.8)',
                            background: 'rgba(0,0,0,0.45)',
                            padding: '2px 10px',
                            borderRadius: 999,
                        }}
                    >
                        📷 {currentCamLabel}
                    </div>
                )}
            </div>

            {/* 4. Toast kết quả quét nổi */}
            {feedback && (
                <div
                    className={`zalo-scan-toast ${feedback.type === 'error' ? 'warning' : feedback.type}`}
                    style={{ top: 'max(146px, calc(env(safe-area-inset-top, 0px) + 142px))', zIndex: 35 }}
                >
                    <div className="zalo-toast-avatar">
                        {feedback.type === 'success' ? '✅' : feedback.type === 'info' ? 'ℹ️' : '⚠️'}
                    </div>
                    <div className="zalo-toast-text">
                        <strong className="zalo-toast-name" style={{ fontSize: '0.9rem' }}>{feedback.text}</strong>
                        <span className="zalo-toast-sub">Lúc {feedback.time} • Đã quét {scanCount} lượt</span>
                    </div>
                </div>
            )}

            {/* 5. Khung ngắm QR & tia laser chính giữa */}
            {scannerActive && (
                <div className="zalo-center-container">
                    <div className={`zalo-reticle-box ${boxFlash || ''}`}>
                        <div className="zalo-corner tl"></div>
                        <div className="zalo-corner tr"></div>
                        <div className="zalo-corner bl"></div>
                        <div className="zalo-corner br"></div>
                        <div className="zalo-laser-line"></div>
                    </div>

                    <p className="zalo-guide-hint">
                        {isMobileDevice
                            ? 'Đưa mã QR trên Thẻ Bán Trú GV cách camera 15 – 20 cm'
                            : 'Nên dùng điện thoại để quét bằng camera sau rõ nét nhất'}
                    </p>

                    <div className="zalo-secondary-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                            type="button"
                            className="zalo-action-chip-btn"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isScanningFile}
                        >
                            {isScanningFile ? '⏳ Đang quét ảnh...' : '🖼️ Quét từ ảnh'}
                        </button>
                        <button
                            type="button"
                            className="zalo-action-chip-btn"
                            onClick={() => setShowManualInput((prev) => !prev)}
                        >
                            ⌨️ Nhập mã GV
                        </button>
                    </div>
                </div>
            )}

            {/* 6. Lỗi Camera */}
            {cameraError && (
                <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                        position: 'absolute',
                        top: '50%',
                        left: 20,
                        right: 20,
                        transform: 'translateY(-50%)',
                        zIndex: 30,
                        background: 'rgba(15, 23, 42, 0.92)',
                        border: '1px solid rgba(251, 191, 36, 0.5)',
                        borderRadius: 14,
                        padding: 20,
                        textAlign: 'center',
                        color: '#fde68a',
                    }}
                >
                    <i className="fas fa-video-slash fa-2x" style={{ marginBottom: 10 }}></i>
                    <p style={{ margin: '0 0 12px', fontSize: '0.9rem', lineHeight: 1.5 }}>{cameraError}</p>
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                        <button type="button" className="zalo-action-chip-btn" onClick={() => fileInputRef.current?.click()}>
                            🖼️ Quét từ ảnh
                        </button>
                        <button type="button" className="zalo-action-chip-btn" onClick={() => setShowManualInput(true)}>
                            ⌨️ Nhập mã GV
                        </button>
                    </div>
                </div>
            )}

            {/* 7. Ngăn nhập mã GV thủ công / máy quét USB */}
            {showManualInput && (
                <div className="zalo-manual-input-panel" onClick={(e) => e.stopPropagation()}>
                    <div className="zalo-manual-header">
                        <span>Nhập mã Giáo viên (VD: GV016)</span>
                        <button type="button" onClick={() => setShowManualInput(false)}>✕</button>
                    </div>
                    <form className="zalo-manual-form" onSubmit={handleManualSubmit}>
                        <input
                            type="text"
                            autoFocus
                            value={manualText}
                            onChange={(e) => setManualText(e.target.value)}
                            placeholder="Nhập GV016 hoặc quét máy cầm tay..."
                        />
                        <button type="submit">Xác nhận</button>
                    </form>
                </div>
            )}
        </div>
    );
}
