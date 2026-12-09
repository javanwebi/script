import { ProductImage } from '../product/ProductImage';
import React, { useRef, useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  ArrowLeft,
  FileText,
  Flame,
  Eye,
} from 'lucide-react';
import { USER_PRODUCTS } from '../../data/userProducts';
import { useWishlist } from '../../context/WishlistContext';
import { Product } from '../../types';
import { resolveSiteProductImage } from '../../utils/siteProductImages';

export const PopularProductsSection: React.FC = () => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { isInWishlist, toggleWishlist } = useWishlist();

  const popularProducts = useMemo(() => {
    const featuredCodes = [
      'AT-E001',
      'AT-E045',
      'AT-E095',
      'AT-E155',
      'AT-E205',
      'AT-E255',
      'AT-E290',
      'AT-E055',
      'AT-E012',
      'AT-E110',
      'AT-E180',
      'AT-E230',
    ];

    const matched = USER_PRODUCTS.filter(p => featuredCodes.includes(p.code));
    if (matched.length >= 8) {
      return matched;
    }
    return USER_PRODUCTS.slice(0, 12);
  }, []);


  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const scrolled = Math.abs(el.scrollLeft) > 10;
    setCanScrollRight(scrolled);
  };

  const handleScrollLeft = () => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollBy({ left: -320, behavior: 'smooth' });
      setCanScrollRight(true);
    }
  };

  const handleScrollRight = () => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollBy({ left: 320, behavior: 'smooth' });
      setTimeout(checkScroll, 350);
    }
  };

  const handleQuickInquiry = (product: Product, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    navigate('/product/' + encodeURIComponent(product.code));
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5" dir="rtl">
      {/* Section Header */}
      <div className="flex items-center justify-between border-b border-[#CBD2D8] pb-3.5">
        {/* Right Title */}
        <div className="flex items-center gap-2">
          <h2 className="text-xl sm:text-2xl font-black text-[#55565A] tracking-tight">
            محصولات پربازدید
          </h2>
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-[#E06518] bg-[#F8F9FA] px-2.5 py-0.5 rounded-md border border-slate-200">
            <Flame className="w-3.5 h-3.5 fill-[#E06518] text-[#E06518]" />
            <span>منتخب قطعات پرکاربرد صنایع</span>
          </span>
        </div>

        {/* Left Link */}
        <Link
          to="/products"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#E06518] hover:text-[#C95210] transition-colors group"
        >
          <span>مشاهده همه ۳۱۸ محصول</span>
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
        </Link>
      </div>

      {/* Carousel Container */}
      <div className="relative group/carousel">
        {/* Navigation Arrow: Right */}
        <button
          type="button"
          onClick={handleScrollRight}
          className={`absolute -right-2 sm:-right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#FFFFFF] border border-[#CBD2D8] shadow-sm text-[#55565A] hover:text-white hover:bg-[#E06518] hover:border-[#E06518] flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-95 ${
            canScrollRight ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-75 pointer-events-none'
          }`}
          aria-label="محصولات قبلی"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        {/* Navigation Arrow: Left */}
        <button
          type="button"
          onClick={handleScrollLeft}
          className="absolute -left-2 sm:-left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#FFFFFF] border border-[#CBD2D8] shadow-sm text-[#55565A] hover:text-white hover:bg-[#E06518] hover:border-[#E06518] flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-95"
          aria-label="محصولات بعدی"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {/* Scrollable Products Row */}
        <div
          ref={scrollContainerRef}
          onScroll={checkScroll}
          className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto pb-4 pt-1 px-1 scrollbar-none snap-x snap-mandatory"
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
          {popularProducts.map(product => {
            const isFav = isInWishlist(product.code);
            const isJustAdded = quickAddedCode === product.code;

            return (
              <div
                key={product.code}
                className="w-48 sm:w-60 shrink-0 bg-[#FFFFFF] rounded-2xl border border-[#CBD2D8] p-3 sm:p-4 shadow-xs hover:shadow-md hover:border-[#E06518]/60 transition-all duration-200 relative flex flex-col justify-between group snap-start text-right"
              >
                {/* Top Badge: Code & Brand */}
                <div className="flex items-center justify-between w-full mb-1">
                  <span className="px-2 py-0.5 bg-[#E06518] text-white text-[10px] font-bold rounded-md">
                    {product.brand}
                  </span>

                  <span className="text-[10px] font-mono font-bold text-[#777A7D] bg-[#F8F9FA] px-1.5 py-0.5 rounded border border-slate-200">
                    {product.code}
                  </span>
                </div>

                {/* Product Image on Clean Canvas matching category image background */}
                <Link
                  to={`/product/${encodeURIComponent(product.code)}`}
                  className="w-full aspect-square rounded-xl overflow-hidden bg-[#F8F9FA] border border-slate-100 flex items-center justify-center p-2 mb-2 cursor-pointer group-hover:scale-105 group-hover:bg-orange-50/40 transition-all duration-200"
                >
                  <ProductImage
                    src={product.images[0]}
                    fallbackSrc={resolveSiteProductImage(product)}
                    thumbnail
                    decoding="async"
                    alt={product.name}
                    loading="lazy"
                    className="w-full h-full object-contain"
                  />
                </Link>

                {/* Product Title */}
                <div className="space-y-1 my-1">
                  <Link
                    to={`/product/${encodeURIComponent(product.code)}`}
                    className="block font-bold text-xs sm:text-sm text-[#55565A] hover:text-[#E06518] transition-colors line-clamp-1"
                    title={product.name}
                  >
                    {product.name}
                  </Link>
                  <Link
                    to={`/category/${product.categorySlug}`}
                    className="block text-[10px] text-[#777A7D] hover:text-[#E06518] line-clamp-1 font-medium transition-colors"
                  >
                    {product.categoryName}
                  </Link>
                </div>

                {/* Inquiry Price Button */}
                <div className="pt-2 pb-2 text-center border-t border-[#CBD2D8] mt-2">
                  <button
                    type="button"
                    onClick={() => navigate('/product/' + encodeURIComponent(product.code))}
                    className="inline-flex items-center justify-center gap-1.5 w-full py-1.5 px-2 bg-[#F8F9FA] hover:bg-[#E06518] text-[#55565A] hover:text-white text-xs font-black rounded-lg border border-slate-200 hover:border-[#E06518] transition-all cursor-pointer shadow-2xs"
                  >
                    <span>ثبت درخواست پیش‌فاکتور</span>
                    <Calculator className="w-3.5 h-3.5 text-[#E06518] group-hover:text-white" />
                  </button>
                </div>

                {/* Bottom Action Icons */}
                <div className="flex items-center justify-between pt-2 border-t border-[#CBD2D8] text-[#777A7D]">
                  <button
                    type="button"
                    onClick={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      toggleWishlist(product.code);
                    }}
                    className="p-1.5 rounded-lg hover:bg-[#F8F9FA] text-[#777A7D] hover:text-[#E06518] transition-colors cursor-pointer"
                    title="افزودن به علاقه‌مندی‌ها"
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        isFav ? 'fill-[#E06518] text-[#E06518]' : ''
                      }`}
                    />
                  </button>

                  <div className="flex items-center gap-1">
                    <Link
                      to={`/product/${encodeURIComponent(product.code)}`}
                      className="p-1.5 rounded-lg hover:bg-[#F8F9FA] text-[#55565A] hover:text-[#E06518] transition-colors"
                      title="مشاهده جزئیات قطعه"
                    >
                      <Eye className="w-4 h-4 text-[#55565A]" />
                    </Link>

                    <button
                      type="button"
                      onClick={e => handleQuickInquiry(product, e)}
                      className="p-1.5 rounded-lg transition-all cursor-pointer hover:bg-[#F8F9FA] hover:text-[#E06518] text-[#55565A]"
                      title="ثبت درخواست پیش‌فاکتور"
                    >
                      <FileText className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

    </section>
  );
};
