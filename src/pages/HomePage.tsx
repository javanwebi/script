import { HomeCategoryStrip, HomeTrustStrip, HomeForzaBanner } from "../components/storefront/HomeSequence";
import {HomeAiIntroduction,HomeIndustryShowcase,HomeMembership} from '../components/storefront/HomeDiscovery';
import {HomeKnowledge} from './DiscoveryPages';
import {
  HomeAssist,
  IndustrialServices,
  HomeAboutSection,
  WhySanatPish,
} from "../components/storefront/HomeOverview";
import React, { useState, useRef, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Camera,
  Sparkles,
  Headphones,
  Shield,
  ShieldCheck,
  Building,
  Truck,
  Award,
  Share2,
  FileText,
  Calculator,
  Flame,
  Phone,
  CheckCircle2,
  Factory,
  Zap,
  Cpu,
  Gem,
  Wheat,
  Play,
  Mouse,
  Clock,
  Layers,
  Package,
  Settings,
  Building2,
  History,
  FileCheck2,
  Warehouse,
  PhoneCall,
  MapPin,
  Lightbulb,
  BookOpen,
} from "lucide-react";
import { CATEGORIES } from "../data/categories";
import { STORE_ASSETS } from "../assets/images";
const LazyVisualSearch = React.lazy(() => import("../components/search/AiVisualPartSearchModal").then(m => ({default:m.AiVisualPartSearchModal})));
import { OurClientsSection } from "../components/home/OurClientsSection";

import { HighUtilityProductsSection } from "../components/home/HighUtilityProductsSection";
import { MainBrandsBanner } from "../components/home/MainBrandsBanner";

export const HomePage: React.FC = () => {
  // Modals state
  const [isVisualSearchOpen, setIsVisualSearchOpen] = useState(false);

  // Homepage campaign hero: the three supplied 16:9 banners.
  const [heroSlideIndex, setHeroSlideIndex] = useState(0);
  const heroSlides = [
    {
      id: "home-hero-01",
      src: "/images/home/home-hero-01.jpg",
      alt: "بنر صنعت پیش؛ توقف خطوط تولید هرگز، ارسال فوری در کمتر از ۲۴ ساعت",
    },
    {
      id: "home-hero-02",
      src: "/images/home/home-hero-02.jpg",
      alt: "بنر صنعت پیش؛ هوشمندانه‌تر پیدا کنید و مطمئن‌تر انتخاب کنید",
    },
    {
      id: "home-hero-03",
      src: "/images/home/home-hero-03.jpg",
      alt: "بنر صنعت پیش؛ کارگاه ساخت و مهندسی معکوس قطعات خطوط تولید",
    },
  ] as const;

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setHeroSlideIndex((prev) => (prev + 1) % heroSlides.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [heroSlides.length]);

  const handleNextSlide = () => {
    setHeroSlideIndex((prev) => (prev + 1) % heroSlides.length);
  };

  const handlePrevSlide = () => {
    setHeroSlideIndex((prev) => (prev - 1 + heroSlides.length) % heroSlides.length);
  };

  // Touch gestures let mobile visitors move between the original full-width banners.
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    touchEndX.current = null;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    touchEndX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const diff = touchStartX.current - touchEndX.current;
    if (diff > 40) handleNextSlide();
    else if (diff < -40) handlePrevSlide();
    touchStartX.current = null;
    touchEndX.current = null;
  };

  // Industries carousel scroll tracking
  const industriesScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);

  // Categories carousel scroll tracking
  const categoriesScrollRef = useRef<HTMLDivElement>(null);

  const handleCatScrollLeft = () => {
    if (categoriesScrollRef.current) {
      categoriesScrollRef.current.scrollBy({ left: -260, behavior: "smooth" });
    }
  };

  const handleCatScrollRight = () => {
    if (categoriesScrollRef.current) {
      categoriesScrollRef.current.scrollBy({ left: 260, behavior: "smooth" });
    }
  };

  const checkIndustriesScroll = () => {
    const el = industriesScrollRef.current;
    if (!el) return;
    const scrolled = Math.abs(el.scrollLeft) > 10;
    setCanScrollRight(scrolled);
  };

  const handleScrollLeft = () => {
    const el = industriesScrollRef.current;
    if (el) {
      el.scrollBy({ left: -320, behavior: "smooth" });
      setCanScrollRight(true);
    }
  };

  const handleScrollRight = () => {
    const el = industriesScrollRef.current;
    if (el) {
      el.scrollBy({ left: 320, behavior: "smooth" });
      setTimeout(checkIndustriesScroll, 350);
    }
  };

  // 6 Covered Industries matching user requirements
  const coveredIndustries = [
    {
      id: 1,
      title: "صنعت کاشی و سرامیک",
      image: STORE_ASSETS.industries.ceramic,
      icon: Flame,
      link: "/category/ceramic-tiles",
    },
    {
      id: 2,
      title: "صنعت نساجی و پارچه",
      image: STORE_ASSETS.industries.textile,
      icon: Cpu,
      link: "/category/textile-machinery",
    },
    {
      id: 3,
      title: "صنعت بسته‌بندی و کارتنسازی",
      image: STORE_ASSETS.industries.robotArm,
      icon: Package,
      link: "/category/packaging-carton",
    },
    {
      id: 4,
      title: "صنایع غذایی و نوشیدنی",
      image: STORE_ASSETS.industries.foodBottles,
      icon: Wheat,
      link: "/category/food-beverage",
    },
    {
      id: 5,
      title: "صنعت ماشین‌سازی و تجهیزات صنعتی",
      image: STORE_ASSETS.industries.manufacturing,
      icon: Factory,
      link: "/category/machinery-equipment",
    },
    {
      id: 6,
      title: "صنایع لاستیک و پلاستیک",
      image: STORE_ASSETS.industries.bgPlant || STORE_ASSETS.categories.belts,
      icon: Settings,
      link: "/category/rubber-plastics",
    },
  ];

  return (
    <div className="home-refined w-full text-right font-sans pb-6 overflow-x-hidden relative">
      {/* 1. HOMEPAGE HERO — three supplied campaign banners, kept at their native 16:9 ratio. */}
      <section
        id="home-hero"
        className="home-hero home-hero-campaign relative w-full overflow-hidden border-b border-slate-200 bg-white"
      >
        <div
          className="relative isolate w-full aspect-video overflow-hidden bg-white"
          role="region"
          aria-roledescription="carousel"
          aria-label="بنرهای اسلایدی صفحه اصلی"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {heroSlides.map((slide, idx) => {
            const isActive = idx === heroSlideIndex;
            return (
              <img
                key={slide.id}
                src={slide.src}
                alt={isActive ? slide.alt : ""}
                aria-hidden={!isActive}
                loading={idx === 0 ? "eager" : "lazy"}
                fetchPriority={isActive ? "high" : "low"}
                decoding="async"
                width={1280}
                height={720}
                className={"absolute inset-0 h-full w-full object-contain transition-opacity duration-700 ease-in-out " + (isActive ? "z-10 opacity-100" : "z-0 opacity-0")}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-center gap-3 bg-white px-3 py-2.5" aria-label="کنترل اسلایدهای بنر">
          <button
            type="button"
            onClick={handlePrevSlide}
            aria-label="بنر قبلی"
            className="grid h-9 w-9 place-items-center rounded-full border border-slate-200 bg-white text-[#55565A] transition hover:border-[#E56B1E] hover:text-[#E56B1E] active:scale-95"
          >
            <ChevronRight size={18} />
          </button>
          <div className="flex items-center gap-2" role="group" aria-label="انتخاب بنر">
            {heroSlides.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => setHeroSlideIndex(idx)}
                aria-label={"نمایش بنر " + (idx + 1)}
                aria-pressed={idx === heroSlideIndex}
                className={"h-2 rounded-full transition-all duration-300 " + (idx === heroSlideIndex ? "w-7 bg-[#E56B1E]" : "w-2 bg-slate-300 hover:bg-slate-400")}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={handleNextSlide}
            aria-label="بنر بعدی"
            className="grid h-9 w-9 place-items-center rounded-full border border-slate-200 bg-white text-[#55565A] transition hover:border-[#E56B1E] hover:text-[#E56B1E] active:scale-95"
          >
            <ChevronLeft size={18} />
          </button>
        </div>

        <div className="mobile-hero-actions lg:hidden grid grid-cols-1 sm:grid-cols-2 gap-2.5 px-4 pb-4">
          <button
            type="button"
            onClick={() => setIsVisualSearchOpen(true)}
            className="mobile-hero-action flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl border border-[#D95F14] bg-gradient-to-l from-[#E96C1B] to-[#C9500E] px-4 py-3 text-[12px] font-extrabold text-white shadow-[0_5px_16px_rgba(213,91,20,.22)] transition active:scale-[.985]"
          >
            <Camera size={19} strokeWidth={2} />
            <span>شناسایی قطعه با هوش مصنوعی</span>
            <ArrowLeft size={16} />
          </button>
          <Link
            to="/contact"
            className="mobile-hero-action flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-[12px] font-bold text-[#55565A] shadow-[0_3px_12px_rgba(28,35,45,.06)] transition hover:border-orange-200 hover:text-[#C95B17] active:scale-[.985]"
          >
            <PhoneCall size={18} strokeWidth={1.9} />
            <span>تماس با واحد فروش فوری</span>
            <ArrowLeft size={15} className="text-slate-400" />
          </Link>
        </div>
      </section>
      <HomeCategoryStrip />
      <OurClientsSection />
      <div id="home-utility-products" className="home-sequence-products"><HighUtilityProductsSection /></div>
      <HomeIndustryShowcase />
      <section id="home-brands" className="home-brands-kept" aria-label="برندهای همکار صنعت پیش"><div className="editorial-wrap home-brands-heading"><div><span className="store-eyebrow">شناخت برند، انتخاب آگاهانه</span><h2>برندها در امتداد حرکت صنعت</h2></div><Link to="/brands" className="editorial-text-link">آشنایی با همه برندها <ArrowLeft size={17}/></Link></div><MainBrandsBanner /></section>
      <WhySanatPish />
      <HomeAboutSection />
      <HomeForzaBanner />
      <HomeKnowledge />
      <HomeMembership />
      {isVisualSearchOpen && <React.Suspense fallback={null}>
        <LazyVisualSearch isOpen onClose={() => setIsVisualSearchOpen(false)} />
      </React.Suspense>}
    </div>
  );
};
