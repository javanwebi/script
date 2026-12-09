import { ProductImage } from '../product/ProductImage';
import React, { useRef, useState, useMemo, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Heart,
  ArrowLeft,
  FileText,
  Wrench,
} from 'lucide-react';
import { USER_PRODUCTS } from '../../data/userProducts';
import { useWishlist } from '../../context/WishlistContext';
import { Product } from '../../types';
import type { HomePreviewProduct } from '../../utils/homeCatalogPreview';
import {selectHomePreviewProducts} from '../../utils/homeCatalogPreview';
import {homeProducts} from '../../services/homeFirstPaint';
import { resolveSiteProductImage } from '../../utils/siteProductImages';

export const HighUtilityProductsSection: React.FC = () => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { isInWishlist, toggleWishlist } = useWishlist();

  const [catalogRevision,setCatalogRevision]=useState(0);
  const [previews,setPreviews]=useState<HomePreviewProduct[]>([]);
  const [previewResolved,setPreviewResolved]=useState(false);
  useEffect(()=>{
    let alive=true;
    const onHydrated=()=>queueMicrotask(()=>{
      if(alive)setCatalogRevision(n=>n+1);
    });
    window.addEventListener('sanat-durable-hydrated',onHydrated);
    // The request already started before the main App bundle loaded.
    // Product details and exact-SKU commercial data are resolved through CRM/Sepidar.
    void homeProducts().then(products=>{
      if(!alive)return;
      // Keep the first public preview as the visual source of truth, even
      // after the much larger private runtime catalogue finishes hydrating.
      if(products.length)setPreviews(current=>current.length?current:products);
      setPreviewResolved(true);
    });
    return()=>{alive=false;window.removeEventListener('sanat-durable-hydrated',onHydrated);};
  },[]);

  // A single compact card design is used before and after runtime hydration.
  // The public preview fixes order, image and card dimensions; /api/runtime
  // only supplies optional quote/cart/wishlist actions without swapping markup.
  const displayProducts = useMemo(() =>
    previews.length ? previews :
      (previewResolved ? selectHomePreviewProducts(USER_PRODUCTS) : []),
    [previews,previewResolved,catalogRevision]);
  const hydratedProductsByCode = useMemo(() =>
    new Map(USER_PRODUCTS.map(product=>[product.code.toLowerCase(),product])),
    [catalogRevision]);

  const [expandedActionsCode, setExpandedActionsCode] = useState<string | null>(null);

  const [canScrollRight, setCanScrollRight] = useState(false);
  const [showSwipeHint,setShowSwipeHint] = useState(()=>{
    try { return window.sessionStorage.getItem('sanat_home_products_swipe_seen') !== '1'; }
    catch { return true; }
  });

  const checkScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const scrolled = Math.abs(el.scrollLeft) > 10;
    setCanScrollRight(scrolled);
    if (showSwipeHint && el.scrollWidth > el.clientWidth + 20 && scrolled) {
      setShowSwipeHint(false);
      try { window.sessionStorage.setItem('sanat_home_products_swipe_seen', '1'); } catch {}
    }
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
            محصولات کاربردی
          </h2>
          <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-bold text-[#E06518] bg-[#F8F9FA] px-2.5 py-0.5 rounded-md border border-slate-200">
            <Wrench className="w-3.5 h-3.5 text-[#E06518]" />
            <span>قطعات مصرفی و خطوط تولید مداوم</span>
          </span>
        </div>

        {/* Left Link */}
        <Link
          to="/products"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#E06518] hover:text-[#C95210] transition-colors group"
        >
          <span>مشاهده تمامی قطعات فنی</span>
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
        </Link>
      </div>

      {showSwipeHint && (
        <div className="home-mobile-swipe-hint" aria-hidden="true">
          <span>برای دیدن محصولات بیشتر، به چپ بکشید</span>
          <ChevronLeft size={14} />
        </div>
      )}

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
          {displayProducts.length===0 && Array.from({length:6},(_,i)=>(
            <div key={i} className="w-48 sm:w-60 shrink-0 rounded-2xl border border-slate-200 p-4 animate-pulse" aria-hidden="true">
              <div className="aspect-square rounded-xl bg-slate-100" />
              <div className="h-3 bg-slate-100 rounded mt-4" />
              <div className="h-3 bg-slate-100 rounded mt-2 w-2/3" />
            </div>
          ))}
          {displayProducts.map(product=>{
            const fullProduct=hydratedProductsByCode.get(product.code.toLowerCase());
            const actionsOpen=expandedActionsCode===product.code;
            const isFav=fullProduct ? isInWishlist(fullProduct.code) : false;
            const isJustAdded=quickAddedCode===product.code;
            const detailUrl=`/product/${encodeURIComponent(product.code)}`;
            return (
              <div key={product.code}
                className="w-48 sm:w-60 shrink-0 bg-white rounded-2xl border border-[#CBD2D8] p-3 sm:p-4 flex flex-col text-right gap-3 hover:border-[#E06518] relative snap-start">
                <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-slate-600">
                  <span className="truncate">{product.brand}</span>
                  <span dir="ltr" className="shrink-0">{product.code}</span>
                </div>
                <Link to={detailUrl} aria-label={`مشاهده مشخصات ${product.name}`}
                  className="aspect-square rounded-xl bg-[#F8F9FA] border border-slate-100 p-2 block">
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
                <div className="flex flex-col gap-1 min-h-[3.5rem]">
                  <Link to={detailUrl} className="text-xs sm:text-sm font-bold line-clamp-2 text-[#55565A] hover:text-[#E06518]">
                    {product.name}
                  </Link>
                  <span className="text-[10px] text-slate-500 line-clamp-1">{product.categoryName}</span>
                </div>
                <div className="mt-auto flex items-center justify-between gap-2">
                  <Link to={detailUrl} className="text-xs text-[#E06518] hover:text-[#C95210]">
                    مشاهده مشخصات <ArrowLeft className="w-3 h-3 inline" />
                  </Link>
                  {fullProduct && (
                    <button type="button" onClick={()=>setExpandedActionsCode(current=>current===product.code?null:product.code)}
                      aria-expanded={actionsOpen} aria-label={`عملیات بیشتر برای ${product.name}`}
                      className="p-1 rounded-md text-[#777A7D] hover:text-[#E06518] hover:bg-[#F8F9FA]">
                      <ChevronDown className={`w-4 h-4 transition-transform ${actionsOpen?'rotate-180':''}`} />
                    </button>
                  )}
                </div>
                {fullProduct && actionsOpen && (
                  <div className="absolute bottom-11 right-2 left-2 z-30 rounded-xl bg-white border border-[#CBD2D8] shadow-lg p-2 flex flex-col gap-2">
                    <button type="button"
                      onClick={()=>{navigate('/product/' + encodeURIComponent(fullProduct.code));setExpandedActionsCode(null);}}
                      className="flex items-center justify-center gap-2 rounded-lg p-2 bg-[#F8F9FA] text-[#55565A] text-xs font-bold hover:bg-orange-50">
                      <Calculator className="w-4 h-4 text-[#E06518]" />
                      ثبت درخواست پیش‌فاکتور
                    </button>
                    <div className="flex gap-2">
                      <button type="button" onClick={()=>toggleWishlist(fullProduct.code)}
                        aria-label={isFav?'حذف از علاقه‌مندی‌ها':'افزودن به علاقه‌مندی‌ها'}
                        className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 p-2 text-xs">
                        <Heart className={`w-4 h-4 ${isFav?'text-[#E06518] fill-[#E06518]':''}`} />
                        علاقه‌مندی
                      </button>
                      <button type="button" onClick={event=>handleQuickInquiry(fullProduct,event)}
                        aria-label="ثبت درخواست پیش‌فاکتور"
                        className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 p-2 text-xs">
                        <FileText className="w-4 h-4" />
                        ثبت درخواست
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

    </section>
  );
};
