import type { Product } from '../types';
import { buildCatalogImageCorpus, type CatalogImageRecord } from './catalogImageCorpus';
import {
  filterApprovedForzaVisionImages,
  filterApprovedForzaVisionProducts,
} from '../utils/forzaVisionAllowlist';

export function buildApprovedForzaVisionCatalog(products: Product[], revision = ''): {
  products: Product[];
  images: CatalogImageRecord[];
} {
  const approvedProducts = filterApprovedForzaVisionProducts(products);
  const images = filterApprovedForzaVisionImages(buildCatalogImageCorpus(approvedProducts, revision));
  return { products: approvedProducts, images };
}
