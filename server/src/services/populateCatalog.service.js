import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Product, Variant, Inventory, StockMove, Warehouse, Category } from '../models/index.js';
import logger from '../config/logger.js';

export const sampleProducts20 = [];

export async function populate20ProductsWithVariantsAndOrders(force = false) {
  if (!force) {
    const existingCount = await Product.countDocuments();
    if (existingCount > 0) {
      logger.info('Catalog already populated in MongoDB. Preserving existing database records.');
      return;
    }
  }

  logger.info('🚀 Starting catalog population...');

  const candidateSeeds = [
    path.resolve(process.cwd(), 'seeds/products.json'),
    path.resolve(process.cwd(), 'server/seeds/products.json'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../seeds/products.json')
  ];
  const seedsProductsPath = candidateSeeds.find((p) => fs.existsSync(p));

  const defaultWarehouses = [
    { id: 'w1', name: 'Kathmandu Central Fulfillment', code: 'WH-KTM-01', location: 'Kathmandu, Bagmati', isDefault: true, isActive: true },
    { id: 'w2', name: 'Pokhara Regional Hub', code: 'WH-PKR-02', location: 'Pokhara, Gandaki', isDefault: false, isActive: true }
  ];

  const defaultCategories = [
    { id: 'c_men', name: 'Men', slug: 'men', parentId: null, sortOrder: 0, featured: true, visible: true, status: 'active', description: 'Menswear' },
    { id: 'c_app', name: 'Apparel', slug: 'apparel', parentId: 'c_men', sortOrder: 0, featured: true, visible: true, status: 'active', description: 'Tops, bottoms and layers' },
    { id: 'c_tops', name: 'Tops', slug: 'tops', parentId: 'c_app', sortOrder: 0, featured: false, visible: true, status: 'active', description: 'T-shirts, shirts and tops' },
    { id: 'c_bottoms', name: 'Bottoms', slug: 'bottoms', parentId: 'c_app', sortOrder: 1, featured: false, visible: true, status: 'active', description: 'Trousers, pants and denim' },
    { id: 'c_out', name: 'Outerwear', slug: 'outerwear', parentId: 'c_men', sortOrder: 1, featured: false, visible: true, status: 'active', description: 'Shells and jackets' },
    { id: 'c_footwear', name: 'Footwear', slug: 'footwear', parentId: null, sortOrder: 1, featured: true, visible: true, status: 'active', description: 'Sneakers, boots and runners' },
    { id: 'c_acc', name: 'Accessories', slug: 'accessories', parentId: null, sortOrder: 1, featured: true, visible: true, status: 'active', description: 'Caps, socks and small goods' },
    { id: 'c_bags', name: 'Bags', slug: 'bags', parentId: null, sortOrder: 2, featured: false, visible: true, status: 'active', description: 'Backpacks and totes' }
  ];

  let warehousesToSeed = defaultWarehouses;
  let categoriesToSeed = defaultCategories;
  let seedsDir = null;

  if (seedsProductsPath) {
    seedsDir = path.dirname(seedsProductsPath);
    const whPath = path.join(seedsDir, 'warehouses.json');
    if (fs.existsSync(whPath)) {
      try {
        warehousesToSeed = JSON.parse(fs.readFileSync(whPath, 'utf8'));
      } catch (e) {}
    }
    const catPath = path.join(seedsDir, 'categories.json');
    if (fs.existsSync(catPath)) {
      try {
        categoriesToSeed = JSON.parse(fs.readFileSync(catPath, 'utf8'));
      } catch (e) {}
    }
  }

  for (const wh of warehousesToSeed) {
    await Warehouse.findOneAndUpdate({ id: wh.id }, wh, { upsert: true, new: true });
  }
  for (const cat of categoriesToSeed) {
    await Category.findOneAndUpdate({ id: cat.id }, cat, { upsert: true, new: true });
  }

  // Purge any existing products and inventory if empty or force=true
  await Promise.all([
    Product.deleteMany({}),
    Variant.deleteMany({}),
    Inventory.deleteMany({}),
    StockMove.deleteMany({})
  ]);

  let totalProductsCount = 0;
  let totalVariantsCount = 0;
  let totalInventoryCount = 0;

  if (seedsProductsPath) {
    logger.info(`📦 Seeding catalog from tracked seeds at: ${seedsDir}...`);
    const seedProds = JSON.parse(fs.readFileSync(path.join(seedsDir, 'products.json'), 'utf8'));
    const seedVars = JSON.parse(fs.readFileSync(path.join(seedsDir, 'variants.json'), 'utf8'));
    const seedInvs = JSON.parse(fs.readFileSync(path.join(seedsDir, 'inventory.json'), 'utf8'));

    if (seedProds.length > 0) {
      const createdProds = await Product.insertMany(seedProds);
      const prodMap = new Map();
      for (const p of createdProds) {
        if (p.id) prodMap.set(p.id, p._id);
      }

      const varsWithRefs = seedVars.map((v) => ({
        ...v,
        product: prodMap.get(v.productId) || undefined
      }));
      const createdVars = varsWithRefs.length > 0 ? await Variant.insertMany(varsWithRefs) : [];
      const varMap = new Map();
      for (const v of createdVars) {
        if (v.id) varMap.set(v.id, v._id);
      }

      const invsWithRefs = seedInvs.map((inv) => ({
        ...inv,
        variant: varMap.get(inv.variantId) || undefined
      }));
      if (invsWithRefs.length > 0) {
        await Inventory.insertMany(invsWithRefs);
      }

      totalProductsCount = createdProds.length;
      totalVariantsCount = createdVars.length;
      totalInventoryCount = invsWithRefs.length;
      logger.info(`✅ Successfully seeded ${totalProductsCount} master products, ${totalVariantsCount} variants, and ${totalInventoryCount} inventory documents.`);
    }
  } else {
    logger.warn('No seeds/products.json found; initialized categories and warehouses only.');
  }

  return {
    productsCount: totalProductsCount,
    variantsCount: totalVariantsCount,
    inventoryCount: totalInventoryCount,
    customersCount: 0,
    ordersCount: 0,
    reviewsCount: 0
  };
}

export default populate20ProductsWithVariantsAndOrders;
