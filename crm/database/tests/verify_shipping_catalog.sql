-- Disposable CI database only; roll back all fixture data.
BEGIN;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM crm.shipping_carriers) OR EXISTS(SELECT 1 FROM crm.shipping_services) THEN RAISE EXCEPTION 'shipping migration must not seed fake rates'; END IF;
END $$;
INSERT INTO crm.shipping_carriers(id,name,active,updated_by) VALUES
 ('00000000-0000-4000-8000-000000000001','Test carrier A',true,'ci'),
 ('00000000-0000-4000-8000-000000000002','Test carrier B',false,'ci');
INSERT INTO crm.shipping_services(id,carrier_id,name,fee_mode,fee_toman,active,updated_by) VALUES
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','Fixed','fixed',12345,true,'ci'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','Collect','collect',0,true,'ci'),
 ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000002','Hidden carrier','fixed',1,true,'ci'),
 ('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000001','Hidden service','fixed',1,false,'ci');
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM crm.shipping_services s JOIN crm.shipping_carriers c ON c.id=s.carrier_id WHERE s.active AND c.active;
 IF n <> 2 THEN RAISE EXCEPTION 'inactive shipping entities leaked'; END IF;
 BEGIN
   UPDATE crm.shipping_services SET fee_toman=1 WHERE fee_mode='collect';
   RAISE EXCEPTION 'invalid collect fee accepted';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 BEGIN
   UPDATE crm.shipping_services SET fee_toman=-1 WHERE fee_mode='fixed';
   RAISE EXCEPTION 'negative fee accepted';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 BEGIN
   DELETE FROM crm.shipping_carriers WHERE active;
   RAISE EXCEPTION 'carrier with services deleted';
 EXCEPTION WHEN foreign_key_violation THEN NULL;
 END;
 UPDATE crm.shipping_services SET revision=revision+1,fee_toman=23456 WHERE id='00000000-0000-4000-8000-000000000011' AND revision=1;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'first tariff revision update failed'; END IF;
 UPDATE crm.shipping_services SET fee_toman=34567 WHERE id='00000000-0000-4000-8000-000000000011' AND revision=1;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'stale revision accepted'; END IF;
END $$;
ROLLBACK;
