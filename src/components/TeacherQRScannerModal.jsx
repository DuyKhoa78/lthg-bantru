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
    const [manualCamIndex, setManualCamIndex] = useState(-1); // -1 = tự chọn camera sau tốt nhất
    const currentCamIdxRef = useRef(-1);
    const [currentCamLabel, setCurrentCamLabel] = useState('');

    const [showManualInput, setShowManualInput] = useState(false);
    const [manualText, setManualText] = useState('');
    const [isScanningFile, setIsScanningFile] = useState(false);
    const [feedback, setFeedback] = useState(null);
    const [history, setHistory] = useState([]);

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
        const item = { ...result, time: timeStr, code: clean };
        setFeedback(item);
        setHistory((prev) => [item, ...prev].slice(0, 8));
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

        const qrCodeId = 'zalo-gv-qr-viewport';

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

                // Độ nhạy cao: 25 fps, HD 720p, vùng quét rộng 82%, Native BarcodeDetector
                // LƯU Ý: Trong html5-qrcode, nếu truyền videoConstraints thì thư viện sẽ bỏ qua tham số camera đầu tiên,
                // nên phải gộp deviceId / facingMode trực tiếp vào videoConstraints!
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

                // Kích hoạt Continuous Autofocus + Exposure + Flash/Zoom capabilities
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
                        // Tự zoom nhẹ 1.3x nếu camera hỗ trợ để bắt mã QR nhỏ trên thẻ nhanh hơn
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
                            // ignore unsupported advanced constraints
                        }
                    }
                } catch {
                    // ignore capabilities errors
                }
            } catch (err) {
                if (currentSession !== sessionIdRef.current) return;
                setCameraError(err?.message || 'Không thể mở camera. Bạn có thể bấm nút Nhập mã hoặc Quét ảnh bên dưới.');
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

    const handleZoomChange = async (newZoom) => {
        if (!html5QrCodeRef.current || !hasZoom) return;
        try {
            const clamped = Math.min(Math.max(newZoom, zoomLimits.min), zoomLimits.max);
            await html5QrCodeRef.current.applyVideoConstraints({
                zoom: clamped,
                advanced: [{ zoom: clamped }],
            });
            setZoomLevel(clamped);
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
        <div className="zalo-qr-overlay">
            <div className="zalo-qr-container">
                {/* ─── TOP BAR ─── */}
                <div className="zalo-qr-header">
                    <button type="button" className="zalo-qr-close" onClick={onClose} title="Đóng máy quét">
                        <i className="fas fa-arrow-left"></i>
                    </button>
                    <div className="zalo-qr-title-wrap">
                        <div className="zalo-qr-title">Quét QR Điểm Danh GV</div>
                        <div className="zalo-qr-subtitle">
                            {dateLabel} {currentCamLabel ? `• ${currentCamLabel}` : ''}
                        </div>
                    </div>
                    {cameras.length > 1 ? (
                        <button type="button" className="zalo-qr-icon-btn" onClick={handleSwitchCamera} title="Đổi camera">
                            <i className="fas fa-sync-alt"></i>
                        </button>
                    ) : (
                        <div style={{ width: 38 }} />
                    )}
                </div>

                {/* ─── THANH CHỌN CA ĂN / CA NGỦ (BẮT BUỘC RÕ RÀNG TRÊN ĐIỆN THOẠI) ─── */}
                <div
                    style={{
                        position: 'absolute',
                        top: 64,
                        left: 12,
                        right: 12,
                        zIndex: 25,
                        display: 'flex',
                        justifyContent: 'center',
                    }}
                >
                    <div
                        style={{
                            display: 'inline-grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: 6,
                            background: 'rgba(15, 23, 42, 0.82)',
                            backdropFilter: 'blur(8px)',
                            padding: 4,
                            borderRadius: 12,
                            border: '1px solid rgba(255,255,255,0.18)',
                            width: '100%',
                            maxWidth: 320,
                        }}
                    >
                        {[
                            { key: '0', label: 'Ca Ăn', icon: 'fa-utensils', activeBg: '#ea580c' },
                            { key: '1', label: 'Ca Ngủ', icon: 'fa-bed', activeBg: '#4338ca' },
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
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 7,
                                        background: active ? opt.activeBg : 'transparent',
                                        color: active ? '#ffffff' : 'rgba(255,255,255,0.75)',
                                        boxShadow: active ? '0 2px 8px rgba(0,0,0,0.35)' : 'none',
                                        transition: 'all 0.15s ease',
                                    }}
                                >
                                    <i className={`fas ${opt.icon}`}></i>
                                    <span>{opt.label}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* ─── CAMERA VIEWPORT FULLSCREEN ─── */}
                <div className="zalo-qr-stage" onClick={handleTapToFocus}>
                    <div id="zalo-gv-qr-viewport" className="zalo-qr-viewport" />

                    {/* Khung ngắm QR & tia laser */}
                    {scannerActive && (
                        <div className={`zalo-scan-box${boxFlash ? ` flash-${boxFlash}` : ''}`}>
                            <span className="zalo-corner tl" />
                            <span className="zalo-corner tr" />
                            <span className="zalo-corner bl" />
                            <span className="zalo-corner br" />
                            <div className="zalo-scan-line" />
                        </div>
                    )}

                    {/* Vòng lấy nét khi chạm */}
                    {focusRing && (
                        <div
                            className="zalo-focus-ring"
                            style={{ left: focusRing.x - 28, top: focusRing.y - 28 }}
                        />
                    )}

                    {/* Lỗi Camera */}
                    {cameraError && (
                        <div className="zalo-camera-error">
                            <i className="fas fa-video-slash fa-2x"></i>
                            <p>{cameraError}</p>
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => setShowManualInput(true)}
                                style={{ marginTop: 8 }}
                            >
                                <i className="fas fa-keyboard"></i> Nhập mã GV thủ công
                            </button>
                        </div>
                    )}

                    {/* Thông báo kết quả quét nổi trên màn hình */}
                    {feedback && (
                        <div
                            style={{
                                position: 'absolute',
                                bottom: hasZoom ? 148 : 112,
                                left: 14,
                                right: 14,
                                zIndex: 30,
                                padding: '11px 14px',
                                borderRadius: 12,
                                fontSize: '0.88rem',
                                fontWeight: 700,
                                boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                                background:
                                    feedback.type === 'success'
                                        ? 'rgba(22, 163, 74, 0.95)'
                                        : feedback.type === 'info'
                                            ? 'rgba(37, 99, 235, 0.95)'
                                            : feedback.type === 'warning'
                                                ? 'rgba(217, 119, 6, 0.95)'
                                                : 'rgba(220, 38, 38, 0.95)',
                                color: '#ffffff',
                                textAlign: 'center',
                            }}
                        >
                            <div>{feedback.text}</div>
                            <div style={{ fontSize: '0.72rem', opacity: 0.85, marginTop: 2 }}>
                                Lúc {feedback.time} • Đã quét {history.length} lượt
                            </div>
                        </div>
                    )}

                    {/* Thanh Zoom (nếu điện thoại hỗ trợ) */}
                    {scannerActive && hasZoom && (
                        <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                                position: 'absolute',
                                bottom: 96,
                                left: 24,
                                right: 24,
                                zIndex: 25,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                background: 'rgba(15, 23, 42, 0.65)',
                                padding: '6px 12px',
                                borderRadius: 20,
                            }}
                        >
                            <i className="fas fa-search-minus" style={{ color: '#fff', fontSize: '0.8rem' }}></i>
                            <input
                                type="range"
                                min={zoomLimits.min}
                                max={zoomLimits.max}
                                step={zoomLimits.step}
                                value={zoomLevel}
                                onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
                                style={{ flex: 1, accentColor: '#38bdf8' }}
                            />
                            <span style={{ color: '#fff', fontSize: '0.78rem', fontWeight: 700, minWidth: 34, textAlign: 'right' }}>
                                {zoomLevel.toFixed(1)}x
                            </span>
                        </div>
                    )}
                </div>

                {/* ─── BOTTOM CONTROLS (Flash, Chọn ảnh, Nhập mã) ─── */}
                <div className="zalo-qr-footer">
                    {hasTorch && (
                        <button
                            type="button"
                            className={`zalo-footer-btn${torchOn ? ' active' : ''}`}
                            onClick={toggleTorch}
                        >
                            <i className="fas fa-bolt"></i>
                            <span>{torchOn ? 'Tắt đèn' : 'Đèn Flash'}</span>
                        </button>
                    )}

                    <button
                        type="button"
                        className="zalo-footer-btn"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isScanningFile}
                    >
                        <i className={`fas ${isScanningFile ? 'fa-spinner fa-spin' : 'fa-image'}`}></i>
                        <span>Chọn ảnh QR</span>
                    </button>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={handleFileScan}
                    />

                    <button
                        type="button"
                        className={`zalo-footer-btn${showManualInput ? ' active' : ''}`}
                        onClick={() => setShowManualInput((prev) => !prev)}
                    >
                        <i className="fas fa-keyboard"></i>
                        <span>Nhập mã GV</span>
                    </button>
                </div>

                {/* Ô nhập tay / máy quét USB */}
                {showManualInput && (
                    <form
                        onSubmit={handleManualSubmit}
                        style={{
                            position: 'absolute',
                            bottom: 84,
                            left: 14,
                            right: 14,
                            zIndex: 35,
                            display: 'flex',
                            gap: 8,
                            background: 'rgba(15, 23, 42, 0.95)',
                            padding: 10,
                            borderRadius: 12,
                            border: '1px solid rgba(255,255,255,0.2)',
                        }}
                    >
                        <input
                            type="text"
                            className="form-control"
                            autoFocus
                            value={manualText}
                            onChange={(e) => setManualText(e.target.value)}
                            placeholder="Nhập mã GV (VD: GV016)..."
                            style={{ flex: 1 }}
                        />
                        <button type="submit" className="btn btn-primary" style={{ whiteSpace: 'nowrap' }}>
                            Xác nhận
                        </button>
                    </form>
                )}
            </div>
        </div>
    );
}
