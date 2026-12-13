import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AccountAccess } from '../components/auth/AccountAccess';

export function RegisterPage(){
  const [params]=useSearchParams();
  const requested=params.get('returnTo')||'/consumer-dashboard';
  const destination=requested.startsWith('/')&&!requested.startsWith('//')?requested:'/consumer-dashboard';
  return (
    <main className="account-page-shell" dir="rtl">
      <div className="account-page-topline">
        <Link to="/">
          بازگشت به سایت صنعت پیش
          <ArrowLeft size={16} />
        </Link>
      </div>
      <div className="account-page-frame">
        <AccountAccess initial='register' returnTo={destination} presentation="page"/>
      </div>
    </main>
  );
}
