import { Navigate, useLocation, useParams } from 'react-router-dom';
import { ExcelMenuCategoryPage } from './ExcelMenuCategoryPage';

/**
 * The POPD Excel taxonomy is the only live category-page source.
 * Legacy category slugs are retired and sent to the approved category directory.
 */
export function CategoryPage() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();

  if (/^excel-v2-[0-9]+-[0-9]+$/.test(slug || '')) {
    return <ExcelMenuCategoryPage />;
  }

  return <Navigate to={`/categories${location.search}${location.hash}`} replace />;
}
