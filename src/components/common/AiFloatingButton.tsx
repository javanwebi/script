import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { ChevronUp, Instagram, LoaderCircle, MessageCircle, Phone, Send, Sparkles, X } from "lucide-react";
import "./floating-quick-actions.css";
import { consumeForzaTextStream } from "../../utils/forzaStreamClient";

const forzaWorkspaceMark = "/images/brand/forza-logo-mark.webp";

/** FORZA workspace emblem derived from the user-supplied orange triangular logo.
 * Kept under the old component name to preserve every existing call site.
 */
export const CognivoGeometricLogo: React.FC<{
  className?: string;
  size?: number;
}> = ({ className = "w-5 h-5", size }) => (
  <img
    src={forzaWorkspaceMark}
    alt=""
    aria-hidden="true"
    draggable={false}
    decoding="async"
    className={`object-contain shrink-0 ${className}`}
    style={size ? { width: size, height: size } : undefined}
  />
);

export interface ForzaProductAssistantContextData {
  productCode: string;
  familyCode?: string;
  productName: string;
  categoryName?: string;
  brand?: string;
  size?: string;
  specs?: Array<{ key: string; value: string }>;
}

type ForzaProductAssistantContextValue = {
  productContext: ForzaProductAssistantContextData | null;
  setProductContext: React.Dispatch<React.SetStateAction<ForzaProductAssistantContextData | null>>;
};

const ForzaProductAssistantContext = createContext<ForzaProductAssistantContextValue | null>(null);

export const ForzaProductAssistantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [productContext, setProductContext] = useState<ForzaProductAssistantContextData | null>(null);
  const value = useMemo(() => ({ productContext, setProductContext }), [productContext]);
  return <ForzaProductAssistantContext.Provider value={value}>{children}</ForzaProductAssistantContext.Provider>;
};

const noopSetProductContext: ForzaProductAssistantContextValue["setProductContext"] = () => undefined;

export function useForzaProductAssistant() {
  return useContext(ForzaProductAssistantContext) || {
    productContext: null,
    setProductContext: noopSetProductContext,
  };
}

/* FORZA remains the single floating action; the separate help pop-up is retired. */
type ContactChannel = { label: string; href: string | null; icon: React.ReactNode; className: string };

const optionalSocialLink = (candidate: string | undefined, domain: string): string | null => {
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || (host !== domain && host !== "www." + domain)) return null;
    if (!url.pathname || url.pathname === "/") return null;
    return url.href;
  } catch {
    return null;
  }
};

/** Mobile FORZA contact sheet; desktop keeps direct workspace navigation. */
export const AiFloatingButton: React.FC<{ showAssistant?: boolean }> = ({ showAssistant = true }) => {
  const navigate = useNavigate();
  const { productContext } = useForzaProductAssistant();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [productPanelOpen, setProductPanelOpen] = useState(false);
  const [productNudgeDismissed, setProductNudgeDismissed] = useState(false);
  const [productQuestion, setProductQuestion] = useState("");
  const [lastProductQuestion, setLastProductQuestion] = useState("");
  const [productAnswer, setProductAnswer] = useState("");
  const [productBusy, setProductBusy] = useState(false);
  const [productError, setProductError] = useState("");
  const productAbort = useRef<AbortController | null>(null);
  const productContextKey = productContext
    ? (productContext.familyCode || "") + ":" + productContext.productCode
    : "";
  const [dragOffset, setDragOffset] = useState(0);
  const touchStart = useRef<number | null>(null);
  const dragOffsetRef = useRef(0);
  const closeButton = useRef<HTMLButtonElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    productAbort.current?.abort();
    setProductPanelOpen(false);
    setProductNudgeDismissed(false);
    setProductQuestion("");
    setLastProductQuestion("");
    setProductAnswer("");
    setProductError("");
    setProductBusy(false);
  }, [productContextKey]);

  useEffect(() => () => productAbort.current?.abort(), []);

  useEffect(() => {
    if (!productPanelOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProductPanelOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [productPanelOpen]);

  const openWorkspace = () => {
    touchStart.current = null;
    setDragOffset(0);
    setSheetOpen(false);
    if (productContext) {
      const params = new URLSearchParams({
        productCode: productContext.productCode,
        productName: productContext.productName,
        productSize: productContext.size || "",
      });
      navigate("/ai-consult?" + params.toString());
      return;
    }
    navigate("/ai-consult");
  };

  const openProductPanel = () => {
    setProductNudgeDismissed(true);
    setProductPanelOpen(true);
  };

  const sendProductQuestion = async (questionOverride?: string) => {
    const question = (questionOverride ?? productQuestion).trim();
    if (!question || !productContext || productBusy) return;
    productAbort.current?.abort();
    const controller = new AbortController();
    productAbort.current = controller;
    setLastProductQuestion(question);
    setProductQuestion("");
    setProductAnswer("");
    setProductError("");
    setProductBusy(true);
    const specs = (productContext.specs || [])
      .filter(spec => spec.key && spec.value)
      .slice(0, 10)
      .map(spec => spec.key + ": " + spec.value)
      .join("؛ ");
    const query = [
      "مشاوره مهندسی درباره محصول انتخاب‌شده در وب‌سایت صنعت پیش.",
      "نام قطعه: " + productContext.productName,
      productContext.familyCode ? "خانواده محصول: " + productContext.familyCode : "",
      productContext.categoryName ? "دسته‌بندی: " + productContext.categoryName : "",
      productContext.brand ? "برند: " + productContext.brand : "",
      productContext.size ? "مدل یا ابعاد انتخاب‌شده: " + productContext.size : "",
      specs ? "مشخصات فنی ثبت‌شده: " + specs : "",
      "سؤال مشتری: " + question,
      "به فارسی پاسخ بده؛ ابتدا به همین قطعه و مشخصات ثبت‌شده ارجاع بده. اگر اطلاعات برای نتیجه قطعی کافی نیست، سؤال تکمیلی مشخص بپرس. کدهای حسابداری و شناسه‌های داخلی را به مشتری نمایش نده و سازگاری فنی را بدون شواهد قطعی اعلام نکن.",
    ].filter(Boolean).join("\n");
    try {
      const response = await fetch("/api/ai/consult-stream", {
        method: "POST",
        credentials: "same-origin",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          history: [],
          includeAudio: false,
          productCodes: productContext.productCode ? [productContext.productCode] : [],
        }),
      });
      await consumeForzaTextStream(response, (_chunk, full) => {
        if (!controller.signal.aborted) setProductAnswer(full);
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        setProductError(error instanceof Error && error.message === "forza_stream_unavailable"
          ? "ارتباط با مشاور FORZA موقتاً برقرار نشد. دوباره تلاش کنید."
          : "پاسخ مشاوره دریافت نشد. لطفاً دوباره تلاش کنید.");
      }
    } finally {
      if (productAbort.current === controller) setProductBusy(false);
    }
  };

  const handleLauncherClick = () => {
    if (productContext) {
      openProductPanel();
      return;
    }
    if (window.matchMedia("(max-width: 1023px)").matches) {
      setSheetOpen(true);
    } else {
      navigate("/ai-consult");
    }
  };

  useEffect(() => {
    if (!sheetOpen) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.classList.add("sanat-forza-contact-open");
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = overflow;
      document.body.classList.remove("sanat-forza-contact-open");
      window.removeEventListener("keydown", onKeyDown);
      launcher.current?.focus();
    };
  }, [sheetOpen]);

  const onTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    // Only the top grab handle and the dedicated swipe cue initiate navigation.
    // Scrolling contact details or touching communication links must never navigate.
    if (!(event.target as Element).closest(".sp-forza-contact__swipe, .sp-forza-contact__swipe-cta")) return;
    touchStart.current = event.touches[0]?.clientY ?? null;
    dragOffsetRef.current = 0;
  };
  const onTouchMove = (event: React.TouchEvent<HTMLElement>) => {
    if (touchStart.current === null) return;
    const delta = touchStart.current - (event.touches[0]?.clientY ?? touchStart.current);
    dragOffsetRef.current = Math.max(0, delta);
    setDragOffset(Math.min(125, dragOffsetRef.current));
  };
  const onTouchEnd = () => {
    const shouldEnter = touchStart.current !== null && dragOffsetRef.current > 58;
    touchStart.current = null;
    dragOffsetRef.current = 0;
    setDragOffset(0);
    if (shouldEnter) openWorkspace();
  };

  const channels: ContactChannel[] = [
    {
      label: "واتساپ",
      href: "https://wa.me/989903427027",
      icon: <MessageCircle size={23} strokeWidth={1.9}/>,
      className: "sp-forza-contact__channel--whatsapp",
    },
    {
      label: "تلگرام",
      href: optionalSocialLink(import.meta.env.VITE_SANATPISH_TELEGRAM_URL, "t.me"),
      icon: <Send size={23} strokeWidth={1.8}/>,
      className: "sp-forza-contact__channel--telegram",
    },
    {
      label: "اینستاگرام",
      href: optionalSocialLink(import.meta.env.VITE_SANATPISH_INSTAGRAM_URL, "instagram.com"),
      icon: <Instagram size={23} strokeWidth={1.8}/>,
      className: "sp-forza-contact__channel--instagram",
    },
    {
      label: "ایتا",
      href: optionalSocialLink(import.meta.env.VITE_SANATPISH_EITAA_URL, "eitaa.com"),
      icon: <span className="sp-forza-contact__eitaa-symbol" aria-hidden="true">e</span>,
      className: "sp-forza-contact__channel--eitaa",
    },
  ];
  return (
    <>
    <div className="store-ai-quick-actions" role="group" aria-label="دسترسی سریع به میزکار FORZA">
      {showAssistant && productContext && !productPanelOpen && !productNudgeDismissed && (
        <div className="sp-forza-product-nudge" data-testid="forza-product-nudge" dir="rtl">
          <button type="button" className="sp-forza-product-nudge__open" onClick={openProductPanel}>
            <span className="sp-forza-product-nudge__eyebrow"><Sparkles size={13} aria-hidden="true" /> راهنمای هوشمند همین محصول</span>
            <strong>برای این قطعه نیاز به مشاوره دارید؟</strong>
            <span className="sp-forza-product-nudge__product">{productContext.productName}</span>
            <span className="sp-forza-product-nudge__cta">گفتگو با FORZA <ChevronUp size={14} aria-hidden="true" /></span>
          </button>
          <button type="button" className="sp-forza-product-nudge__dismiss" onClick={() => setProductNudgeDismissed(true)} aria-label="بستن پیشنهاد مشاوره"><X size={13} /></button>
        </div>
      )}
      {showAssistant && (
        <button
          type="button"
          className="store-assistant unified-ai-launcher"
          ref={launcher}
          onClick={handleLauncherClick}
          aria-haspopup="dialog"
          aria-expanded={productContext ? productPanelOpen : sheetOpen}
          aria-label={productContext ? "مشاوره FORZA درباره " + productContext.productName : "مشاوره و راه‌های ارتباطی FORZA"}
        >
          <CognivoGeometricLogo size={29} />
          <span>میزکار FORZA</span>
        </button>
      )}
    </div>
    {showAssistant && productContext && productPanelOpen && createPortal(
      <div className="sp-forza-product-assistant" dir="rtl">
        <section className="sp-forza-product-assistant__panel" role="dialog" aria-modal="false" aria-label="مشاوره تخصصی FORZA درباره محصول">
          <header className="sp-forza-product-assistant__header">
            <div className="sp-forza-product-assistant__identity">
              <span className="sp-forza-product-assistant__logo"><CognivoGeometricLogo size={34} /></span>
              <span><strong>FORZA</strong><small>مشاور فنی صنعت پیش</small></span>
            </div>
            <button type="button" onClick={() => setProductPanelOpen(false)} aria-label="بستن مشاوره FORZA"><X size={18} /></button>
          </header>
          <div className="sp-forza-product-assistant__context">
            <span>محصول در حال بررسی</span>
            <strong>{productContext.productName}</strong>
            {(productContext.brand || productContext.size) && (
              <small>{[productContext.brand, productContext.size].filter(Boolean).join(" · ")}</small>
            )}
          </div>
          <div className="sp-forza-product-assistant__conversation" aria-live="polite">
            <div className="sp-forza-product-assistant__message sp-forza-product-assistant__message--assistant">
              <strong>FORZA</strong>
              <p>می‌توانم برای انتخاب مدل، بررسی ابعاد، شناخت مشخصات و تطبیق این قطعه با نیاز خط تولید راهنمایی‌تان کنم. چه چیزی را بررسی کنیم؟</p>
            </div>
            {lastProductQuestion && (
              <div className="sp-forza-product-assistant__message sp-forza-product-assistant__message--user">
                <strong>شما</strong><p>{lastProductQuestion}</p>
              </div>
            )}
            {productAnswer && (
              <div className="sp-forza-product-assistant__message sp-forza-product-assistant__message--assistant">
                <strong>FORZA</strong><p>{productAnswer}</p>
              </div>
            )}
            {productBusy && (
              <div className="sp-forza-product-assistant__typing" role="status"><LoaderCircle size={15} /> در حال بررسی مشخصات این قطعه…</div>
            )}
            {productError && <p className="sp-forza-product-assistant__error" role="alert">{productError}</p>}
          </div>
          <div className="sp-forza-product-assistant__quick-prompts">
            {[
              "برای انتخاب مدل مناسب چه ابعادی مهم است؟",
              "این قطعه با چه شرایط کاری سازگار است؟",
              "برای معادل‌یابی چه اطلاعاتی لازم دارید؟",
            ].map(prompt => (
              <button key={prompt} type="button" disabled={productBusy} onClick={() => void sendProductQuestion(prompt)}>{prompt}</button>
            ))}
          </div>
          <form className="sp-forza-product-assistant__form" onSubmit={event => { event.preventDefault(); void sendProductQuestion(); }}>
            <textarea value={productQuestion} onChange={event => setProductQuestion(event.target.value)} rows={2} maxLength={1200} placeholder="سؤال خود را درباره همین قطعه بنویسید…" aria-label="سؤال برای مشاور FORZA" />
            <button type="submit" disabled={productBusy || !productQuestion.trim()} aria-label="ارسال سؤال به FORZA"><Send size={17} /></button>
          </form>
          <div className="sp-forza-product-assistant__footer">
            <button type="button" onClick={openWorkspace}>ورود به میزکار کامل FORZA <ChevronUp size={13} /></button>
          </div>
        </section>
      </div>,
      document.body
    )}
    {showAssistant && sheetOpen && createPortal(
      <div className="sp-forza-contact" dir="rtl">
        <div className="sp-forza-contact__backdrop" onClick={() => setSheetOpen(false)} aria-hidden="true" />
        <section
          className="sp-forza-contact__sheet sp-forza-contact__sheet--reference"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sp-forza-contact-title"
          aria-describedby="sp-forza-contact-desc"
          data-testid="forza-mobile-contact-sheet"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
          style={{ transform: dragOffset ? `translateY(-${dragOffset}px)` : undefined }}
        >
          <div className="sp-forza-contact__swipe" aria-hidden="true">
            <span className="sp-forza-contact__handle"/>
          </div>
          <button ref={closeButton} className="sp-forza-contact__close"
            type="button" onClick={() => setSheetOpen(false)} aria-label="بستن راه‌های ارتباطی">
            <X size={18}/>
          </button>
          <div
            className="sp-forza-contact__swipe-cta"
            data-testid="forza-swipe-instruction"
            role="link"
            tabIndex={0}
            aria-label="برای ورود به میزکار هوش مصنوعی، این پنل را با انگشت به بالا بکشید یا با صفحه‌کلید Enter بزنید."
            onKeyDown={event => {
              if (event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openWorkspace();
              }
            }}
          >
            <div className="sp-forza-contact__swipe-visual" aria-hidden="true">
              <div className="sp-forza-contact__swipe-arrows">
                <ChevronUp size={29} className="sp-forza-contact__arrow sp-forza-contact__arrow--top" />
                <ChevronUp size={29} className="sp-forza-contact__arrow sp-forza-contact__arrow--middle" />
                <ChevronUp size={29} className="sp-forza-contact__arrow sp-forza-contact__arrow--bottom" />
              </div>
            </div>
            <div className="sp-forza-contact__swipe-copy">
              <h2 id="sp-forza-contact-title">
                برای مشاوره هوش مصنوعی
                <span>صفحه را به بالا بکشید</span>
              </h2>
              <p id="sp-forza-contact-desc">
                از طریق فورزا (FORZA) با ما در ارتباط باشید و مشاوره تخصصی
                برای انتخاب و تأمین قطعات صنعتی دریافت کنید.
              </p>
            </div>
          </div>
          <div className="sp-forza-contact__inner">
            <div className="sp-forza-contact__channels" aria-label="پیام‌رسان‌ها و شبکه‌های اجتماعی">
              {channels.map(channel => channel.href ? (
                <a key={channel.label} href={channel.href} target="_blank" rel="noopener noreferrer"
                  className={`sp-forza-contact__channel ${channel.className}`} aria-label={`ارتباط از طریق ${channel.label}`}>
                  <span className="sp-forza-contact__channel-icon">{channel.icon}</span>
                  <span>{channel.label}</span>
                </a>
              ) : (
                <div key={channel.label} className={`sp-forza-contact__channel ${channel.className} is-unavailable`}
                  aria-label={`${channel.label}؛ آدرس رسمی هنوز ثبت نشده`} title="آدرس رسمی هنوز ثبت نشده">
                  <span className="sp-forza-contact__channel-icon">{channel.icon}</span>
                  <span>{channel.label}</span>
                  <small>به‌زودی</small>
                </div>
              ))}
            </div>
            <a className="sp-forza-contact__phone" href="tel:03535254703">
              <span className="sp-forza-contact__phone-copy">
                <strong>تماس با کارشناسان صنعت پیش</strong>
                <span dir="ltr">۰۳۵-۳۵۲۵۴۷۰۳</span>
              </span>
              <span className="sp-forza-contact__phone-icon"><Phone size={24}/></span>
            </a>
          </div>
        </section>
      </div>,
      document.body
    )}
    </>
  );
};