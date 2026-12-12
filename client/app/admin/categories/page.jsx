'use client';
import React, { useState, useEffect } from 'react';
import { slugify } from '../../../services/formatters';
import { api } from '../../../services/apiClient';
import Icon from '../../../components/admin/Icons';

export default function AdminCategoriesPage() {
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState(null);
  const [draggedCatId, setDraggedCatId] = useState(null);
  const [dragOverInfo, setDragOverInfo] = useState(null); // { id, pos: 'before' | 'after' }
  const [savingOrder, setSavingOrder] = useState(false);
  const [hasUnsavedOrder, setHasUnsavedOrder] = useState(false);
  const [orderSavedMsg, setOrderSavedMsg] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    parentId: '',
    sortOrder: 0,
    status: 'active',
    featured: false,
    visible: true,
    description: '',
    image: '',
    banner: '',
    icon: '',
    metaTitle: '',
    metaDesc: ''
  });

  const refreshData = async () => {
    setLoading(true);
    try {
      const [catRes, prodRes] = await Promise.all([
        api.get('/api/categories'),
        api.get('/api/admin/products?limit=500&slim=1')
      ]);
      setCategories(catRes.data || []);
      setProducts(prodRes.data?.products || prodRes.data || []);
    } catch (e) {
      console.error('Failed to load categories from API:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setMounted(true);
    refreshData();
  }, []);

  const getCatChildren = (parentId) => {
    return categories
      .filter(c => (c.parentId || null) === (parentId || null))
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  };

  const getCatDescendants = (catId) => {
    const out = [];
    const walk = (pid) => {
      getCatChildren(pid).forEach(c => {
        out.push(c.id);
        walk(c.id);
      });
    };
    walk(catId);
    return out;
  };

  const productCountInCat = (catId, includeChildren) => {
    const ids = [catId, ...(includeChildren ? getCatDescendants(catId) : [])];
    return products.filter(p => ids.includes(p.categoryId)).length;
  };

  const getCatFlat = () => {
    const out = [];
    const walk = (pid, depth) => {
      getCatChildren(pid).forEach(c => {
        out.push({ cat: c, depth });
        walk(c.id, depth + 1);
      });
    };
    walk(null, 0);
    return out;
  };

  const openNewCategoryModal = () => {
    setEditingCat(null);
    setFormData({
      name: '',
      slug: '',
      parentId: '',
      sortOrder: categories.length,
      status: 'active',
      featured: false,
      visible: true,
      description: '',
      image: '',
      banner: '',
      icon: '',
      metaTitle: '',
      metaDesc: ''
    });
    setModalOpen(true);
  };

  const openEditCategoryModal = (cat) => {
    setEditingCat(cat);
    setFormData({
      name: cat.name || '',
      slug: cat.slug || '',
      parentId: cat.parentId || '',
      sortOrder: cat.sortOrder || 0,
      status: cat.status || 'active',
      featured: !!cat.featured,
      visible: cat.visible !== false,
      description: cat.description || '',
      image: cat.image || '',
      banner: cat.banner || '',
      icon: cat.icon || '',
      metaTitle: cat.metaTitle || '',
      metaDesc: cat.metaDesc || ''
    });
    setModalOpen(true);
  };

  const handleNameChange = (val) => {
    const autoSlug = slugify ? slugify(val) : val.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    setFormData(prev => ({
      ...prev,
      name: val,
      slug: editingCat ? prev.slug : autoSlug
    }));
  };

  const persistCategoryOrder = async (updatedList, changedIds) => {
    setSavingOrder(true);
    setOrderSavedMsg('');
    try {
      const toSave = updatedList.filter((c) => changedIds.includes(c.id));
      await Promise.all(
        toSave.map((c) =>
          api.put(`/api/admin/categories/${c.id}`, {
            sortOrder: c.sortOrder,
            parentId: c.parentId || null
          })
        )
      );
      setHasUnsavedOrder(false);
      setOrderSavedMsg('Order saved');
      setTimeout(() => setOrderSavedMsg(''), 2500);
    } catch (err) {
      console.error('Failed to persist category order:', err);
    } finally {
      setSavingOrder(false);
    }
  };

  const handleSaveOrder = async () => {
    // Normalize sortOrder (0, 1, 2...) across every sibling group in the tree and persist all
    const parentIds = Array.from(new Set(categories.map((c) => c.parentId || null)));
    const orderMap = new Map();
    parentIds.forEach((pid) => {
      getCatChildren(pid).forEach((c, idx) => {
        orderMap.set(c.id, { sortOrder: idx, parentId: c.parentId || null });
      });
    });
    const updated = categories.map((c) =>
      orderMap.has(c.id) ? { ...c, ...orderMap.get(c.id) } : c
    );
    setCategories(updated);
    await persistCategoryOrder(updated, updated.map((c) => c.id));
  };

  const handleMove = (id, dir) => {
    const cat = categories.find(c => c.id === id);
    if (!cat) return;
    const sibs = [...getCatChildren(cat.parentId)];
    const idx = sibs.findIndex(s => s.id === id);
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= sibs.length) return;

    const [moved] = sibs.splice(idx, 1);
    sibs.splice(targetIdx, 0, moved);

    const newOrderMap = new Map(sibs.map((s, i) => [s.id, i]));
    const updated = categories.map((c) =>
      newOrderMap.has(c.id) ? { ...c, sortOrder: newOrderMap.get(c.id) } : c
    );
    setCategories(updated);
    setHasUnsavedOrder(true);
    persistCategoryOrder(updated, sibs.map((s) => s.id));
  };

  const handleDragStart = (e, cat) => {
    setDraggedCatId(cat.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', cat.id);
  };

  const handleDragOver = (e, targetCat) => {
    e.preventDefault();
    if (!draggedCatId || draggedCatId === targetCat.id) return;
    const descendants = getCatDescendants(draggedCatId);
    if (descendants.includes(targetCat.id)) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const pos = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
    if (!dragOverInfo || dragOverInfo.id !== targetCat.id || dragOverInfo.pos !== pos) {
      setDragOverInfo({ id: targetCat.id, pos });
    }
  };

  const handleDrop = (e, targetCat) => {
    e.preventDefault();
    const sourceId = draggedCatId || e.dataTransfer.getData('text/plain');
    const pos = dragOverInfo?.pos || 'before';
    setDraggedCatId(null);
    setDragOverInfo(null);

    if (!sourceId || sourceId === targetCat.id) return;
    const descendants = getCatDescendants(sourceId);
    if (descendants.includes(targetCat.id)) return;

    const sourceCat = categories.find((c) => c.id === sourceId);
    if (!sourceCat) return;

    const targetParentId = targetCat.parentId || null;
    const oldParentId = sourceCat.parentId || null;

    // Build target sibling list without sourceCat, then insert before/after targetCat
    const targetSibs = getCatChildren(targetParentId).filter((c) => c.id !== sourceId);
    const targetIdx = targetSibs.findIndex((c) => c.id === targetCat.id);
    const insertIdx = pos === 'after' ? targetIdx + 1 : targetIdx;
    const movedCat = { ...sourceCat, parentId: targetParentId };
    targetSibs.splice(Math.max(0, insertIdx), 0, movedCat);

    const newOrderMap = new Map(targetSibs.map((c, i) => [c.id, { sortOrder: i, parentId: targetParentId }]));
    const changedIds = targetSibs.map((c) => c.id);

    // Also re-index old siblings if moved across parents
    if (oldParentId !== targetParentId) {
      const oldSibs = getCatChildren(oldParentId).filter((c) => c.id !== sourceId);
      oldSibs.forEach((c, i) => {
        newOrderMap.set(c.id, { sortOrder: i, parentId: oldParentId });
        changedIds.push(c.id);
      });
    }

    const updated = categories.map((c) =>
      newOrderMap.has(c.id) ? { ...c, ...newOrderMap.get(c.id) } : c
    );
    setCategories(updated);
    setHasUnsavedOrder(true);
    persistCategoryOrder(updated, Array.from(new Set(changedIds)));
  };

  const handleDragEnd = () => {
    setDraggedCatId(null);
    setDragOverInfo(null);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) return;
    const parentVal = formData.parentId || null;

    try {
      if (editingCat) {
        await api.put(`/api/admin/categories/${editingCat.id}`, { ...formData, parentId: parentVal });
      } else {
        await api.post('/api/admin/categories', {
          id: 'c_' + (formData.slug || Date.now().toString(36)),
          ...formData,
          parentId: parentVal
        });
      }
      setModalOpen(false);
      refreshData();
    } catch (err) {
      console.error('Failed to save category in MongoDB:', err);
      // Update locally in UI state as fallback
      setCategories(prev => editingCat ? prev.map(c => c.id === editingCat.id ? { ...c, ...formData } : c) : [...prev, { id: 'c_' + Date.now().toString(36), ...formData }]);
      setModalOpen(false);
    }
  };

  const handleDelete = async (id) => {
    const used = productCountInCat(id, true);
    let msg = 'Delete this category?';
    if (used) msg += `\n${used} product(s) in this branch will become uncategorised.`;
    if (!confirm(msg)) return;

    try {
      await api.delete(`/api/admin/categories/${id}`);
      refreshData();
    } catch (err) {
      console.error('Failed to delete category in MongoDB:', err);
      setCategories(prev => prev.filter(c => c.id !== id));
    }
  };

  const exportCsv = () => {
    const headers = ['Category', 'Slug', 'Products (Direct)', 'Products (Total)', 'Featured', 'Visibility', 'Status'];
    const rows = getCatFlat().map(n => {
      const c = n.cat;
      const own = productCountInCat(c.id, false);
      const deep = productCountInCat(c.id, true);
      return [
        `"${'  '.repeat(n.depth)}${c.name}"`,
        c.slug,
        own,
        deep,
        c.featured ? 'Yes' : 'No',
        c.visible !== false ? 'Yes' : 'No',
        c.status
      ];
    });
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'hipshade-categories.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const flatList = getCatFlat();
  const blockedIds = editingCat ? [editingCat.id, ...getCatDescendants(editingCat.id)] : [];

  return (
    <div>
      <div className="page-head">
        <h2>Categories</h2>
        <p>Unlimited-depth tree. Drag and drop rows (or use arrows) to reorder; the storefront nav follows this structure.{savingOrder ? ' Saving order...' : ''}</p>
      </div>

      <div className="toolbar">
        {orderSavedMsg && (
          <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#16a34a' }}>
            ✓ {orderSavedMsg}
          </span>
        )}
        <div className="spacer" />
        <button
          type="button"
          className={`btn ${hasUnsavedOrder ? 'btn-primary' : ''}`}
          onClick={handleSaveOrder}
          disabled={savingOrder}
        >
          {savingOrder ? 'Saving...' : 'Save Order'}
        </button>
        <button className="btn" onClick={exportCsv}>Export CSV</button>
        <button className="btn btn-primary" onClick={openNewCategoryModal}>
          + New category
        </button>
      </div>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th>Slug</th>
              <th className="num">Products</th>
              <th>Featured</th>
              <th>Visibility</th>
              <th>Status</th>
              <th style={{ width: '140px', textAlign: 'right' }}></th>
            </tr>
          </thead>
          <tbody>
            {flatList.length > 0 ? (
              flatList.map(n => {
                const c = n.cat;
                const indent = n.depth * 22;
                const own = productCountInCat(c.id, false);
                const deep = productCountInCat(c.id, true);

                const isDragging = draggedCatId === c.id;
                const isDropBefore = dragOverInfo?.id === c.id && dragOverInfo?.pos === 'before';
                const isDropAfter = dragOverInfo?.id === c.id && dragOverInfo?.pos === 'after';

                return (
                  <tr
                    key={c.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, c)}
                    onDragOver={(e) => handleDragOver(e, c)}
                    onDrop={(e) => handleDrop(e, c)}
                    onDragEnd={handleDragEnd}
                    style={{
                      opacity: isDragging ? 0.45 : 1,
                      cursor: 'grab',
                      boxShadow: isDropBefore
                        ? 'inset 0 2px 0 0 #2563eb'
                        : isDropAfter
                          ? 'inset 0 -2px 0 0 #2563eb'
                          : 'none',
                      transition: 'opacity 0.15s ease'
                    }}
                  >
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', paddingLeft: `${indent}px` }}>
                        <span
                          title="Drag to reorder"
                          style={{
                            color: 'var(--muted-foreground)',
                            marginRight: '8px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            cursor: 'grab',
                            opacity: 0.65
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <circle cx="9" cy="5" r="1.7" />
                            <circle cx="15" cy="5" r="1.7" />
                            <circle cx="9" cy="12" r="1.7" />
                            <circle cx="15" cy="12" r="1.7" />
                            <circle cx="9" cy="19" r="1.7" />
                            <circle cx="15" cy="19" r="1.7" />
                          </svg>
                        </span>
                        {n.depth > 0 && (
                          <span style={{ color: 'var(--muted-foreground)', marginRight: '8px', fontSize: '13px', fontFamily: 'monospace' }}>
                            └
                          </span>
                        )}
                        <span style={{ fontWeight: 500 }}>{c.name}</span>
                      </div>
                    </td>
                    <td style={{ color: 'var(--muted-foreground)' }}>{c.slug}</td>
                    <td className="num">
                      {own}
                      {deep !== own && (
                        <span style={{ color: 'var(--muted-foreground)' }}> ({deep})</span>
                      )}
                    </td>
                    <td>
                      {c.featured ? (
                        <span className="badge badge-accent">featured</span>
                      ) : (
                        <span style={{ color: 'var(--muted-foreground)' }}>&mdash;</span>
                      )}
                    </td>
                    <td>
                      {c.visible !== false ? (
                        <span className="badge badge-success">visible</span>
                      ) : (
                        <span className="badge badge-muted">hidden</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${c.status === 'active' ? 'badge-success' : 'badge-muted'}`}>
                        {c.status}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="icon-btn" title="Move up" onClick={() => handleMove(c.id, -1)}>
                        <Icon name="arrowUp" size={14} />
                      </button>
                      <button className="icon-btn" title="Move down" onClick={() => handleMove(c.id, 1)}>
                        <Icon name="arrowDown" size={14} />
                      </button>
                      <button className="icon-btn" title="Edit" onClick={() => openEditCategoryModal(c)}>
                        <Icon name="edit" size={14} />
                      </button>
                      <button className="icon-btn" title="Delete" onClick={() => handleDelete(c.id)}>
                        <Icon name="trash" size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="7"><div className="empty-state">{mounted ? 'No categories yet.' : 'Loading categories...'}</div></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="modal-backdrop show" onClick={(e) => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <div className="modal">
            <h2>{editingCat ? 'Edit category' : 'New category'}</h2>
            <form onSubmit={handleSave}>
              <div className="form-grid-2">
                <div className="field">
                  <label>Name</label>
                  <input
                    value={formData.name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="e.g. Menswear"
                    required
                  />
                </div>
                <div className="field">
                  <label>Slug</label>
                  <input
                    value={formData.slug}
                    onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                    placeholder="menswear"
                    required
                  />
                </div>
                <div className="field">
                  <label>Parent category</label>
                  <select
                    value={formData.parentId}
                    onChange={(e) => setFormData({ ...formData, parentId: e.target.value })}
                  >
                    <option value="">None (top level)</option>
                    {flatList
                      .filter(n => !blockedIds.includes(n.cat.id))
                      .map(n => (
                        <option key={n.cat.id} value={n.cat.id}>
                          {'\u2014 '.repeat(n.depth)}{n.cat.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="field">
                  <label>Sort order</label>
                  <input
                    type="number"
                    value={formData.sortOrder}
                    onChange={(e) => setFormData({ ...formData, sortOrder: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>Category image URL</label>
                  <input
                    value={formData.image}
                    onChange={(e) => setFormData({ ...formData, image: e.target.value })}
                    placeholder="Optional"
                  />
                </div>
                <div className="field">
                  <label>Banner image URL</label>
                  <input
                    value={formData.banner}
                    onChange={(e) => setFormData({ ...formData, banner: e.target.value })}
                    placeholder="Optional"
                  />
                </div>
                <div className="field">
                  <label>Icon</label>
                  <input
                    value={formData.icon}
                    onChange={(e) => setFormData({ ...formData, icon: e.target.value })}
                    placeholder="Optional"
                  />
                </div>
                <div className="field">
                  <label>Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div className="field">
                  <label>Meta title</label>
                  <input
                    value={formData.metaTitle}
                    onChange={(e) => setFormData({ ...formData, metaTitle: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Meta description</label>
                  <input
                    value={formData.metaDesc}
                    onChange={(e) => setFormData({ ...formData, metaDesc: e.target.value })}
                  />
                </div>
              </div>
              <div className="field">
                <label>Description</label>
                <textarea
                  rows="2"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>
              <div className="checkbox-row" style={{ marginBottom: '16px' }}>
                <label>
                  <input
                    type="checkbox"
                    checked={formData.featured}
                    onChange={(e) => setFormData({ ...formData, featured: e.target.checked })}
                  /> Featured category
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={formData.visible}
                    onChange={(e) => setFormData({ ...formData, visible: e.target.checked })}
                  /> Visible in navigation
                </label>
              </div>
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save category</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
