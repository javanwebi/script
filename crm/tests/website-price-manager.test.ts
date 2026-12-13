import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Request, Response } from 'express';
import { requireWebsitePriceManager } from '../server/routes/websitePricePolicyRoutes';
import SettingsSidebar from '../src/components/settings/SettingsSidebar';

test('price settings menu and server guard are both manager-only',()=>{
  let status=200;
  let continued=0;
  let cache='';
  const res={setHeader:(_name:string,value:string)=>{cache=value;},status(n:number){status=n;return this;},json(){} } as unknown as Response;
  const invoke=(isSuperAdmin:boolean)=>requireWebsitePriceManager({staffAuth:{isSuperAdmin,permissions:{settings:['edit']}}} as unknown as Request,res,()=>{continued++;});
  invoke(false);
  assert.equal(status,403);
  assert.equal(cache,'private, no-store');
  assert.equal(continued,0);
  invoke(true);
  assert.equal(continued,1);
  const navbar=(canManageWebsitePrices:boolean)=>renderToStaticMarkup(createElement(SettingsSidebar,{activeTab:'baseSettings',canManageWebsitePrices,onSelectTab:()=>{}}));
  assert.doesNotMatch(navbar(false),/قیمت‌گذاری سایت/);
  assert.match(navbar(true),/قیمت‌گذاری سایت/);
});
