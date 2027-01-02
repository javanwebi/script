import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workspaceGroups, visibleWorkspaceGroups, workspaceTitle, visibleSalesWorkflow, activeSalesWorkflow, permittedWorkspaceRoute, routeFromHash, mobileWorkspaceRoutes, settingsRouteForTab, settingsTabForRoute, workspaceGroupFor, canAct, canViewSettingsTab } from '../src/navigation.ts';
import type { EffectiveAuthInfo } from '../src/types.ts';

test('CRM navigation has unique operational destinations, not placeholder routes', () => {
  const ids = workspaceGroups.flatMap(group => group.routes.map(route => route.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['inquiries-online','inquiries-direct','inquiries-other','inquiries','documents-center','sepidar-proforma-queue','warehouse-ops','price-lists','finance']) assert.ok(ids.includes(id), id);
  for (const id of ['products','supply','orders-supply','finance-approvals']) assert.ok(!ids.includes(id), id);
  assert.notEqual(workspaceTitle('inquiries-online'), workspaceTitle('inquiries-direct'));
});
test('customer returns and warehouse quarantine have distinct operational destinations',()=>{
 const returns=workspaceGroups.flatMap(g=>g.routes).find(r=>r.id==='orders-returns');
 const warehouse=workspaceGroups.flatMap(g=>g.routes).find(r=>r.id==='warehouse-ops');
 assert.ok(returns);assert.ok(warehouse);
 assert.match(returns.label,/مشتری/);
 assert.match(warehouse.label,/قرنطینه/);
 assert.notEqual(returns.id,warehouse.id);
});

test('workspace navigation honors effective view permissions per route', () => {
  const auth = {
    roleCodes: ['salesman'], roleNames: [], isSuperAdmin: false, dataScope: 'assigned',
    permissions: { inquiries: ['view'], contacts: ['view'] },
    commercialLimits: {}
  } as EffectiveAuthInfo;
  const ids = visibleWorkspaceGroups(auth).flatMap(group => group.routes.map(route => route.id));
  assert.ok(ids.includes('inquiries-online'));
  assert.ok(ids.includes('contacts'));
  assert.ok(!ids.includes('finance'));
  assert.ok(!ids.includes('warehouse-ops'));
  assert.ok(!ids.includes('settings-system'));
});

test('sales workflow navigation exposes authorized stages and preserves separate intake routes', () => {
  const auth = { isSuperAdmin: false, permissions: { inquiries: ['view'], proformas: ['view'] } } as EffectiveAuthInfo;
  assert.deepEqual(visibleSalesWorkflow(auth).map(step => step.id), ['inquiries', 'proformas', 'sepidar-proforma-queue']);
  assert.equal(activeSalesWorkflow('inquiries-online'), 'inquiries');
  assert.equal(activeSalesWorkflow('inquiries-direct'), 'inquiries');
  assert.equal(activeSalesWorkflow('orders-shipping'), 'orders-shipping');
  assert.equal(activeSalesWorkflow('settings-system'), undefined);
});

test('every canonical menu route survives browser URL and known aliases resolve',()=>{
 for(const group of workspaceGroups)for(const route of group.routes){
  assert.equal(routeFromHash('#crm/'+route.id),route.id);
  assert.equal(workspaceGroupFor(route.id)?.id,group.id);
 }
 assert.equal(permittedWorkspaceRoute('settings'),'settings-system');
 assert.equal(permittedWorkspaceRoute('orders-supply'),'warehouse-ops');
 assert.equal(permittedWorkspaceRoute('supply'),'warehouse-ops');
 assert.equal(routeFromHash('#crm/orders-supply'),'warehouse-ops');
 assert.equal(routeFromHash('#crm/supply'),'warehouse-ops');
 assert.equal(permittedWorkspaceRoute('analytics'),'analytics-dashboard');
 assert.equal(permittedWorkspaceRoute('finance-approvals'),'finance');
 assert.equal(permittedWorkspaceRoute('settings-users'),'staff');
 assert.equal(permittedWorkspaceRoute('settings-integrations'),'integrations');
 assert.equal(routeFromHash('#crm/settings-users'),'staff');
 assert.equal(routeFromHash('#crm/settings-integrations'),'integrations');
 assert.equal(permittedWorkspaceRoute('not-a-real-page'),null);
});
test('finance and warehouse-only staff have role-relevant mobile destinations',()=>{
 const finance={permissions:{finance:['view']},isSuperAdmin:false} as EffectiveAuthInfo;
 const shipping={permissions:{shipping:['view']},isSuperAdmin:false} as EffectiveAuthInfo;
 assert.deepEqual(mobileWorkspaceRoutes(finance),['workspace','finance']);
 assert.deepEqual(mobileWorkspaceRoutes(shipping),['workspace','orders-shipping']);
 assert.equal(permittedWorkspaceRoute('warehouse-exit',shipping),'warehouse-exit');
 assert.equal(permittedWorkspaceRoute('warehouse-ops',shipping),null);
 assert.equal(permittedWorkspaceRoute('analytics-goals',finance),null);
 assert.equal(canAct(finance,'finance','create'),false);
});
test('sensitive settings tabs require their owning module permissions',()=>{
 const settingsOnly={isSuperAdmin:false,permissions:{settings:['view','edit']}} as EffectiveAuthInfo;
 const financeSettings={isSuperAdmin:false,permissions:{settings:['view','edit'],finance:['view','edit']}} as EffectiveAuthInfo;
 const staffSettings={isSuperAdmin:false,permissions:{settings:['view'],staff:['view']}} as EffectiveAuthInfo;
 const integrationSettings={isSuperAdmin:false,permissions:{settings:['view'],integrations:['view']}} as EffectiveAuthInfo;
 assert.equal(canViewSettingsTab(settingsOnly,'payment'),false);
 assert.equal(permittedWorkspaceRoute('settings-payment',settingsOnly),null);
 assert.equal(canViewSettingsTab(financeSettings,'payment'),true);
 const financialsOnly={isSuperAdmin:false,permissions:{settings:['view'],finance:['view_financials']},commercialLimits:{canViewFinancials:false}} as unknown as EffectiveAuthInfo;
 const commercialFinancials={isSuperAdmin:false,permissions:{settings:['view']},commercialLimits:{canViewFinancials:true}} as unknown as EffectiveAuthInfo;
 assert.equal(canViewSettingsTab(financialsOnly,'payment'),true);
 assert.equal(permittedWorkspaceRoute('settings-payment',financialsOnly),'settings-payment');
 assert.equal(canViewSettingsTab(commercialFinancials,'payment'),true);
 assert.equal(permittedWorkspaceRoute('settings-payment',financeSettings),'settings-payment');
 const moduleScoped={isSuperAdmin:false,permissions:{settings:['view'],sms:['view'],contacts:[],activities:['view'],automation:[]}} as EffectiveAuthInfo;
 assert.equal(canViewSettingsTab(moduleScoped,'sms'),true);
 assert.equal(canViewSettingsTab(moduleScoped,'contacts'),false);
 assert.equal(canViewSettingsTab(moduleScoped,'activities'),true);
 assert.equal(canViewSettingsTab(moduleScoped,'automation'),false);
 assert.equal(canViewSettingsTab(moduleScoped,'lostReasons'),false);
 assert.equal(canViewSettingsTab(moduleScoped,'leadSources'),false);
 assert.equal(canViewSettingsTab(moduleScoped,'formBuilder'),false);
 assert.equal(canViewSettingsTab(moduleScoped,'reservation'),false);

 assert.equal(permittedWorkspaceRoute('settings-contacts',moduleScoped),null);
 assert.equal(permittedWorkspaceRoute('settings-sms',moduleScoped),'settings-sms');
 assert.equal(canViewSettingsTab(settingsOnly,'auditLogs'),false);
 assert.equal(permittedWorkspaceRoute('settings-auditLogs',settingsOnly),null);
 assert.equal(canViewSettingsTab(staffSettings,'auditLogs'),true);
 assert.equal(canViewSettingsTab(integrationSettings,'auditLogs'),true);
 assert.equal(permittedWorkspaceRoute('settings-auditLogs',staffSettings),'settings-auditLogs');
});
test('settings submenus preserve their destination without duplicate main navigation',()=>{
 for(const tab of ['baseSettings','sms','ticketing','activities','auditLogs','import','export','formBuilder']){
  const route=settingsRouteForTab(tab);
  assert.equal(permittedWorkspaceRoute(route),route);
  assert.equal(settingsTabForRoute(route),tab);
 }
 assert.ok(!visibleWorkspaceGroups().flatMap(g=>g.routes).some(r=>r.id==='settings-ticketing'));
 assert.ok(!workspaceGroups.flatMap(g=>g.routes).some(r=>r.id==='settings-users'||r.id==='settings-integrations'));
});
