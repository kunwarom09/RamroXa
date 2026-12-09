'use client';
import React, { useState, useRef } from 'react';
import { api } from '../../services/apiClient';
import UiIcon from '../UiIcon';

/**
 * RFC-4180 compliant CSV parser (handles quoted commas, newlines, escaped quotes, BOM).
 */
function parseCsvText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentField);
        currentField = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else {
        currentField += ch;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const nonEmptyRows = rows.filter((r) => r.some((cell) => String(cell || '').trim() !== ''));
  if (nonEmptyRows.length < 2) return [];

  const rawHeaders = nonEmptyRows[0].map((h) => String(h || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const headerMap = {
    name: 'name',
    productname: 'name',
    title: 'name',
    master: 'name',
    sku: 'sku',
    mastersku: 'sku',
    slug: 'slug',
    category: 'category',
    categoryid: 'categoryId',
    brand: 'brand',
    gender: 'gender',
    season: 'season',
    price: 'price',
    pricenpr: 'price',
    sellingprice: 'price',
    baseprice: 'basePrice',
    mrp: 'mrp',
    compareatmrp: 'mrp',
    compareprice: 'mrp',
    cost: 'cost',
    costprice: 'cost',
    stock: 'stock',
    stockquantity: 'stock',
    qty: 'stock',
    quantity: 'stock',
    initialstock: 'stock',
    colors: 'colors',
    colours: 'colors',
    color: 'colors',
    colour: 'colors',
    sizes: 'sizes',
    size: 'sizes',
    status: 'status',
    tags: 'tags',
    description: 'description',
    desc: 'description',
    images: 'images',
    image: 'images',
    imageurl: 'images',
    imageurls: 'images',
    mainimage: 'main_image',
    featured: 'featured',
    trending: 'trending',
    newarrival: 'newArrival',
    bestselling: 'bestSelling'
  };

  return nonEmptyRows.slice(1).map((cols) => {
    const obj = {};
    rawHeaders.forEach((hdr, i) => {
      const targetKey = headerMap[hdr];
      if (targetKey) {
        const val = cols[i] !== undefined ? String(cols[i]).trim() : '';
        if (val !== '') obj[targetKey] = val;
      }
    });
    return obj;
  });
}

const SAMPLE_CSV = [
  'name,sku,category,brand,gender,price,mrp,cost,stock,colors,sizes,status,tags,description,images',
  '"Retro Oval Polarized Sunglasses",HPS-EYE-101,Eyewear,Hipshade,Unisex,1850,2400,900,25,"Black, Brown",,published,"sunglasses, uv400, polarized","UV400 polarized oval sunglasses with lightweight frame.",',
  '"Classic Canvas Cap",HPS-ACC-102,Accessories,Hipshade,Unisex,950,1200,450,40,"Black, Khaki, Navy",,published,"cap, headwear","Breathable 6-panel cotton twill cap with adjustable strap.",'
].join('\n');

const SAMPLE_JSON = JSON.stringify(
  [
    {
      name: 'Retro Oval Polarized Sunglasses',
      sku: 'HPS-EYE-101',
      category: 'Eyewear',
      brand: 'Hipshade',
      gender: 'Unisex',
      price: 1850,
      mrp: 2400,
      cost: 900,
      stock: 25,
      colors: ['Black', 'Brown'],
      status: 'published',
      tags: ['sunglasses', 'uv400', 'polarized'],
      description: 'UV400 polarized oval sunglasses with lightweight frame.'
    },
    {
      name: 'Classic Canvas Cap',
      sku: 'HPS-ACC-102',
      category: 'Accessories',
      brand: 'Hipshade',
      gender: 'Unisex',
      price: 950,
      mrp: 1200,
      cost: 450,
      stock: 40,
      colors: ['Black', 'Khaki', 'Navy'],
      status: 'published',
      tags: ['cap', 'headwear'],
      description: 'Breathable 6-panel cotton twill cap with adjustable strap.'
    }
  ],
  null,
  2
);

export default function BulkProductImportModal({ isOpen, onClose, categories = [], onSuccess }) {
  const [fileName, setFileName] = useState('');
  const [parsedItems, setParsedItems] = useState([]);
  const [parseError, setParseError] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const fileRef = useRef(null);

  if (!isOpen) return null;

  const resolveCategoryLabel = (item) => {
    const raw = String(item.categoryId || item.category || '').trim();
    if (!raw) return 'Default (Accessories)';
    const lower = raw.toLowerCase();
    const matched = categories.find(
      (c) =>
        String(c.id || '').toLowerCase() === lower ||
        String(c.slug || '').toLowerCase() === lower ||
        String(c.name || '').toLowerCase() === lower
    );
    return matched ? matched.name : `${raw} (new)`;
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setParseError('');
    setImportResult(null);

    try {
      const text = await file.text();
      const lower = file.name.toLowerCase();
      let items = [];
      if (lower.endsWith('.json')) {
        const json = JSON.parse(text);
        items = Array.isArray(json) ? json : (json.products || json.items || json.data || []);
      } else if (lower.endsWith('.csv')) {
        items = parseCsvText(text);
      } else {
        throw new Error('Please upload a .csv or .json file.');
      }

      if (!Array.isArray(items) || items.length === 0) {
        throw new Error('No product rows found in the uploaded file.');
      }

      setParsedItems(items);
    } catch (err) {
      setParsedItems([]);
      setParseError(err.message || 'Failed to parse file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const downloadTemplate = (type) => {
    const isJson = type === 'json';
    const blob = new Blob([isJson ? SAMPLE_JSON : SAMPLE_CSV], {
      type: isJson ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isJson ? 'hipshade-bulk-products-sample.json' : 'hipshade-bulk-products-sample.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImport = async () => {
    if (!parsedItems.length) return;
    setImporting(true);
    setParseError('');
    setImportResult(null);
    try {
      const res = await api.post('/api/admin/products/bulk-import', { products: parsedItems });
      const data = res?.data || res;
      setImportResult(data);
      if (data?.createdCount > 0 && onSuccess) {
        onSuccess(data);
      }
    } catch (err) {
      setParseError(err.message || 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '820px', width: '94%', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
          <div>
            <h2 style={{ margin: 0 }}>Bulk Import Master Products</h2>
            <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--muted-foreground)' }}>
              Upload a <strong>.csv</strong> or <strong>.json</strong> file to create multiple products with exact prices, categories, stock, colours, and sizes.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Close">
            &times;
          </button>
        </div>

        {/* Sample Templates Bar */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '12px' }}>
          <span style={{ fontSize: '12px', color: 'var(--muted-foreground)', fontWeight: 600 }}>Templates:</span>
          <button type="button" className="btn btn-sm" onClick={() => downloadTemplate('csv')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <UiIcon name="download" size={13} /> Sample CSV
          </button>
          <button type="button" className="btn btn-sm" onClick={() => downloadTemplate('json')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <UiIcon name="download" size={13} /> Sample JSON
          </button>
        </div>

        {/* File Picker */}
        <div
          onClick={() => fileRef.current?.click()}
          style={{
            border: '2px dashed var(--border)',
            borderRadius: '10px',
            padding: '20px',
            textAlign: 'center',
            cursor: 'pointer',
            background: 'var(--canvas)',
            marginBottom: '14px'
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />
          <div style={{ fontWeight: 600, fontSize: '13.5px' }}>
            {fileName ? `Selected: ${fileName}` : 'Click to choose a .CSV or .JSON file'}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--muted-foreground)', marginTop: '4px' }}>
            Columns supported: name, sku, category, brand, gender, price (NPR), mrp, cost, stock, colors, sizes, status, tags, description, images
          </div>
        </div>

        {parseError && (
          <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', border: '1px solid #ef4444', color: '#dc2626', fontSize: '12.5px', marginBottom: '12px' }}>
            {parseError}
          </div>
        )}

        {importResult && (
          <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(16,185,129,0.1)', border: '1px solid #10b981', color: '#065f46', fontSize: '12.5px', marginBottom: '12px' }}>
            <strong>Import Complete:</strong> {importResult.createdCount} created
            {importResult.failedCount > 0 ? `, ${importResult.failedCount} failed` : ''}.
            {importResult.errors && importResult.errors.length > 0 && (
              <ul style={{ margin: '6px 0 0 18px', color: '#dc2626' }}>
                {importResult.errors.slice(0, 5).map((er, i) => (
                  <li key={i}>Row {er.index} ({er.name || 'Unnamed'}): {er.error}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Preview Table */}
        {parsedItems.length > 0 && (
          <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--border)', borderRadius: '8px', marginBottom: '14px' }}>
            <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--muted)', textAlign: 'left' }}>
                  <th style={{ padding: '8px 10px' }}>#</th>
                  <th style={{ padding: '8px 10px' }}>Product Name</th>
                  <th style={{ padding: '8px 10px' }}>SKU</th>
                  <th style={{ padding: '8px 10px' }}>Category</th>
                  <th style={{ padding: '8px 10px' }}>Price (NPR)</th>
                  <th style={{ padding: '8px 10px' }}>Stock</th>
                  <th style={{ padding: '8px 10px' }}>Colours / Sizes</th>
                  <th style={{ padding: '8px 10px' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {parsedItems.slice(0, 50).map((it, idx) => {
                  const colStr = Array.isArray(it.colors || it.colours)
                    ? (it.colors || it.colours).join(', ')
                    : (it.colors || it.colours || it.color || it.colour || '');
                  const szStr = Array.isArray(it.sizes || it.size)
                    ? (it.sizes || it.size).join(', ')
                    : (it.sizes || it.size || '');
                  const varSummary = [szStr && `Sizes: ${szStr}`, colStr && `Colours: ${colStr}`].filter(Boolean).join(' | ') || 'Default';
                  return (
                    <tr key={idx} style={{ borderTop: '1px solid var(--border)' }}>
                      <td style={{ padding: '7px 10px', color: 'var(--muted-foreground)' }}>{idx + 1}</td>
                      <td style={{ padding: '7px 10px', fontWeight: 500 }}>{it.product_name || it.name || it.title || <span style={{ color: '#dc2626' }}>Missing name</span>}</td>
                      <td style={{ padding: '7px 10px' }}><code>{it.master_sku || it.sku || 'Auto'}</code></td>
                      <td style={{ padding: '7px 10px' }}>{resolveCategoryLabel(it)}</td>
                      <td style={{ padding: '7px 10px' }}>{it.price_npr ?? it.price ?? (it.basePrice ? Math.round(it.basePrice / 100) : 0)}</td>
                      <td style={{ padding: '7px 10px' }}>{it.stock_quantity ?? it.stock ?? it.initialStock ?? 0}</td>
                      <td style={{ padding: '7px 10px', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{varSummary}</td>
                      <td style={{ padding: '7px 10px' }}>{it.status || 'published'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {parsedItems.length > 50 && (
              <div style={{ padding: '8px 10px', fontSize: '11.5px', color: 'var(--muted-foreground)', borderTop: '1px solid var(--border)' }}>
                Showing first 50 of {parsedItems.length} products. All {parsedItems.length} will be imported.
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!parsedItems.length || importing}
            onClick={handleImport}
          >
            {importing ? 'Importing...' : `Import ${parsedItems.length || 0} Product(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
