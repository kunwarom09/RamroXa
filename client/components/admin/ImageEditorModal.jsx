'use client';
import React, { useState, useEffect, useRef } from 'react';
import { transformImage } from '../../services/imageProcessor';
import { resolveMediaUrl } from '../../services/formatters';

const CROP_RATIOS = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 }
];

export default function ImageEditorModal({ image, onSave, onClose }) {
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [removeBg, setRemoveBg] = useState(false);
  const [tolerance, setTolerance] = useState(35);

  // Crop state (normalized 0..1 relative to rendered image box)
  const [cropMode, setCropMode] = useState(false);
  const [appliedCrop, setAppliedCrop] = useState(null); // { x, y, w, h }
  const [draftCrop, setDraftCrop] = useState({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const [cropRatioId, setCropRatioId] = useState('free');

  const [previewUrl, setPreviewUrl] = useState(image?.url || '');
  const [previewSizeKB, setPreviewSizeKB] = useState(image?.sizeKB || 0);
  const [imgDims, setImgDims] = useState({ width: 0, height: 0 });
  const [processing, setProcessing] = useState(false);

  const imgRef = useRef(null);
  const dragStateRef = useRef(null);

  const updatePreview = async (rot, fH, fV, rmBg, tol, cropRect) => {
    if (!image?.url) return;
    setProcessing(true);
    try {
      const res = await transformImage(resolveMediaUrl(image.url), {
        rotation: rot,
        flipH: fH,
        flipV: fV,
        removeBg: rmBg,
        tolerance: tol,
        crop: cropRect
      });
      setPreviewUrl(res.url);
      setPreviewSizeKB(res.sizeKB);
      setImgDims({ width: res.width, height: res.height });
    } catch (e) {
      console.error('Transform error:', e);
    } finally {
      setProcessing(false);
    }
  };

  useEffect(() => {
    // When cropMode is active, show uncropped base so user can adjust the crop box freely
    updatePreview(rotation, flipH, flipV, removeBg, tolerance, cropMode ? null : appliedCrop);
  }, [rotation, flipH, flipV, removeBg, tolerance, appliedCrop, cropMode]);

  useEffect(() => {
    const handlePointerMove = (e) => {
      const st = dragStateRef.current;
      if (!st || !imgRef.current) return;
      const rect = imgRef.current.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const dx = (e.clientX - st.startX) / rect.width;
      const dy = (e.clientY - st.startY) / rect.height;
      const minSize = 0.08;
      const ratioObj = CROP_RATIOS.find((r) => r.id === cropRatioId);
      const lockedAspect = ratioObj?.ratio ? (ratioObj.ratio * rect.height) / rect.width : null;

      if (st.type === 'move') {
        const nx = Math.max(0, Math.min(1 - st.orig.w, st.orig.x + dx));
        const ny = Math.max(0, Math.min(1 - st.orig.h, st.orig.y + dy));
        setDraftCrop({ ...st.orig, x: nx, y: ny });
        return;
      }

      let { x, y, w, h } = st.orig;
      if (st.type === 'se') {
        w = Math.max(minSize, Math.min(1 - x, st.orig.w + dx));
        h = lockedAspect ? w / lockedAspect : Math.max(minSize, Math.min(1 - y, st.orig.h + dy));
        if (y + h > 1) {
          h = 1 - y;
          if (lockedAspect) w = h * lockedAspect;
        }
      } else if (st.type === 'sw') {
        const newW = Math.max(minSize, Math.min(st.orig.x + st.orig.w, st.orig.w - dx));
        x = st.orig.x + st.orig.w - newW;
        w = newW;
        h = lockedAspect ? w / lockedAspect : Math.max(minSize, Math.min(1 - y, st.orig.h + dy));
        if (y + h > 1) {
          h = 1 - y;
          if (lockedAspect) {
            w = h * lockedAspect;
            x = st.orig.x + st.orig.w - w;
          }
        }
      } else if (st.type === 'ne') {
        w = Math.max(minSize, Math.min(1 - x, st.orig.w + dx));
        const newH = lockedAspect ? w / lockedAspect : Math.max(minSize, Math.min(st.orig.y + st.orig.h, st.orig.h - dy));
        y = st.orig.y + st.orig.h - newH;
        h = newH;
        if (y < 0) {
          h = st.orig.y + st.orig.h;
          y = 0;
          if (lockedAspect) w = h * lockedAspect;
        }
      } else if (st.type === 'nw') {
        const newW = Math.max(minSize, Math.min(st.orig.x + st.orig.w, st.orig.w - dx));
        const newH = lockedAspect ? newW / lockedAspect : Math.max(minSize, Math.min(st.orig.y + st.orig.h, st.orig.h - dy));
        x = st.orig.x + st.orig.w - newW;
        y = st.orig.y + st.orig.h - newH;
        w = newW;
        h = newH;
        if (y < 0) {
          h = st.orig.y + st.orig.h;
          y = 0;
          if (lockedAspect) {
            w = h * lockedAspect;
            x = st.orig.x + st.orig.w - w;
          }
        }
      }

      setDraftCrop({
        x: Math.max(0, Math.min(1 - minSize, x)),
        y: Math.max(0, Math.min(1 - minSize, y)),
        w: Math.max(minSize, Math.min(1, w)),
        h: Math.max(minSize, Math.min(1, h))
      });
    };

    const handlePointerUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [cropRatioId]);

  const startDrag = (e, type) => {
    e.preventDefault();
    e.stopPropagation();
    dragStateRef.current = {
      type,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...draftCrop }
    };
  };

  const handleEnterCropMode = () => {
    setDraftCrop(appliedCrop || { x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
    setCropMode(true);
  };

  const handleSelectRatio = (rObj) => {
    setCropRatioId(rObj.id);
    if (!rObj.ratio || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const lockedAspect = (rObj.ratio * rect.height) / rect.width;
    let w = draftCrop.w;
    let h = w / lockedAspect;
    if (h > 0.9) {
      h = 0.85;
      w = h * lockedAspect;
    }
    if (w > 0.95) {
      w = 0.9;
      h = w / lockedAspect;
    }
    const x = Math.max(0, Math.min(1 - w, draftCrop.x));
    const y = Math.max(0, Math.min(1 - h, draftCrop.y));
    setDraftCrop({ x, y, w, h });
  };

  const handleApplyCrop = () => {
    setAppliedCrop({ ...draftCrop });
    setCropMode(false);
  };

  const handleClearCrop = () => {
    setAppliedCrop(null);
    setDraftCrop({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
    setCropMode(false);
  };

  const handleRotateLeft = () => {
    setAppliedCrop(null);
    setRotation(prev => (prev - 90 + 360) % 360);
  };

  const handleRotateRight = () => {
    setAppliedCrop(null);
    setRotation(prev => (prev + 90) % 360);
  };

  const handleToggleFlipH = () => setFlipH(prev => !prev);
  const handleToggleFlipV = () => setFlipV(prev => !prev);

  const handleReset = () => {
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setRemoveBg(false);
    setTolerance(35);
    setAppliedCrop(null);
    setDraftCrop({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
    setCropMode(false);
    setCropRatioId('free');
  };

  const handleApply = async () => {
    if (cropMode && image?.url) {
      setProcessing(true);
      try {
        const res = await transformImage(resolveMediaUrl(image.url), {
          rotation,
          flipH,
          flipV,
          removeBg,
          tolerance,
          crop: draftCrop
        });
        onSave({ ...image, url: res.url, sizeKB: res.sizeKB, format: 'webp' });
        onClose();
        return;
      } finally {
        setProcessing(false);
      }
    }
    onSave({
      ...image,
      url: previewUrl,
      sizeKB: previewSizeKB,
      format: 'webp'
    });
    onClose();
  };

  const handleStyle = (cursor) => ({
    position: 'absolute',
    width: '12px',
    height: '12px',
    background: '#fff',
    border: '2px solid #2563eb',
    borderRadius: '2px',
    cursor,
    zIndex: 4
  });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '720px', width: '92%' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div>
            <h2 style={{ margin: 0 }}>Product Image Studio</h2>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--muted-foreground)' }}>
              Crop, rotate, flip, and remove background in WebP format (Max: 200KB).
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {imgDims.width > 0 && (
              <span style={{ fontSize: '11.5px', color: 'var(--muted-foreground)' }}>
                {imgDims.width}&times;{imgDims.height}px
              </span>
            )}
            <span className="badge badge-success">
              {previewSizeKB} KB &middot; WEBP
            </span>
          </div>
        </div>

        {/* Live Canvas Viewport with transparent grid */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '340px',
            borderRadius: '10px',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'repeating-conic-gradient(#333 0% 25%, #222 0% 50%) 50% / 20px 20px',
            border: '1px solid var(--border)',
            marginBottom: '16px',
            userSelect: 'none'
          }}
        >
          {previewUrl && (
            <div style={{ position: 'relative', display: 'inline-flex', maxWidth: '90%', maxHeight: '90%' }}>
              <img
                ref={imgRef}
                src={previewUrl}
                alt="Preview"
                draggable={false}
                style={{
                  maxWidth: '100%',
                  maxHeight: '306px',
                  objectFit: 'contain',
                  display: 'block'
                }}
              />

              {cropMode && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'auto'
                  }}
                >
                  {/* Crop Box with outer dark mask via box-shadow */}
                  <div
                    onPointerDown={(e) => startDrag(e, 'move')}
                    style={{
                      position: 'absolute',
                      left: `${draftCrop.x * 100}%`,
                      top: `${draftCrop.y * 100}%`,
                      width: `${draftCrop.w * 100}%`,
                      height: `${draftCrop.h * 100}%`,
                      boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)',
                      border: '2px solid #ffffff',
                      cursor: 'move',
                      boxSizing: 'border-box'
                    }}
                  >
                    {/* Rule of thirds guides */}
                    <div style={{ position: 'absolute', left: '33.33%', top: 0, bottom: 0, width: '1px', background: 'rgba(255,255,255,0.35)', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', left: '66.66%', top: 0, bottom: 0, width: '1px', background: 'rgba(255,255,255,0.35)', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', top: '33.33%', left: 0, right: 0, height: '1px', background: 'rgba(255,255,255,0.35)', pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', top: '66.66%', left: 0, right: 0, height: '1px', background: 'rgba(255,255,255,0.35)', pointerEvents: 'none' }} />

                    {/* Corner Resize Handles */}
                    <div onPointerDown={(e) => startDrag(e, 'nw')} style={{ ...handleStyle('nwse-resize'), left: '-6px', top: '-6px' }} />
                    <div onPointerDown={(e) => startDrag(e, 'ne')} style={{ ...handleStyle('nesw-resize'), right: '-6px', top: '-6px' }} />
                    <div onPointerDown={(e) => startDrag(e, 'sw')} style={{ ...handleStyle('nesw-resize'), left: '-6px', bottom: '-6px' }} />
                    <div onPointerDown={(e) => startDrag(e, 'se')} style={{ ...handleStyle('nwse-resize'), right: '-6px', bottom: '-6px' }} />
                  </div>
                </div>
              )}
            </div>
          )}

          {processing && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(0,0,0,0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontSize: '13px',
                fontWeight: 500,
                zIndex: 10
              }}
            >
              Processing...
            </div>
          )}
        </div>

        {/* Toolbar Controls */}
        <div style={{ background: 'var(--muted)', padding: '14px', borderRadius: '8px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {!cropMode ? (
              <button
                type="button"
                className={`btn btn-sm ${appliedCrop ? 'btn-primary' : ''}`}
                onClick={handleEnterCropMode}
                title="Crop Image"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6.13 1L6 16a2 2 0 0 0 2 2h15" />
                  <path d="M1 6.13L16 6a2 2 0 0 1 2 2v15" />
                </svg>
                Crop
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={handleApplyCrop}
                >
                  ✓ Apply Crop
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCropMode(false)}
                >
                  Cancel Crop
                </button>
              </>
            )}

            {appliedCrop && !cropMode && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleClearCrop}
                title="Remove Crop"
              >
                Clear Crop
              </button>
            )}

            <button
              type="button"
              className="btn btn-sm"
              onClick={handleRotateLeft}
              title="Rotate Left 90°"
            >
              ↶ Rotate Left
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleRotateRight}
              title="Rotate Right 90°"
            >
              ↷ Rotate Right
            </button>
            <button
              type="button"
              className={`btn btn-sm ${flipH ? 'btn-primary' : ''}`}
              onClick={handleToggleFlipH}
              title="Flip Horizontal"
            >
              ⇄ Flip H
            </button>
            <button
              type="button"
              className={`btn btn-sm ${flipV ? 'btn-primary' : ''}`}
              onClick={handleToggleFlipV}
              title="Flip Vertical"
            >
              ⇅ Flip V
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleReset}
            >
              Reset
            </button>
          </div>

          {cropMode && (
            <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted-foreground)', marginRight: '4px' }}>
                Aspect Ratio:
              </span>
              {CROP_RATIOS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`btn btn-sm ${cropRatioId === r.id ? 'btn-primary' : ''}`}
                  onClick={() => handleSelectRatio(r)}
                  style={{ fontSize: '11.5px', padding: '2px 8px' }}
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}

          <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500, fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={removeBg}
                  onChange={(e) => setRemoveBg(e.target.checked)}
                />
                Remove Background (Auto Studio Cutout)
              </label>

              {removeBg && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                  <span>Tolerance:</span>
                  <input
                    type="range"
                    min="10"
                    max="80"
                    value={tolerance}
                    onChange={(e) => setTolerance(Number(e.target.value))}
                    style={{ width: '100px' }}
                  />
                  <span>{tolerance}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleApply}>
            Save Image Changes
          </button>
        </div>
      </div>
    </div>
  );
}
