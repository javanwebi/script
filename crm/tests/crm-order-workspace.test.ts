import test from 'node:test';
import assert from 'node:assert/strict';
import { describeOrder, displayStatus, ORDER_LABELS, FIN_LABELS, availableOrderLine } from '../shared/orderWorkspace.ts';
test('draft and cancelled orders do not advertise warehouse dispatch',()=>{
 assert.equal(describeOrder({status:'draft',financialStatus:'paid',supplyStatus:'ready'}).target,'overview');
 assert.equal(describeOrder({status:'cancelled'}).target,'history');
 assert.equal(displayStatus(ORDER_LABELS,'draft'),'پیش‌نویس');
 assert.equal(displayStatus(FIN_LABELS,'pending_verification'),'در انتظار تأیید مالی');
});
test('warehouse preparation and finance are parallel; finance still blocks departure',()=>{
 assert.equal(describeOrder({status:'confirmed',supplyStatus:'pending_check',financialStatus:'unpaid'}).owner,'انبار و مالی');
 assert.equal(describeOrder({status:'confirmed',supplyStatus:'ready',financialStatus:'unpaid'}).target,'payment');
 assert.equal(describeOrder({status:'in_progress',supplyStatus:'ready',financialStatus:'credit_approved'}).target,'shipment');
});
test('shipping availability excludes active reservations and already delivered items',()=>{
 const line={id:'a',sku:'A',quantity:10,shippedQuantity:2,returnedQuantity:1,suppliedQuantity:6};
 const ship=[{status:'ready',items:[{orderItemId:'a',quantity:3}]},{status:'delivered',items:[{orderItemId:'a',quantity:2}]},{status:'cancelled',items:[{orderItemId:'a',quantity:9}]}];
 const returns=[{status:'open',quantityApplied:false,items:[{sku:'A',quantity:1}]}];
 assert.deepEqual(availableOrderLine(line,ship,returns),{ship:5,return:0,supply:4});
});
