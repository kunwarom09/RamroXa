'use client';
import React from 'react';
import StoreApp from '../components/StoreApp';

export default function HomeClient({ initialProducts = [], initialCategories = [] }) {
  return <StoreApp initialProducts={initialProducts} initialCategories={initialCategories} />;
}
