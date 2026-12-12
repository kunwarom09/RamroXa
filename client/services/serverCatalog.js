import fs from 'fs';
import path from 'path';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:5000';

export async function readServerCmsConfig() {
  try {
    const filePath = path.join(process.cwd(), 'data', 'homepage-config.json');
    const raw = await fs.promises.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.sections) && parsed.sections.length > 0) {
      return parsed;
    }
  } catch {
    // fall back to default config on client
  }
  return null;
}

export async function fetchServerInitialCatalog() {
  try {
    const [prodRes, catRes, initialCmsConfig] = await Promise.all([
      fetch(`${BACKEND_URL}/api/products?limit=500&slim=1`, {
        next: { revalidate: 15 },
        signal: AbortSignal.timeout(2500)
      }),
      fetch(`${BACKEND_URL}/api/categories`, {
        next: { revalidate: 30 },
        signal: AbortSignal.timeout(2500)
      }),
      readServerCmsConfig()
    ]);

    const prodJson = prodRes.ok ? await prodRes.json().catch(() => null) : null;
    const catJson = catRes.ok ? await catRes.json().catch(() => null) : null;

    const initialProducts = Array.isArray(prodJson?.data)
      ? prodJson.data
      : Array.isArray(prodJson)
        ? prodJson
        : [];

    const initialCategories = Array.isArray(catJson?.data)
      ? catJson.data
      : Array.isArray(catJson)
        ? catJson
        : [];

    return { initialProducts, initialCategories, initialCmsConfig };
  } catch {
    return { initialProducts: [], initialCategories: [], initialCmsConfig: null };
  }
}
