'use client';
import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import StoreApp from '../../components/StoreApp';

function ShopContent({ initialProducts = [], initialCategories = [], initialCmsConfig = null }) {
  const searchParams = useSearchParams();
  const rawCat = searchParams?.get('category');
  const rawGender = searchParams?.get('gender');
  const filterCat = rawCat
    ? (rawCat.toLowerCase() === 'footwear' || rawCat.toLowerCase() === 'shoes' ? 'c_footwear' : rawCat)
    : 'all';
  const colFilter = rawGender ? rawGender.toLowerCase() : 'all';

  return (
    <StoreApp
      initialView="collections"
      initialFilterCategory={filterCat}
      initialColFilter={colFilter}
      initialProducts={initialProducts}
      initialCategories={initialCategories}
      initialCmsConfig={initialCmsConfig}
    />
  );
}

export default function ShopClient({ initialProducts = [], initialCategories = [], initialCmsConfig = null }) {
  return (
    <Suspense fallback={null}>
      <ShopContent initialProducts={initialProducts} initialCategories={initialCategories} initialCmsConfig={initialCmsConfig} />
    </Suspense>
  );
}
