BEGIN;
INSERT INTO crm.shipping_carriers(id,name,active,updated_by) VALUES ('00000000-0000-4000-8000-000000000001','CI carrier',true,'ci');
INSERT INTO crm.shipping_services(id,carrier_id,name,fee_mode,fee_toman,active,updated_by) VALUES ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','CI service','fixed',123,true,'ci');
INSERT INTO crm.quote_checkout_requests(id,inquiry_id,quote_revision,customer_id,auth_user_id,document_id,document_number,currency,subtotal,tax_amount,document_total,shipping_service_id,shipping_revision,carrier_revision,carrier_name,service_name,shipping_mode,shipping_amount,final_amount,payment_method,payment_status,address_id,shipping_address,recipient_name,recipient_phone)
VALUES('00000000-0000-4000-8000-000000000003','q-ci',2,'customer-ci','00000000-0000-4000-8000-000000000004','doc-ci','1','IRR',1001,100,1101,'00000000-0000-4000-8000-000000000002',1,1,'CI carrier','CI service','fixed',1230,2331,'online','awaiting_gateway','00000000-0000-4000-8000-000000000005','CI address','CI name','');
DO $$
BEGIN
 BEGIN
  UPDATE crm.quote_checkout_requests SET payment_status='paid';
  RAISE EXCEPTION 'unverified payment marked paid';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 BEGIN
  UPDATE crm.quote_checkout_requests SET final_amount=1;
  RAISE EXCEPTION 'inconsistent final amount accepted';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 BEGIN
  UPDATE crm.quote_checkout_requests SET payment_method='credit',payment_status='awaiting_credit_review';
  RAISE EXCEPTION 'missing credit term accepted';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
END $$;
ROLLBACK;
