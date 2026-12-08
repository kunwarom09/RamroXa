'use client';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { money, today, docSubtotal, docVat, docTotal } from '../../../services/formatters';
import { api } from '../../../services/apiClient';
import Icon from '../../../components/admin/Icons';

export default function AdminPurchasesPage() {
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({
    bill: '',
    date: today(),
    supplier: '',
    head: 'Purchases (stock)',
    vatable: true,
    items: [{ desc: '', qty: 1, rate: 0 }]
  });

  const [submitting, setSubmitting] = useState(false);

  const refreshData = async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/admin/purchases');
      const list = res.data?.purchases || res.data?.data || res.data || [];
      const normalized = (Array.isArray(list) ? list : []).map((p, idx) => {
        const rawItems = (p.items && p.items.length) ? p.items : [{ desc: p.head || 'Purchase item', qty: 1, rate: p.subtotal || p.totalAmount || p.total || 0 }];
        const sub = p.subtotal != null ? p.subtotal : rawItems.reduce((a, i) => a + (Number(i.qty || 1) * Number(i.rate || 0)), 0);
        const vat = p.vatAmount != null ? p.vatAmount : (p.vat != null ? p.vat : (p.vatable !== false ? Math.round(sub * 0.13) : 0));
        const total = p.totalAmount != null ? p.totalAmount : (p.total != null ? p.total : (sub + vat));

        return {
          id: p._id || p.id || `p_${idx}`,
          bill: p.billNo || p.bill || `BILL-${500 + idx}`,
          billNo: p.billNo || p.bill || `BILL-${500 + idx}`,
          date: (p.date || p.createdAt || today()).slice(0, 10),
          supplier: p.supplier || 'Supplier',
          head: p.head || 'Purchases (stock)',
          vatable: p.vatable !== false,
          items: rawItems.map(it => ({
            desc: it.desc || it.name || 'Item',
            name: it.name || it.desc || 'Item',
            qty: Number(it.qty) || 1,
            rate: Number(it.rate) || 0
          })),
          subtotal: sub,
          vat,
          total
        };
      });
      setPurchases(normalized);
    } catch (e) {
      console.error('Failed to load purchases from API:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshData();
  }, []);

  const openAddPurchaseModal = () => {
    setEditingId(null);
    setFormData({
      bill: 'BILL-' + (500 + (purchases.length || 0) + 1),
      date: today(),
      supplier: '',
      head: 'Purchases (stock)',
      paymentMethod: 'bank',
      vatable: true,
      items: [{ desc: '', qty: 1, rate: 0 }]
    });
    setModalOpen(true);
  };

  const openEditPurchaseModal = (p) => {
    setEditingId(p.id);
    setFormData({
      bill: p.bill || p.billNo || '',
      date: p.date || today(),
      supplier: p.supplier || '',
      head: p.head || 'Purchases (stock)',
      paymentMethod: p.paymentMethod || (p.paymentStatus === 'unpaid' ? 'credit' : 'bank'),
      vatable: p.vatable !== false,
      items: p.items && p.items.length ? JSON.parse(JSON.stringify(p.items)) : [{ desc: '', qty: 1, rate: 0 }]
    });
    setModalOpen(true);
  };

  const handleLineChange = (index, field, value) => {
    const newItems = [...formData.items];
    newItems[index] = { ...newItems[index], [field]: value };
    setFormData({ ...formData, items: newItems });
  };

  const addLine = () => {
    setFormData({
      ...formData,
      items: [...formData.items, { desc: '', qty: 1, rate: 0 }]
    });
  };

  const removeLine = (index) => {
    if (formData.items.length === 1) return;
    setFormData({
      ...formData,
      items: formData.items.filter((_, i) => i !== index)
    });
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    const validItems = formData.items.filter(i => (i.desc || i.name || '').trim() && Number(i.qty) > 0);
    if (!validItems.length) {
      alert('Add at least one item with description and quantity');
      return;
    }
    const sub = validItems.reduce((acc, i) => acc + (Number(i.qty || 0) * Number(i.rate || 0)), 0);
    const vat = formData.vatable !== false ? Math.round(sub * 0.13) : 0;
    const total = sub + vat;

    const payload = {
      billNo: formData.bill || formData.billNo,
      bill: formData.bill || formData.billNo,
      date: formData.date || today(),
      supplier: formData.supplier,
      supplierPan: formData.supplierPan || '',
      head: formData.head || 'Purchases (stock)',
      paymentMethod: formData.paymentMethod || 'bank',
      paymentStatus: formData.paymentMethod === 'credit' ? 'unpaid' : 'paid',
      vatable: formData.vatable !== false,
      items: validItems.map(it => ({
        name: it.desc || it.name,
        desc: it.desc || it.name,
        sku: it.sku || '',
        qty: Number(it.qty) || 1,
        rate: Number(it.rate) || 0,
        amount: (Number(it.qty) || 1) * (Number(it.rate) || 0)
      })),
      subtotal: sub,
      vatAmount: vat,
      totalAmount: total,
      editingId: editingId || null
    };

    setSubmitting(true);
    try {
      await api.post('/api/admin/purchases', payload);
      setModalOpen(false);
      await refreshData();
    } catch (err) {
      alert('Failed to save purchase bill: ' + (err?.response?.data?.message || err.message || 'Server error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPurchase = async (id, billNo) => {
    const reason = prompt(`Cancel/Void purchase bill ${billNo || id}?\nPlease enter a reason:`, 'Vendor bill cancellation / Voided');
    if (reason === null) return;
    try {
      await api.post(`/api/admin/purchases/${id}/cancel`, { reason });
      await refreshData();
    } catch (e) {
      alert('Failed to cancel purchase: ' + (e?.response?.data?.message || e.message || 'Server error'));
    }
  };

  const filtered = purchases.filter(p =>
    (p.bill || '').toLowerCase().includes(search.toLowerCase()) ||
    (p.supplier || '').toLowerCase().includes(search.toLowerCase()) ||
    (p.head || '').toLowerCase().includes(search.toLowerCase())
  );

  const totalCost = purchases.reduce((sum, p) => sum + (Number(p.subtotal) || 0), 0);
  const totalVat = purchases.reduce((sum, p) => sum + (Number(p.vat) || 0), 0);

  const exportCsv = () => {
    const headers = ['Bill No', 'Date', 'Supplier', 'Expense Head', 'Subtotal', 'VAT', 'Total'];
    const rows = filtered.map(p => [p.bill, p.date, `"${p.supplier}"`, `"${p.head}"`, p.subtotal || 0, p.vat || 0, p.total || 0]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'hipshade-purchase-register.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const calcSubtotal = formData.items.reduce((sum, item) => sum + (Number(item.qty || 0) * Number(item.rate || 0)), 0);
  const calcVat = formData.vatable ? Math.round(calcSubtotal * 0.13) : 0;
  const calcTotal = calcSubtotal + calcVat;

  return (
    <div>
      <div className="page-head">
        <h2>Purchases</h2>
        <p>Supplier bills, stock procurement, and operational expense tracking.</p>
      </div>

      <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <div className="metric">
          <div className="label">Total purchases</div>
          <div className="value">{purchases.length}</div>
        </div>
        <div className="metric">
          <div className="label">Net cost</div>
          <div className="value">{money(totalCost)}</div>
        </div>
        <div className="metric">
          <div className="label">VAT paid</div>
          <div className="value">{money(totalVat)}</div>
        </div>
      </div>

      <div className="toolbar" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <input
          type="text"
          placeholder="Search bill, supplier or head"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: '250px' }}
        />
        <div className="spacer" />
        <Link href="/admin/purchases/returns" className="btn btn-outline" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Icon name="rotateCcw" size={14} /> Debit Notes (Returns)
        </Link>
        <button className="btn" onClick={exportCsv}>Export CSV</button>
        <button className="btn btn-primary" onClick={openAddPurchaseModal}>
          + Add purchase
        </button>
      </div>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Bill No</th>
              <th>Date</th>
              <th>Supplier</th>
              <th>Expense Head</th>
              <th>Payment</th>
              <th className="num">Taxable</th>
              <th className="num">VAT 13%</th>
              <th className="num">Total</th>
              <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length > 0 ? (
              filtered.map(p => (
                <tr key={p.id}>
                  <td><code>{p.bill}</code></td>
                  <td>{p.date}</td>
                  <td>{p.supplier}</td>
                  <td><span className="badge badge-muted">{p.head}</span></td>
                  <td>
                    <span className={`badge ${p.paymentMethod === 'credit' || p.paymentStatus === 'unpaid' ? 'badge-warning' : 'badge-accent'}`}>
                      {p.paymentMethod === 'credit' ? 'Credit' : (p.paymentMethod || 'Paid')}
                    </span>
                  </td>
                  <td className="num">{money(docSubtotal(p))}</td>
                  <td className="num">{money(docVat(p))}</td>
                  <td className="num"><strong>{money(docTotal(p))}</strong></td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <Link
                      href={`/admin/purchases/returns?billNo=${encodeURIComponent(p.bill)}&supplier=${encodeURIComponent(p.supplier)}`}
                      className="icon-btn"
                      title="Return Goods / Create Debit Note"
                      style={{ color: 'var(--accent)' }}
                    >
                      <Icon name="rotateCcw" size={15} />
                    </Link>
                    <button className="icon-btn" title="Edit" onClick={() => openEditPurchaseModal(p)}><Icon name="edit" size={15} /></button>
                    <button
                      className="icon-btn"
                      title={p.status === 'cancelled' ? 'Bill Cancelled' : 'Cancel/Void Purchase'}
                      disabled={p.status === 'cancelled'}
                      style={{ color: p.status === 'cancelled' ? 'var(--muted-foreground)' : '#ef4444' }}
                      onClick={() => handleCancelPurchase(p.id, p.bill)}
                    >
                      <Icon name="x" size={15} />
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan="8"><div className="empty-state">No purchases recorded yet.</div></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="modal-backdrop show" onClick={(e) => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <div className="modal" style={{ maxWidth: '640px' }}>
            <h2>{editingId ? 'Edit Purchase' : 'Add Purchase'}</h2>
            <form onSubmit={handleSave}>
              <div className="form-grid-2">
                <div className="field">
                  <label>Bill No</label>
                  <input
                    value={formData.bill}
                    onChange={(e) => setFormData({ ...formData, bill: e.target.value })}
                    required
                  />
                </div>
                <div className="field">
                  <label>Date</label>
                  <input
                    type="date"
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    required
                  />
                </div>
                <div className="field">
                  <label>Supplier</label>
                  <input
                    value={formData.supplier}
                    onChange={(e) => setFormData({ ...formData, supplier: e.target.value })}
                    placeholder="Supplier name"
                    required
                  />
                </div>
                <div className="field">
                  <label>Expense Head</label>
                  <select
                    value={formData.head}
                    onChange={(e) => setFormData({ ...formData, head: e.target.value })}
                  >
                    <option>Purchases (stock)</option>
                    <option>Freight and delivery</option>
                    <option>Rent</option>
                    <option>Salaries</option>
                    <option>Utilities</option>
                    <option>Marketing</option>
                    <option>Other expenses</option>
                  </select>
                </div>
                <div className="field">
                  <label>Payment Method</label>
                  <select
                    value={formData.paymentMethod || 'bank'}
                    onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value })}
                  >
                    <option value="bank">Bank / Transfer</option>
                    <option value="cash">Cash</option>
                    <option value="credit">Credit (उधारो / Accounts Payable)</option>
                  </select>
                  {formData.paymentMethod === 'credit' && (
                    <div style={{ fontSize: '11px', color: '#eab308', marginTop: '4px' }}>
                      ⓘ Posted as Unpaid (Credits Accounts Payable)
                    </div>
                  )}
                </div>
              </div>

              <div className="field">
                <label>Items</label>
                {formData.items.map((item, idx) => (
                  <div key={idx} className="line-row" style={{ marginBottom: '8px' }}>
                    <input
                      placeholder="Item description"
                      value={item.desc}
                      onChange={(e) => handleLineChange(idx, 'desc', e.target.value)}
                      required
                    />
                    <input
                      type="number"
                      placeholder="Qty"
                      value={item.qty}
                      onChange={(e) => handleLineChange(idx, 'qty', Number(e.target.value))}
                      required
                    />
                    <input
                      type="number"
                      placeholder="Rate (NPR)"
                      value={item.rate}
                      onChange={(e) => handleLineChange(idx, 'rate', Number(e.target.value))}
                      required
                    />
                    <div className="lt">{money(item.qty * item.rate)}</div>
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => removeLine(idx)}>✕</button>
                  </div>
                ))}
                <button type="button" className="btn btn-sm" onClick={addLine}>+ Add line</button>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', margin: '10px 0' }}>
                <input
                  type="checkbox"
                  checked={formData.vatable}
                  onChange={(e) => setFormData({ ...formData, vatable: e.target.checked })}
                /> VAT applicable (13%)
              </label>

              <div className="totals-box">
                <div><span>Taxable amount</span><span>{money(calcSubtotal)}</span></div>
                <div><span>VAT (13%)</span><span>{money(calcVat)}</span></div>
                <div className="grand"><span>Total</span><span>{money(calcTotal)}</span></div>
              </div>

              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '18px' }}>
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Saving...' : 'Save purchase'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

