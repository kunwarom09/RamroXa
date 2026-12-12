'use client';
import React from 'react';
import StoreApp from '../components/StoreApp';

export default function HomeClient({ initialProducts = [], initialCategories = [], initialCmsConfig = null }) {
  return <StoreApp initialProducts={initialProducts} initialCategories={initialCategories} initialCmsConfig={initialCmsConfig} />;
}
