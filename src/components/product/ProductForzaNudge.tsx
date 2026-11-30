import React, { useEffect, useState } from 'react';
import { ArrowUpLeft, X } from 'lucide-react';
import { CognivoGeometricLogo } from '../common/AiFloatingButton';
import './product-forza-nudge.css';

interface ProductForzaNudgeProps {
  productCode: string;
  productName: string;
  onConsult: () => void;
}

/** A quiet, product-aware FORZA invitation shown once per product per browser tab. */
export function ProductForzaNudge({ productCode, productName, onConsult }: ProductForzaNudgeProps) {
  const [visible, setVisible] = useState(false);
  const [visibleFor, setVisibleFor] = useState('');

  useEffect(() => {
    setVisible(false);
    setVisibleFor('');
    if (!productCode || !productName) return;

    const storageKey = 'sanatpish:forza-product-nudge:' + productCode;
    try {
      if (window.sessionStorage.getItem(storageKey) === 'shown') return;
      window.sessionStorage.setItem(storageKey, 'shown');
    } catch {
      // Storage can be unavailable in private browsing; the in-memory prompt still works.
    }

    const timer = window.setTimeout(() => {
      setVisibleFor(productCode);
      setVisible(true);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [productCode, productName]);

  if (!visible || visibleFor !== productCode) return null;

  return (
    <aside
      className="sp-product-forza-nudge"
      dir="rtl"
      role="status"
      aria-live="polite"
      aria-label="پیشنهاد مشاوره FORZA برای این محصول"
      data-testid="product-forza-nudge"
      data-product-code={productCode}
    >
      <div className="sp-product-forza-nudge__top">
        <span className="sp-product-forza-nudge__brand">
          <CognivoGeometricLogo size={34} />
          <span>FORZA <small>مشاور هوشمند قطعات</small></span>
        </span>
        <button
          type="button"
          className="sp-product-forza-nudge__close"
          onClick={() => setVisible(false)}
          aria-label="بستن پیشنهاد FORZA"
        >
          <X size={16} />
        </button>
      </div>
      <p className="sp-product-forza-nudge__eyebrow">یک بررسی پیش از انتخاب</p>
      <h3>برای انتخاب «{productName}» به مشاوره نیاز دارید؟</h3>
      <p className="sp-product-forza-nudge__description">
        می‌توانیم ابعاد، کاربرد و سازگاری این قطعه را با شرایط خط تولیدتان بررسی کنیم.
      </p>
      <button
        type="button"
        className="sp-product-forza-nudge__action"
        onClick={() => {
          setVisible(false);
          onConsult();
        }}
      >
        بررسی این قطعه با FORZA
        <ArrowUpLeft size={16} />
      </button>
    </aside>
  );
}
