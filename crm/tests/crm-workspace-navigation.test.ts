import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workspaceGroups, visibleWorkspaceGroups, workspaceTitle, visibleSalesWorkflow, activeSalesWorkflow } from '../src/navigation.ts';
import type { EffectiveAuthInfo } from '../src/types.ts';

test('CRM navigation has unique operational destinations, not placeholder routes', () => {
  const ids = workspaceGroups.flatMap(group => group.routes.map(route => route.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['inquiries-online','inquiries-direct','inquiries-other','inquiries','documents-center','sepidar-proforma-queue','warehouse-ops','orders-supply','price-lists','finance']) assert.ok(ids.includes(id), id);
  for (const id of ['products','supply','finance-approvals']) assert.ok(!ids.includes(id), id);
  assert.notEqual(workspaceTitle('inquiries-online'), workspaceTitle('inquiries-direct'));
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
