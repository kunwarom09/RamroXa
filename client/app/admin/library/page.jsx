'use client';
import React, { useState, useEffect, useRef } from 'react';
import Icon from '../../../components/admin/Icons';
import UiIcon from '../../../components/UiIcon';
import {
  getMediaLibrary,
  uploadMediaFile,
  addExternalMedia,
  deleteMediaItem
} from '../../../services/mediaLibrary';

export default function MediaLibraryPage() {
  const [items, setItems] = useState([]);
  const [filterCategory, setFilterCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [toastMsg, setToastMsg] = useState('');
  const [urlModalOpen, setUrlModalOpen] = useState(false);
  const [newUrlData, setNewUrlData] = useState({ name: '', url: '', category: 'General' });

  const fileInputRef = useRef(null);

  useEffect(() => {
    setItems(getMediaLibrary());

    const handleUpdate = (e) => {
      setItems(e.detail || getMediaLibrary());
    };
    window.addEventListener('hps-media-library-updated', handleUpdate);
    return () => window.removeEventListener('hps-media-library-updated', handleUpdate);
  }, []);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3000);
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    const targetCategory = filterCategory !== 'all' ? filterCategory : 'Uploads';
    try {
      for (const file of files) {
        await uploadMediaFile(file, targetCategory);
      }
      setItems(getMediaLibrary());
      showToast(`✓ Uploaded ${files.length} asset(s) successfully!`);
    } catch (err) {
      console.error('Upload failed:', err);
      alert('Failed to upload file: ' + (err.message || 'Unknown error'));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddUrl = (e) => {
    e.preventDefault();
    if (!newUrlData.url.trim()) return;
    addExternalMedia(newUrlData.name, newUrlData.url, newUrlData.category);
    setItems(getMediaLibrary());
    setUrlModalOpen(false);
    setNewUrlData({ name: '', url: '', category: 'General' });
    showToast('✓ Media asset added successfully!');
  };

  const handleDelete = (id) => {
    if (!confirm('Are you sure you want to delete this media asset?')) return;
    const updated = deleteMediaItem(id);
    setItems(updated);
    if (selectedItem?.id === id) setSelectedItem(null);
    showToast('Media asset removed.');
  };

  const copyToClipboard = (url) => {
    navigator.clipboard.writeText(url);
    showToast('✓ Media URL copied to clipboard!');
  };

  const categories = ['all', 'Videos', 'Hero', 'Men', 'Women', 'Kids', 'Products', 'Uploads'];

  const filteredItems = items.filter(item => {
    const matchCat = filterCategory === 'all' || item.category?.toLowerCase() === filterCategory.toLowerCase();
    const matchSearch = !searchQuery || item.name?.toLowerCase().includes(searchQuery.toLowerCase()) || item.url?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchCat && matchSearch;
  });

  const isVideoItem = (item) => {
    if (!item) return false;
    return (
      item.type?.startsWith('video/') ||
      item.category === 'Videos' ||
      /\.(mp4|webm|mov|ogg|m4v)($|\?)/i.test(item.url)
    );
  };

  return (
    <div>
      {toastMsg && (
        <div style={{
          position: 'fixed',
          bottom: 24,
          right: 24,
          background: '#16a34a',
          color: '#ffffff',
          padding: '12px 24px',
          borderRadius: '8px',
          fontSize: '13.5px',
          fontWeight: 600,
          zIndex: 9999,
          boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          {toastMsg}
        </div>
      )}

      <div className="page-head">
        <div>
          <h2>Media Library</h2>
          <p>Manage, upload, and organize MP4 videos and images for your storefront and CMS builder.</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="toolbar" style={{ flexWrap: 'wrap', gap: '12px' }}>
        {/* Search */}
        <div style={{ position: 'relative', width: '260px' }}>
          <input
            type="text"
            placeholder="Search media files / videos..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: '100%', paddingLeft: '32px' }}
          />
          <div style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--muted-foreground)' }}>
            <Icon name="search" size={14} />
          </div>
        </div>

        {/* Category Pills */}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {categories.map(cat => (
            <button
              key={cat}
              type="button"
              className={`btn btn-sm ${filterCategory === cat ? 'btn-primary' : ''}`}
              onClick={() => setFilterCategory(cat)}
              style={{ textTransform: 'capitalize', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              {cat === 'Videos' ? <><UiIcon name="video" size={13} /> Videos</> : cat}
            </button>
          ))}
        </div>

        <div className="spacer" />

        {/* Upload Actions */}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="btn btn-sm" onClick={() => setUrlModalOpen(true)}>
            + Add by URL
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? 'Processing & Uploading...' : '⬆ Upload Media / .mp4'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,.mp4,.webm,.mov,.ogg"
            style={{ display: 'none' }}
            onChange={handleFileUpload}
          />
        </div>
      </div>

      {/* Media Grid */}
      <div className="card card-pad">
        {filteredItems.length === 0 ? (
          <div className="empty-state" style={{ padding: '60px 20px', textAlign: 'center' }}>
            <Icon name="image" size={40} style={{ color: 'var(--muted-foreground)', marginBottom: '12px' }} />
            <h3>No media assets found</h3>
            <p style={{ color: 'var(--muted-foreground)', fontSize: '13px', margin: '4px 0 16px' }}>
              Upload new images or MP4 videos, or adjust your category filter to see available assets.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
              Upload Media / Video
            </button>
          </div>
        ) : (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
            gap: '16px'
          }}>
            {filteredItems.map(item => {
              const isVid = isVideoItem(item);
              const resolvedUrl = item.url?.startsWith('/uploads/') ? `/api${item.url}` : item.url;
              const imgUrl = item.posterUrl || (!isVid ? resolvedUrl : '');

              return (
                <div
                  key={item.id}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    background: 'var(--surface)',
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    cursor: 'pointer',
                    transition: 'transform 0.15s, box-shadow 0.15s, border-color 0.15s'
                  }}
                  onClick={() => setSelectedItem(item)}
                >
                  <div style={{
                    width: '100%',
                    aspectRatio: '4/3',
                    backgroundColor: isVid ? '#111' : '#f3f4f6',
                    position: 'relative',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    {imgUrl && (
                      <img
                        src={imgUrl}
                        alt={item.name || 'Media asset'}
                        loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    )}
                    {isVid && !item.posterUrl && (
                      <video
                        src={item.url}
                        preload="metadata"
                        muted
                        playsInline
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    )}

                    {isVid && (
                      <div style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: 'rgba(0,0,0,0.3)'
                      }}>
                        <div style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '50%',
                          background: 'rgba(255,255,255,0.9)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
                          paddingLeft: '3px'
                        }}>
                          <span style={{ color: '#111', fontSize: '15px' }}>▶</span>
                        </div>
                      </div>
                    )}

                    <span style={{
                      position: 'absolute',
                      top: '6px',
                      left: '6px',
                      fontSize: '10px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      background: isVid ? '#dc2626' : 'rgba(0,0,0,0.7)',
                      color: '#fff',
                      padding: '2px 6px',
                      borderRadius: '4px'
                    }}>
                      {isVid ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><UiIcon name="video" size={11} /> Video</span> : (item.category || 'Media')}
                    </span>
                  </div>

                  <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
                    <span style={{
                      fontSize: '12.5px',
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      color: 'var(--primary)'
                    }} title={item.name}>
                      {item.name}
                    </span>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--muted-foreground)' }}>
                      <span>{item.size}</span>
                      <span>{item.date}</span>
                    </div>
                  </div>

                  <div style={{
                    padding: '6px 8px',
                    borderTop: '1px solid var(--border)',
                    background: 'var(--canvas)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ fontSize: '11px', height: '24px', padding: '0 8px' }}
                      onClick={(e) => { e.stopPropagation(); copyToClipboard(item.url); }}
                    >
                      Copy Link
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: '24px', height: '24px', padding: 0 }}
                      title="Delete"
                      onClick={(e) => { e.stopPropagation(); handleDelete(item.id); }}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Asset Preview Modal */}
      {selectedItem && (
        <div className="modal-backdrop show" onClick={(e) => { if (e.target === e.currentTarget) setSelectedItem(null); }}>
          <div className="modal" style={{ maxWidth: '720px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {isVideoItem(selectedItem) && (
                  <span style={{ background: '#dc2626', color: '#fff', fontSize: '11px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px' }}>
                    VIDEO
                  </span>
                )}
                <h2 style={{ margin: 0, fontSize: '16px' }}>{selectedItem.name}</h2>
              </div>
              <button type="button" className="icon-btn" onClick={() => setSelectedItem(null)}>
                <Icon name="close" size={16} />
              </button>
            </div>

            <div style={{
              width: '100%',
              maxHeight: '380px',
              borderRadius: '8px',
              overflow: 'hidden',
              background: '#0a0a0a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px'
            }}>
              {isVideoItem(selectedItem) ? (
                <video
                  src={selectedItem.url}
                  poster={selectedItem.posterUrl}
                  controls
                  autoPlay
                  playsInline
                  style={{ maxWidth: '100%', maxHeight: '380px', objectFit: 'contain' }}
                />
              ) : (
                <img
                  src={selectedItem.url}
                  alt={selectedItem.name}
                  style={{ maxWidth: '100%', maxHeight: '380px', objectFit: 'contain' }}
                />
              )}
            </div>

            <div className="form-grid-2" style={{ marginBottom: '16px' }}>
              <div className="field">
                <label>Media URL</label>
                <input value={selectedItem.url} readOnly />
              </div>
              <div className="field">
                <label>Category</label>
                <input value={selectedItem.category || 'General'} readOnly />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button type="button" className="btn btn-danger" onClick={() => handleDelete(selectedItem.id)}>
                Delete Asset
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <a
                  href={selectedItem.url}
                  target="_blank"
                  rel="noreferrer"
                  download={selectedItem.name}
                  className="btn"
                  style={{ textDecoration: 'none' }}
                >
                  Open / Download ↗
                </a>
                <button type="button" className="btn" onClick={() => copyToClipboard(selectedItem.url)}>
                  Copy URL
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setSelectedItem(null)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add External URL Modal */}
      {urlModalOpen && (
        <div className="modal-backdrop show" onClick={(e) => { if (e.target === e.currentTarget) setUrlModalOpen(false); }}>
          <div className="modal" style={{ maxWidth: '520px' }}>
            <h2>Add Media Asset by URL</h2>
            <form onSubmit={handleAddUrl}>
              <div className="field" style={{ marginBottom: '12px' }}>
                <label>Asset Name / Title</label>
                <input
                  value={newUrlData.name}
                  onChange={(e) => setNewUrlData({ ...newUrlData, name: e.target.value })}
                  placeholder="e.g. Brand Film or Summer Banner"
                  required
                />
              </div>

              <div className="field" style={{ marginBottom: '12px' }}>
                <label>Direct Media URL (.mp4, image URL, etc.)</label>
                <input
                  value={newUrlData.url}
                  onChange={(e) => {
                    const url = e.target.value;
                    const isVid = /\.(mp4|webm|mov|ogg|m4v)($|\?)/i.test(url);
                    setNewUrlData({
                      ...newUrlData,
                      url,
                      category: isVid ? 'Videos' : newUrlData.category
                    });
                  }}
                  placeholder="https://... or /videos/..."
                  required
                />
              </div>

              <div className="field" style={{ marginBottom: '16px' }}>
                <label>Category</label>
                <select
                  value={newUrlData.category}
                  onChange={(e) => setNewUrlData({ ...newUrlData, category: e.target.value })}
                >
                  <option value="Videos">Videos</option>
                  <option value="Hero">Hero</option>
                  <option value="Men">Men</option>
                  <option value="Women">Women</option>
                  <option value="Kids">Kids</option>
                  <option value="Products">Products</option>
                  <option value="General">General</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn" onClick={() => setUrlModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save to Library</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
