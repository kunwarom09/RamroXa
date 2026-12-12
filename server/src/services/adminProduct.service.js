import mongoose from 'mongoose';
import { Product, Variant, Inventory, StockMove, Category } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/regex.js';
import { BAG_CAPACITY_CONFIG, BAG_SIZE_KEYS, getBagCapacityRange, getBagCapacityOptions, isValidBagCapacity, formatBagCapacity } from '../config/bagCapacityConfig.js';
import crypto from 'crypto';

export function sanitizeText(str) {
  if (!str) return null;
  return String(str).replace(/[<>]/g, '').trim();
}

export async function isBagCategory(categoryId) {
  if (!categoryId) return false;
  if (categoryId === 'c_bags' || categoryId === 'bags') return true;
  const cat = await Category.findOne({
    $or: [
      { id: categoryId },
      { slug: categoryId },
      ...(mongoose.Types.ObjectId.isValid(categoryId) ? [{ _id: categoryId }] : [])
    ]
  }).lean();
  return !!(cat && (cat.slug === 'bags' || (cat.name || '').toLowerCase() === 'bags' || cat.id === 'c_bags'));
}

export async function validateAndSanitizeVariants(categoryId, variants) {
  if (!variants || !Array.isArray(variants)) return;
  const isBags = await isBagCategory(categoryId);

  for (const v of variants) {
    const optSize = v.options?.Size || v.options?.size || (v.options instanceof Map ? (v.options.get('Size') || v.options.get('size')) : null);
    const isSize = !!optSize || /(^|:|\s)Size/i.test(v.name || '');

    if (v.capacity !== undefined && v.capacity !== null) {
      v.capacity = sanitizeText(v.capacity);
    }

    if (isBags && isSize) {
      const cleanName = String(v.name || optSize || '').replace(/^((Size|UK Size|Variant):\s*)+/gi, '').trim();
      const range = getBagCapacityRange(cleanName);

      if (!v.capacity || !String(v.capacity).trim()) {
        throw ApiError.badRequest(`Capacity is required for each size variant when category is Bags. Missing on: '${cleanName || 'Size'}'.`);
      }

      if (!range) {
        throw ApiError.badRequest(`Invalid size variant '${cleanName}' for Bags. Allowed sizes are S, M, L, XL.`);
      }

      if (!isValidBagCapacity(cleanName, v.capacity)) {
        throw ApiError.badRequest(`Capacity '${v.capacity}' for size '${cleanName}' is out of range. Must be a single value between ${range.min} L and ${range.max} L.`);
      }

      v.capacity = formatBagCapacity(v.capacity);
    }

    const subList = v.subVariants || v.subvariants || [];
    for (const sv of subList) {
      if (sv.capacity !== undefined && sv.capacity !== null) {
        sv.capacity = sanitizeText(sv.capacity);
      } else if (v.capacity) {
        sv.capacity = v.capacity;
      }
      if (isBags && isSize && sv.capacity) {
        sv.capacity = formatBagCapacity(sv.capacity);
      }
    }
  }
}

export function categoryPrefix(catId) {
  if (!catId) return 'GEN';
  return String(catId).replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'GEN';
}

export async function ensureUniqueVariantSku(baseSkuCandidate, currentVariantId = null, usedSkusInBatch = new Set()) {
  let cleanBase = String(baseSkuCandidate || 'SKU').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-').replace(/--+/g, '-');
  if (!cleanBase || cleanBase === '-') cleanBase = 'SKU';
  let candidate = cleanBase;
  let counter = 1;

  while (
    usedSkusInBatch.has(candidate) ||
    (await Variant.findOne({ sku: candidate, ...(currentVariantId ? { id: { $ne: currentVariantId } } : {}) }))
  ) {
    counter++;
    candidate = `${cleanBase}-${counter}`;
  }

  usedSkusInBatch.add(candidate);
  return candidate;
}

export async function findProduct(productId) {
  if (!productId) return null;
  if (mongoose.Types.ObjectId.isValid(productId) && String(new mongoose.Types.ObjectId(productId)) === String(productId)) {
    const byId = await Product.findById(productId);
    if (byId && !byId.deletedAt) return byId;
  }
  return Product.findOne({ $or: [{ id: productId }, { slug: productId }], deletedAt: null });
}

export async function listAdminProducts(query = {}) {
  const {
    q,
    search,
    category,
    categoryId,
    status,
    page = 1,
    limit = 50,
    all,
    slim
  } = query;
  const isSlim = slim === '1' || slim === 'true' || slim === true;
  const filter = { deletedAt: null };

  if (status && status !== 'all') {
    filter.status = status;
  }

  const cat = category || categoryId;
  if (cat && cat !== 'all') {
    filter.categoryId = cat;
  }

  const searchTerm = (search !== undefined && search !== null && search !== '') ? search : q;
  if (searchTerm && typeof searchTerm === 'string' && searchTerm.trim()) {
    const escaped = escapeRegex(searchTerm.trim());
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { sku: { $regex: escaped, $options: 'i' } },
      { brand: { $regex: escaped, $options: 'i' } }
    ];
  }

  const isAll = all === 'true' || all === true;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  let limitNum = parseInt(limit, 10);
  if (isNaN(limitNum) || limitNum < 1) limitNum = 50;
  if (!isAll) {
    limitNum = Math.min(100, limitNum);
  }

  const skip = isAll ? 0 : (pageNum - 1) * limitNum;
  const take = isAll ? 0 : limitNum;

  let queryBuilder = Product.find(filter).sort({ createdAt: -1, id: -1, _id: -1 });
  if (!isAll) {
    queryBuilder = queryBuilder.skip(skip).limit(take);
  }

  const hasExtraFilter = Object.keys(filter).length > 1;
  const [products, total, variantsTotal] = await Promise.all([
    queryBuilder.lean(),
    Product.countDocuments(filter),
    hasExtraFilter
      ? Product.find(filter, { id: 1 }).lean().then((matched) =>
          matched.length ? Variant.countDocuments({ productId: { $in: matched.map((m) => m.id).filter(Boolean) } }) : 0
        )
      : Variant.countDocuments({})
  ]);
  const totalPages = total === 0 ? 0 : (isAll ? 1 : Math.ceil(total / limitNum));

  const productIds = products.map((p) => p.id || p._id?.toString()).filter(Boolean);
  const variants = await Variant.find({ productId: { $in: productIds } }).lean();
  const variantKeys = [];
  for (const v of variants) {
    if (v.id) variantKeys.push(v.id);
    if (v._id) variantKeys.push(v._id.toString());
    if (v.sku) variantKeys.push(v.sku);
  }
  const inventories = variantKeys.length
    ? await Inventory.find({
        archived: false,
        $or: [{ variantId: { $in: variantKeys } }, { id: { $in: variantKeys } }]
      }).lean()
    : [];

  const invByVariantId = inventories.reduce((acc, inv) => {
    if (inv.variantId) acc[inv.variantId] = (acc[inv.variantId] || 0) + (Number(inv.available) || 0);
    if (inv.id) acc[inv.id] = (acc[inv.id] || 0) + (Number(inv.available) || 0);
    return acc;
  }, {});

  const getVarStock = (v) => {
    if (!v) return 0;
    const vId = v.id || v._id?.toString();
    const vMongoId = v._id?.toString();
    const vSku = v.sku;
    return invByVariantId[vId] ?? (vMongoId ? invByVariantId[vMongoId] : undefined) ?? (vSku ? invByVariantId[vSku] : undefined) ?? 0;
  };

  const subVariants = variants.filter((v) => !!v.parentVariantId);

  const subVariantsByParent = subVariants.reduce((acc, sv) => {
    if (!acc[sv.parentVariantId]) acc[sv.parentVariantId] = [];
    const stock = getVarStock(sv);
    acc[sv.parentVariantId].push({
      ...sv,
      availableStock: stock,
      stock
    });
    return acc;
  }, {});

  const variantsByProdId = variants.reduce((acc, v) => {
    if (!acc[v.productId]) acc[v.productId] = [];
    acc[v.productId].push(v);
    return acc;
  }, {});

  const enrichedProducts = products.map((p) => {
    const pId = p.id || p._id?.toString();
    const prodAllVars = variantsByProdId[pId] || [];
    const prodTopVars = prodAllVars.filter((v) => !v.parentVariantId);
    const prodSubVars = prodAllVars.filter((v) => !!v.parentVariantId);

    const structuredVariants = (prodTopVars.length ? prodTopVars : prodAllVars).map((v) => {
      const subs = subVariantsByParent[v.id || v._id?.toString()] || [];
      const directStock = getVarStock(v);
      const subStock = subs.reduce((sum, s) => sum + (s.availableStock || 0), 0);
      const stock = subs.length > 0 ? subStock : directStock;
      return {
        ...v,
        subVariants: subs,
        availableStock: stock,
        stock
      };
    });

    const totalStock = prodSubVars.length > 0
      ? prodSubVars.reduce((sum, sv) => sum + getVarStock(sv), 0)
      : prodTopVars.reduce((sum, tv) => sum + getVarStock(tv), 0);

    const stripVarImg = (v) => {
      if (isSlim && typeof v.image === 'string' && v.image.startsWith('data:image') && v.image.length > 8192) {
        const { image: _omit, ...restV } = v;
        return restV;
      }
      return v;
    };

    let outImages = p.images;
    if (isSlim && Array.isArray(p.images) && p.images.length > 1) {
      const hasLargeDataUri = p.images.some(
        (im) => typeof (im?.url || im) === 'string' && (im?.url || im).startsWith('data:image') && (im?.url || im).length > 8192
      );
      if (hasLargeDataUri) {
        const featured = p.images.find((im) => im?.isFeatured) || p.images[0];
        outImages = [featured];
      }
    }

    return {
      ...p,
      images: outImages,
      variants: isSlim ? structuredVariants.map(stripVarImg) : structuredVariants,
      allVariants: prodAllVars.map((v) => stripVarImg({
        ...v,
        availableStock: getVarStock(v),
        stock: getVarStock(v)
      })),
      variantCount: structuredVariants.length,
      totalStock
    };
  });

  return {
    items: enrichedProducts,
    products: enrichedProducts,
    total,
    page: pageNum,
    limit: isAll ? total : limitNum,
    totalPages,
    variantsTotal,
    pagination: {
      total,
      page: pageNum,
      limit: isAll ? total : limitNum,
      pages: totalPages
    }
  };
}

export async function getAdminProductById(productId) {
  const product = await findProduct(productId);

  if (!product) {
    throw ApiError.notFound(`Product with identifier '${productId}' not found.`);
  }

  const pId = product.id || String(product._id);
  const allVariants = await Variant.find({
    $or: [
      { productId: pId },
      ...(product._id ? [{ product: product._id }, { productId: String(product._id) }] : [])
    ]
  }).lean();

  const topVariants = allVariants.filter((v) => !v.parentVariantId);
  const subVariants = allVariants.filter((v) => !!v.parentVariantId);

  const variantIds = allVariants.map((v) => v.id || String(v._id));
  const inventories = await Inventory.find({ variantId: { $in: variantIds }, archived: false }).lean();

  const invByVariantId = inventories.reduce((acc, inv) => {
    if (inv.variantId) {
      if (!acc[inv.variantId]) acc[inv.variantId] = [];
      acc[inv.variantId].push(inv);
    }
    if (inv.id && inv.id !== inv.variantId) {
      if (!acc[inv.id]) acc[inv.id] = [];
      acc[inv.id].push(inv);
    }
    return acc;
  }, {});

  const enrichedSubvariants = (subVariants || []).map((sv) => {
    const svId = sv.id || String(sv._id);
    const invList = invByVariantId[svId] || [];
    return {
      ...sv,
      id: svId,
      inventory: invList,
      availableStock: invList.reduce((sum, i) => sum + (Number(i.available) || 0), 0),
      reservedStock: invList.reduce((sum, i) => sum + (Number(i.reserved) || 0), 0)
    };
  });

  const subVariantsByParent = enrichedSubvariants.reduce((acc, sv) => {
    if (!acc[sv.parentVariantId]) acc[sv.parentVariantId] = [];
    acc[sv.parentVariantId].push(sv);
    return acc;
  }, {});

  const enrichedVariants = (topVariants.length ? topVariants : allVariants).map((v) => {
    const vId = v.id || String(v._id);
    const subs = subVariantsByParent[vId] || [];
    const invList = invByVariantId[vId] || [];
    const directAvailable = invList.reduce((sum, i) => sum + (Number(i.available) || 0), 0);
    const directReserved = invList.reduce((sum, i) => sum + (Number(i.reserved) || 0), 0);
    const subsAvailable = subs.reduce((sum, s) => sum + (s.availableStock || 0), 0);
    const subsReserved = subs.reduce((sum, s) => sum + (s.reservedStock || 0), 0);
    return {
      ...v,
      id: vId,
      subVariants: subs,
      inventory: invList,
      availableStock: subs.length > 0 ? subsAvailable : directAvailable,
      reservedStock: subs.length > 0 ? subsReserved : directReserved
    };
  });

  return {
    ...(product.toObject ? product.toObject() : product),
    id: pId,
    variants: enrichedVariants,
    allVariants: allVariants.map((v) => ({
      ...v,
      id: v.id || String(v._id)
    }))
  };
}

export async function createAdminProduct(data, user) {
  const {
    name,
    slug,
    sku,
    categoryId,
    brand = 'Hipshade',
    gender = 'Unisex',
    season = 'SS26',
    tags = [],
    basePrice,
    price,
    mrp = 0,
    cost = 0,
    status = 'published',
    labels = {},
    description = '',
    options = {},
    images = [],
    variants = [],
    initialStock = 10
  } = data;

  if (!name || !name.trim()) {
    throw ApiError.badRequest('Product Name is required.');
  }
  if (!categoryId || !categoryId.trim()) {
    throw ApiError.badRequest('Category is required.');
  }

  await validateAndSanitizeVariants(categoryId, variants);

  const finalPrice = basePrice !== undefined && basePrice !== null ? Number(basePrice) : (price !== undefined && price !== null ? Number(price) : 0);
  if (isNaN(finalPrice) || finalPrice <= 0) {
    throw ApiError.badRequest('Price is required and must be greater than 0.');
  }

  const baseSlug = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'product';
  let finalSlug = baseSlug;
  let counter = 1;
  while (await Product.findOne({ slug: finalSlug, deletedAt: null })) {
    counter++;
    finalSlug = `${baseSlug}-${counter}`;
  }
  const id = 'p_' + crypto.randomBytes(6).toString('hex');
  let baseSku = sku || `HPS-${categoryPrefix(categoryId)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  let finalSku = baseSku;
  let skuCounter = 1;
  while (await Product.findOne({ sku: finalSku, deletedAt: null })) {
    skuCounter++;
    finalSku = `${baseSku}-${skuCounter}`;
  }

  const validGenders = ['Men', 'Women', 'Unisex', 'Kids'];
  const normalizedGender = validGenders.find((g) => g.toLowerCase() === String(gender || '').toLowerCase().trim()) || 'Unisex';

  const validStatuses = ['draft', 'published', 'archived'];
  const normalizedStatus = validStatuses.find((s) => s.toLowerCase() === String(status || '').toLowerCase().trim()) || 'published';

  const validImages = (Array.isArray(images) ? images : [])
    .filter((img) => img && (typeof img === 'string' ? img.trim() : (img.url && typeof img.url === 'string' && img.url.trim())))
    .map((img, idx) => {
      if (typeof img === 'string') {
        return { url: img.trim(), alt: name, isFeatured: idx === 0, format: 'webp' };
      }
      return {
        url: img.url.trim(),
        alt: img.alt || name,
        isFeatured: img.isFeatured !== undefined ? !!img.isFeatured : idx === 0,
        format: img.format || 'webp'
      };
    });

  const product = await Product.create({
    id,
    name,
    slug: finalSlug,
    sku: finalSku,
    categoryId,
    brand,
    gender: normalizedGender,
    season,
    tags,
    basePrice: finalPrice,
    price: finalPrice,
    mrp,
    cost,
    status: normalizedStatus,
    labels: {
      featured: labels.featured || false,
      trending: labels.trending || false,
      newArrival: labels.newArrival || false,
      bestSelling: labels.bestSelling || false
    },
    description,
    options,
    images: validImages
  });

  // Create variants & subvariants
  const createdVariants = [];
  const usedSkusInBatch = new Set();
  usedSkusInBatch.add(finalSku.toUpperCase());

  if (variants && variants.length) {
    for (let vIndex = 0; vIndex < variants.length; vIndex++) {
      const v = variants[vIndex];
      const vId = v.id || 'v_' + crypto.randomBytes(6).toString('hex');
      const vName = v.name || (v.options ? Object.values(v.options).join(' / ') : '') || `Variant ${vIndex + 1}`;
      const rawVSku = (v.sku && v.sku.trim()) || `${finalSku}-${(v.name || 'VAR').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'VAR'}-${vIndex + 1}`;
      const vSku = await ensureUniqueVariantSku(rawVSku, null, usedSkusInBatch);
      const vPrice = (v.amount !== undefined && v.amount !== null && v.amount !== '')
        ? Number(v.amount)
        : ((v.price !== undefined && v.price !== null && v.price !== '') ? Number(v.price) : finalPrice);

      const isValHidden = v.hidden === true || v.status === 'hidden';
      const isValPublished = normalizedStatus === 'published' && !isValHidden && v.published !== false && v.status !== 'draft';

      const newVariant = await Variant.create({
        id: vId,
        name: vName,
        productId: product.id,
        parentVariantId: null,
        sku: vSku,
        options: v.options || {},
        price: vPrice,
        image: v.image || '',
        hidden: isValHidden,
        published: isValPublished,
        status: isValHidden ? 'hidden' : (isValPublished ? 'active' : 'draft'),
        capacity: v.capacity || null
      });

      const stockQty = v.stock !== undefined ? v.stock : initialStock;
      await Inventory.create({
        id: `inv_${vId}_w1`,
        variantId: vId,
        warehouseId: 'w1',
        available: stockQty,
        reserved: 0
      });

      if (stockQty > 0) {
        await StockMove.create({
          variantId: vId,
          warehouseId: 'w1',
          type: 'purchase',
          change: stockQty,
          reason: 'Initial Product Stock',
          reference: product.id,
          before: 0,
          after: stockQty,
          user: user ? user.name : 'Admin'
        });
      }

      // Create SubVariants if provided
      const subList = v.subVariants || v.subvariants || [];
      for (let sIndex = 0; sIndex < subList.length; sIndex++) {
        const sv = subList[sIndex];
        const svId = sv.id || 'sv_' + crypto.randomBytes(6).toString('hex');
        const svName = sv.name || (sv.options ? Object.values(sv.options).join(' / ') : '') || `SubVariant ${sIndex + 1}`;
        const rawSvSku = (sv.sku && sv.sku.trim()) || `${vSku}-${(sv.name || 'SUB').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'SUB'}-${sIndex + 1}`;
        const svSku = await ensureUniqueVariantSku(rawSvSku, null, usedSkusInBatch);
        const svPrice = (sv.amount !== undefined && sv.amount !== null && sv.amount !== '')
          ? Number(sv.amount)
          : ((sv.price !== undefined && sv.price !== null && sv.price !== '') ? Number(sv.price) : vPrice);
        const isHidden = sv.hidden === true || sv.status === 'hidden' || isValHidden;
        const isSubPublished = normalizedStatus === 'published' && !isHidden && sv.published !== false && sv.status !== 'draft';
        let svOpts = sv.options ? (sv.options instanceof Map ? Object.fromEntries(sv.options) : { ...sv.options }) : {};
        if (!svOpts.Size && !svOpts.size) {
          const parentSize = (v.name || '').replace(/^(Size|Variant)\s*:\s*/i, '').trim();
          if (parentSize) svOpts.Size = parentSize;
        }
        if (!svOpts.Colour && !svOpts.colour && !svOpts.Color && !svOpts.color) {
          let subCol = (sv.name || '').replace(/^(Size|Variant)\s*:\s*/i, '').trim();
          if (subCol.includes('/')) {
            const parts = subCol.split('/');
            subCol = parts[parts.length - 1].trim();
          }
          if (subCol) svOpts.Colour = subCol;
        }

        await Variant.create({
          id: svId,
          name: svName,
          productId: product.id,
          parentVariantId: vId,
          sku: svSku,
          options: svOpts,
          price: svPrice,
          image: sv.image || '',
          hidden: isHidden,
          published: isSubPublished,
          status: isHidden ? 'hidden' : (isSubPublished ? 'active' : 'draft'),
          capacity: sv.capacity || v.capacity || null
        });

        const svStock = sv.stock !== undefined ? sv.stock : stockQty;
        await Inventory.create({
          id: `inv_${svId}_w1`,
          variantId: svId,
          warehouseId: 'w1',
          available: svStock,
          reserved: 0
        });

        if (svStock > 0) {
          await StockMove.create({
            variantId: svId,
            warehouseId: 'w1',
            type: 'purchase',
            change: svStock,
            reason: 'Initial Subvariant Stock',
            reference: product.id,
            before: 0,
            after: svStock,
            user: user ? user.name : 'Admin'
          });
        }
      }

      createdVariants.push(newVariant);
    }
  } else {
    // Default single variant
    const vId = 'v_' + crypto.randomBytes(6).toString('hex');
    const defaultSku = await ensureUniqueVariantSku(`${finalSku}-DEF`, null, usedSkusInBatch);
    const newVariant = await Variant.create({
      id: vId,
      name: 'Default',
      productId: product.id,
      parentVariantId: null,
      sku: defaultSku,
      options: {},
      price: finalPrice,
      hidden: false,
      published: normalizedStatus === 'published',
      status: normalizedStatus === 'published' ? 'active' : 'draft'
    });

    await Inventory.create({
      id: `inv_${vId}_w1`,
      variantId: vId,
      warehouseId: 'w1',
      available: initialStock,
      reserved: 0
    });

    createdVariants.push(newVariant);
  }

  return getAdminProductById(product.id);
}

export async function updateAdminProduct(productId, updates, user) {
  const product = await findProduct(productId);
  if (!product) {
    throw ApiError.notFound(`Product '${productId}' not found.`);
  }

  if (updates.slug && updates.slug !== product.slug) {
    const existing = await Product.findOne({ slug: updates.slug, id: { $ne: product.id }, deletedAt: null });
    if (existing) {
      const baseSlug = updates.slug;
      let candidateSlug = baseSlug;
      let counter = 1;
      while (await Product.findOne({ slug: candidateSlug, id: { $ne: product.id }, deletedAt: null })) {
        counter++;
        candidateSlug = `${baseSlug}-${counter}`;
      }
      updates.slug = candidateSlug;
    }
  }

  if (updates.gender !== undefined) {
    const validGenders = ['Men', 'Women', 'Unisex', 'Kids'];
    updates.gender = validGenders.find((g) => g.toLowerCase() === String(updates.gender || '').toLowerCase().trim()) || 'Unisex';
  }
  if (updates.status !== undefined) {
    const validStatuses = ['draft', 'published', 'archived'];
    updates.status = validStatuses.find((s) => s.toLowerCase() === String(updates.status || '').toLowerCase().trim()) || 'published';
  }
  if (updates.images !== undefined && Array.isArray(updates.images)) {
    updates.images = updates.images
      .filter((img) => img && (typeof img === 'string' ? img.trim() : (img.url && typeof img.url === 'string' && img.url.trim())))
      .map((img, idx) => {
        if (typeof img === 'string') {
          return { url: img.trim(), alt: updates.name || product.name, isFeatured: idx === 0, format: 'webp' };
        }
        return {
          url: img.url.trim(),
          alt: img.alt || updates.name || product.name,
          isFeatured: img.isFeatured !== undefined ? !!img.isFeatured : idx === 0,
          format: img.format || 'webp'
        };
      });
  }

  const allowedFields = [
    'name', 'slug', 'sku', 'categoryId', 'brand', 'gender', 'season', 'tags',
    'basePrice', 'price', 'mrp', 'cost', 'status', 'labels', 'description',
    'options', 'images'
  ];

  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      product[field] = updates[field];
    }
  }

  if (updates.basePrice !== undefined && updates.price === undefined) {
    product.price = updates.basePrice;
  }
  if (updates.price !== undefined && updates.basePrice === undefined) {
    product.basePrice = updates.price;
  }

  await product.save();

  // If variants array is provided, sync variants & subvariants
  if (updates.variants && Array.isArray(updates.variants)) {
    await validateAndSanitizeVariants(updates.categoryId || product.categoryId, updates.variants);
    const pId = product.id;
    const finalPrice = product.price || product.basePrice || 0;
    const existingVariants = await Variant.find({ productId: pId });
    const existingMap = new Map(existingVariants.map((v) => [v.id, v]));

    const processedIds = new Set();
    const usedSkusInBatch = new Set();
    usedSkusInBatch.add(product.sku.toUpperCase());

    for (let vIndex = 0; vIndex < updates.variants.length; vIndex++) {
      const v = updates.variants[vIndex];
      const matchedExisting = (v.id && existingMap.get(v.id)) || (v.sku && existingVariants.find((ev) => ev.sku === v.sku));
      const vId = matchedExisting ? matchedExisting.id : (v.id || 'v_' + crypto.randomBytes(6).toString('hex'));
      processedIds.add(vId);
      const vName = v.name || (v.options ? Object.values(v.options).join(' / ') : '') || `Variant ${vIndex + 1}`;
      const rawVSku = (v.sku && v.sku.trim()) || `${product.sku}-${(v.name || 'VAR').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'VAR'}-${vIndex + 1}`;
      const vSku = await ensureUniqueVariantSku(rawVSku, vId, usedSkusInBatch);
      const vPrice = (v.amount !== undefined && v.amount !== null && v.amount !== '')
        ? Number(v.amount)
        : ((v.price !== undefined && v.price !== null && v.price !== '') ? Number(v.price) : finalPrice);

      const isValHidden = v.hidden === true || v.status === 'hidden';
      const isValPublished = product.status === 'published' && !isValHidden && v.published !== false && v.status !== 'draft';

      if (existingMap.has(vId)) {
        await Variant.updateOne(
          { id: vId },
          {
            name: vName,
            sku: vSku,
            parentVariantId: null,
            options: v.options || {},
            price: vPrice,
            image: v.image || '',
            hidden: isValHidden,
            published: isValPublished,
            status: isValHidden ? 'hidden' : (isValPublished ? 'active' : 'draft'),
            capacity: v.capacity || null
          }
        );

        if (v.stock !== undefined) {
          const vStock = Number(v.stock);
          const existingInv = await Inventory.findOne({ variantId: vId });
          if (existingInv) {
            if (existingInv.available !== vStock) {
              const diff = vStock - existingInv.available;
              existingInv.available = vStock;
              await existingInv.save();
              await StockMove.create({
                variantId: vId,
                warehouseId: existingInv.warehouseId || 'w1',
                type: diff > 0 ? 'purchase' : 'correction',
                change: diff,
                reason: 'Master Product Stock Update',
                reference: product.id,
                before: vStock - diff,
                after: vStock,
                user: user ? user.name : 'Admin'
              });
            }
          } else {
            await Inventory.create({
              id: `inv_${vId}_w1`,
              variantId: vId,
              warehouseId: 'w1',
              available: vStock,
              reserved: 0
            });
          }
        }
      } else {
        await Variant.create({
          id: vId,
          name: vName,
          productId: pId,
          parentVariantId: null,
          sku: vSku,
          options: v.options || {},
          price: vPrice,
          image: v.image || '',
          hidden: isValHidden,
          published: isValPublished,
          status: isValHidden ? 'hidden' : (isValPublished ? 'active' : 'draft'),
          capacity: v.capacity || null
        });

        const vStock = v.stock !== undefined ? Number(v.stock) : 10;
        await Inventory.create({
          id: `inv_${vId}_w1`,
          variantId: vId,
          warehouseId: 'w1',
          available: vStock,
          reserved: 0
        });
      }

      // Handle Subvariants
      const subList = v.subVariants || v.subvariants || [];
      for (let sIndex = 0; sIndex < subList.length; sIndex++) {
        const sv = subList[sIndex];
        const matchedSub = (sv.id && existingMap.get(sv.id)) || (sv.sku && existingVariants.find((ev) => ev.sku === sv.sku));
        const svId = matchedSub ? matchedSub.id : (sv.id || 'sv_' + crypto.randomBytes(6).toString('hex'));
        processedIds.add(svId);
        const svName = sv.name || (sv.options ? Object.values(sv.options).join(' / ') : '') || `SubVariant ${sIndex + 1}`;
        const rawSvSku = (sv.sku && sv.sku.trim()) || `${vSku}-${(sv.name || 'SUB').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'SUB'}-${sIndex + 1}`;
        const svSku = await ensureUniqueVariantSku(rawSvSku, svId, usedSkusInBatch);
        const svPrice = (sv.amount !== undefined && sv.amount !== null && sv.amount !== '')
          ? Number(sv.amount)
          : ((sv.price !== undefined && sv.price !== null && sv.price !== '') ? Number(sv.price) : vPrice);
        const isHidden = sv.hidden === true || sv.status === 'hidden';
        const isSubPublished = product.status === 'published' && !isHidden && sv.published !== false && sv.status !== 'draft';

        const svStock = sv.stock !== undefined ? Number(sv.stock) : (v.stock !== undefined ? Number(v.stock) : 25);
        let svOpts = sv.options ? (sv.options instanceof Map ? Object.fromEntries(sv.options) : { ...sv.options }) : {};
        if (!svOpts.Size && !svOpts.size) {
          const parentSize = (v.name || '').replace(/^(Size|Variant)\s*:\s*/i, '').trim();
          if (parentSize) svOpts.Size = parentSize;
        }
        if (!svOpts.Colour && !svOpts.colour && !svOpts.Color && !svOpts.color) {
          let subCol = (sv.name || '').replace(/^(Size|Variant)\s*:\s*/i, '').trim();
          if (subCol.includes('/')) {
            const parts = subCol.split('/');
            subCol = parts[parts.length - 1].trim();
          }
          if (subCol) svOpts.Colour = subCol;
        }

        if (existingMap.has(svId)) {
          await Variant.updateOne(
            { id: svId },
            {
              name: svName,
              sku: svSku,
              parentVariantId: vId,
              options: svOpts,
              price: svPrice,
              image: sv.image || '',
              hidden: isHidden,
              published: isSubPublished,
              status: isHidden ? 'hidden' : (isSubPublished ? 'active' : 'draft'),
              capacity: sv.capacity || v.capacity || null
            }
          );
          const existingInv = await Inventory.findOne({ variantId: svId });
          if (existingInv) {
            if (sv.stock !== undefined && existingInv.available !== svStock) {
              const diff = svStock - existingInv.available;
              existingInv.available = svStock;
              await existingInv.save();
              await StockMove.create({
                variantId: svId,
                warehouseId: existingInv.warehouseId || 'w1',
                type: diff > 0 ? 'purchase' : 'correction',
                change: diff,
                reason: 'Master Product Subvariant Stock Update',
                reference: product.id,
                before: svStock - diff,
                after: svStock,
                user: user ? user.name : 'Admin'
              });
            }
          } else {
            await Inventory.create({
              id: `inv_${svId}_w1`,
              variantId: svId,
              warehouseId: 'w1',
              available: svStock,
              reserved: 0
            });
          }
        } else {
          await Variant.create({
            id: svId,
            name: svName,
            productId: pId,
            parentVariantId: vId,
            sku: svSku,
            options: svOpts,
            price: svPrice,
            image: sv.image || '',
            hidden: isHidden,
            published: isSubPublished,
            status: isHidden ? 'hidden' : (isSubPublished ? 'active' : 'draft'),
            capacity: sv.capacity || v.capacity || null
          });
          await Inventory.create({
            id: `inv_${svId}_w1`,
            variantId: svId,
            warehouseId: 'w1',
            available: svStock,
            reserved: 0
          });
        }
      }
    }

    // Delete variants no longer present in updates
    if (updates.variants.length === 0) {
      const existingDefault = existingVariants.find(
        (v) =>
          !v.parentVariantId &&
          String(v.name || '').trim().toLowerCase() === 'default' &&
          (!v.options || (v.options instanceof Map ? v.options.size === 0 : Object.keys(v.options).length === 0))
      );
      const fallbackStock = Math.max(0, Number(updates.initialStock ?? updates.stock ?? 0));
      const isPub = product.status === 'published';

      if (existingDefault) {
        processedIds.add(existingDefault.id);
        await Variant.updateOne(
          { id: existingDefault.id },
          {
            price: finalPrice,
            hidden: false,
            published: isPub,
            status: isPub ? 'active' : 'draft'
          }
        );
        if (updates.initialStock !== undefined || updates.stock !== undefined) {
          const inv = await Inventory.findOne({ variantId: existingDefault.id, warehouseId: 'w1' });
          if (inv) {
            inv.available = fallbackStock;
            await inv.save();
          } else {
            await Inventory.create({
              id: `inv_${existingDefault.id}_w1`,
              variantId: existingDefault.id,
              warehouseId: 'w1',
              available: fallbackStock,
              reserved: 0
            });
          }
        }
      } else {
        const vId = 'v_' + crypto.randomBytes(6).toString('hex');
        const defaultSku = await ensureUniqueVariantSku(`${product.sku}-DEF`, null, usedSkusInBatch);
        await Variant.create({
          id: vId,
          name: 'Default',
          productId: pId,
          parentVariantId: null,
          sku: defaultSku,
          options: {},
          price: finalPrice,
          hidden: false,
          published: isPub,
          status: isPub ? 'active' : 'draft'
        });
        await Inventory.create({
          id: `inv_${vId}_w1`,
          variantId: vId,
          warehouseId: 'w1',
          available: fallbackStock,
          reserved: 0
        });
        processedIds.add(vId);
      }
    }

    const toDelete = existingVariants.filter((v) => !processedIds.has(v.id)).map((v) => v.id);
    if (toDelete.length > 0) {
      await Variant.deleteMany({ id: { $in: toDelete } });
      await Inventory.deleteMany({ variantId: { $in: toDelete } });
    }
  }

  return getAdminProductById(product.id);
}

export async function deleteAdminProduct(productId) {
  const product = await findProduct(productId);
  if (!product) {
    throw ApiError.notFound(`Product '${productId}' not found.`);
  }

  const pId = product.id || product._id.toString();
  product.deletedAt = new Date();
  product.status = 'archived';
  await product.save();

  // Archive variants of this specific product
  await Variant.updateMany(
    { $or: [{ productId: pId }, { productId: product.id }, { productId: product._id.toString() }] },
    { published: false }
  );
  return { message: `Product '${product.name}' archived successfully.` };
}

export async function purgeAllProducts() {
  await Promise.all([
    Product.deleteMany({}),
    Variant.deleteMany({}),
    Inventory.deleteMany({}),
    StockMove.deleteMany({})
  ]);
  return { message: 'All products, variants, and inventory have been permanently deleted from database.' };
}

export async function getAllDistinctTags() {
  const tags = await Product.distinct('tags', { deletedAt: null });
  return tags.filter(Boolean).sort();
}

function parseBool(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v || '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

function parseList(val) {
  if (Array.isArray(val)) return val.map((v) => String(v || '').trim()).filter(Boolean);
  if (typeof val === 'string') {
    return val
      .split(/[,|]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export async function bulkImportAdminProducts(rawItems = [], user = null) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw ApiError.badRequest('No products provided for bulk import.');
  }

  const allCategories = await Category.find({}).lean();
  const findOrCreateCatId = async (catInput) => {
    const raw = String(catInput || '').trim();
    if (!raw) return allCategories.find((c) => c.id === 'c_acc')?.id || allCategories[0]?.id || 'c_acc';
    const lower = raw.toLowerCase();
    const matched = allCategories.find(
      (c) =>
        String(c.id || '').toLowerCase() === lower ||
        String(c.slug || '').toLowerCase() === lower ||
        String(c.name || '').toLowerCase() === lower
    );
    if (matched) return matched.id;

    // Auto-create missing category from bulk import (e.g. "Sunglasses")
    const slug = lower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `cat-${Date.now()}`;
    const newId = `c_${slug.replace(/-/g, '_')}`;
    const existingBySlug = await Category.findOne({ $or: [{ slug }, { id: newId }] }).lean();
    if (existingBySlug) {
      allCategories.push(existingBySlug);
      return existingBySlug.id;
    }
    const createdCat = await Category.create({
      id: newId,
      name: raw,
      slug,
      parentId: null,
      sortOrder: allCategories.length,
      featured: false,
      visible: true,
      status: 'active',
      description: ''
    });
    const plainCat = createdCat.toObject();
    allCategories.push(plainCat);
    return plainCat.id;
  };

  const created = [];
  const errors = [];

  for (let idx = 0; idx < rawItems.length; idx++) {
    const item = rawItems[idx] || {};
    const name = String(item.product_name || item.name || item.title || '').trim();
    if (!name) {
      errors.push({ index: idx + 1, name: '', sku: item.master_sku || item.sku || '', error: 'Missing required product name.' });
      continue;
    }

    try {
      const rawPriceNpr = item.price_npr ?? item.price;
      const rawMrpNpr = item.compare_at_mrp ?? item.mrp;
      const rawCostNpr = item.cost_price ?? item.cost;

      // Support either NPR (price / price_npr: 800) or already-paisa (basePrice: 80000)
      const basePricePaisa =
        item.basePrice !== undefined && item.basePrice !== '' && item.basePrice !== null && !isNaN(Number(item.basePrice))
          ? Math.max(0, Math.round(Number(item.basePrice)))
          : Math.max(0, Math.round((Number(rawPriceNpr) || 0) * 100));

      const mrpPaisa =
        rawMrpNpr !== undefined && rawMrpNpr !== '' && rawMrpNpr !== null && !isNaN(Number(rawMrpNpr))
          ? Math.max(0, Math.round(Number(rawMrpNpr) * 100))
          : 0;

      const costPaisa =
        rawCostNpr !== undefined && rawCostNpr !== '' && rawCostNpr !== null && !isNaN(Number(rawCostNpr))
          ? Math.max(0, Math.round(Number(rawCostNpr) * 100))
          : 0;

      const categoryId = await findOrCreateCatId(item.categoryId || item.category);
      const stockNum = Math.max(0, Number(item.stock_quantity ?? item.stock ?? item.initialStock ?? 0) || 0);
      const statusNorm = ['draft', 'published', 'archived'].includes(String(item.status || '').toLowerCase().trim())
        ? String(item.status).toLowerCase().trim()
        : 'published';

      const tags = parseList(item.tags);
      const mainImg = item.main_image ? String(item.main_image).trim() : '';
      const rawImgList = Array.isArray(item.image_urls)
        ? item.image_urls
        : (Array.isArray(item.images) ? item.images : parseList(item.image_urls || item.images || item.image));

      const combinedImgUrls = [];
      const seenUrls = new Set();
      [mainImg, ...rawImgList].forEach((im) => {
        const u = typeof im === 'string' ? im.trim() : String(im?.url || '').trim();
        if (u && !seenUrls.has(u)) {
          seenUrls.add(u);
          combinedImgUrls.push(im);
        }
      });

      const images = combinedImgUrls.map((im, i) =>
        typeof im === 'string'
          ? { url: im.trim(), alt: name, isFeatured: i === 0, format: 'webp' }
          : {
              url: im.url.trim(),
              alt: im.alt || name,
              isFeatured: im.isFeatured !== undefined ? !!im.isFeatured : i === 0,
              format: im.format || 'webp'
            }
      );
      const primaryImgUrl = images[0]?.url || '';

      // Build variants if explicit variants array OR sizes / colors columns are provided
      let variants = Array.isArray(item.variants) ? item.variants : [];
      const sizes = parseList(item.sizes || item.size);
      const colors = parseList(item.colors || item.colours || item.color || item.colour);

      if (variants.length === 0) {
        if (sizes.length > 0 && colors.length > 0) {
          variants = sizes.map((sz) => ({
            name: `Size: ${sz}`,
            options: { Size: sz },
            price: basePricePaisa,
            stock: stockNum,
            image: primaryImgUrl,
            status: statusNorm === 'published' ? 'active' : 'draft',
            published: statusNorm === 'published',
            subVariants: colors.map((col) => ({
              name: `Size: ${sz} / ${col}`,
              options: { Size: sz, Colour: col },
              price: basePricePaisa,
              stock: stockNum,
              image: primaryImgUrl,
              status: statusNorm === 'published' ? 'active' : 'draft',
              published: statusNorm === 'published'
            }))
          }));
        } else if (sizes.length > 0) {
          variants = sizes.map((sz) => ({
            name: `Size: ${sz}`,
            options: { Size: sz },
            price: basePricePaisa,
            stock: stockNum,
            image: primaryImgUrl,
            status: statusNorm === 'published' ? 'active' : 'draft',
            published: statusNorm === 'published',
            subVariants: []
          }));
        } else if (colors.length > 0) {
          // Standalone colour variants (e.g. sunglasses, caps, eyewear)
          variants = colors.map((col) => ({
            name: `Colour: ${col}`,
            options: { Colour: col },
            price: basePricePaisa,
            stock: stockNum,
            image: primaryImgUrl,
            status: statusNorm === 'published' ? 'active' : 'draft',
            published: statusNorm === 'published',
            subVariants: []
          }));
        }
      }

      const options = { ...(item.options || {}) };
      if (sizes.length > 0 && !options.Size) options.Size = sizes;
      if (colors.length > 0 && !options.Colour) options.Colour = colors;

      const labels = {
        featured: parseBool(item.labels?.featured ?? item.featured),
        trending: parseBool(item.labels?.trending ?? item.trending),
        newArrival: parseBool(item.labels?.newArrival ?? item.new_arrival ?? item.newArrival),
        bestSelling: parseBool(item.labels?.bestSelling ?? item.best_selling ?? item.bestSelling)
      };

      const rawSku = item.master_sku || item.sku;
      const createdProduct = await createAdminProduct(
        {
          name,
          slug: item.slug ? String(item.slug).trim() : undefined,
          sku: rawSku ? String(rawSku).trim() : undefined,
          categoryId,
          productType: item.productType || 'Apparel',
          brand: item.brand ? String(item.brand).trim() : 'Hipshade',
          gender: item.gender ? String(item.gender).trim() : 'Unisex',
          season: item.season ? String(item.season).trim() : 'SS26',
          tags,
          basePrice: basePricePaisa,
          price: basePricePaisa,
          mrp: mrpPaisa,
          cost: costPaisa,
          status: statusNorm,
          labels,
          description: item.description ? String(item.description).trim() : '',
          options,
          images,
          variants,
          initialStock: stockNum
        },
        user
      );

      created.push({
        id: createdProduct.id,
        name: createdProduct.name,
        sku: createdProduct.sku,
        slug: createdProduct.slug
      });
    } catch (err) {
      errors.push({
        index: idx + 1,
        name,
        sku: item.master_sku || item.sku || '',
        error: err.message || 'Failed to create product'
      });
    }
  }

  return {
    createdCount: created.length,
    failedCount: errors.length,
    created,
    errors
  };
}

export default {
  listAdminProducts,
  getAdminProductById,
  getAllDistinctTags,
  createAdminProduct,
  bulkImportAdminProducts,
  updateAdminProduct,
  deleteAdminProduct,
  purgeAllProducts
};
