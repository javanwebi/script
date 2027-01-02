import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('industrial part inquiry requires an exact catalogue SKU and the customer assigned price list',()=>{
 const source=readFileSync(new URL('../src/components/IndustrialProfileView.tsx',import.meta.url),'utf8');
 assert.match(source,/const catalogMatch = part\.sku[\s\S]{0,180}ci\.sku\.toLowerCase\(\) === part\.sku!/);
 assert.match(source,/rawGradePrice===undefined\|\|rawGradePrice===null\|\|!Number\.isFinite\(gradePrice\)\|\|gradePrice<=0/);
 assert.doesNotMatch(source,/FORZA-PART|prices\?\.\[contact\.priceListId\]\)\s*:\s*0|unitPrice:\s*[^,]+\?[^,]+:\s*0/);
 assert.match(source,/unitPrice:\s*gradePrice/);
});

test('industrial machine follow-up uses an explicitly selected date and existing CRM activities only',()=>{
 const source=readFileSync(new URL('../src/components/IndustrialProfileView.tsx',import.meta.url),'utf8');
 assert.match(source,/type="date"/);
 assert.match(source,/rawDate:dueDate/);
 assert.match(source,/crmApi\.createActivity/);
 assert.match(source,/این تاریخ از سابقه نصب\/تعویض استنباط نشده/);
});
