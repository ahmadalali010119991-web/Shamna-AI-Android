CREATE TABLE IF NOT EXISTS midan_schedule.awareness_diagnostic_v1 (
 bucket smallint PRIMARY KEY CHECK(bucket BETWEEN 0 AND 31),
 slot_at timestamptz NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('transport_timeout','transport_error','invalid_response_json','caption_mismatch','receipt_received','telegram_rejected','telegram_response_unverified','receipt_confirmed','receipt_rejected','receipt_database_error')),
 http_status smallint CHECK(http_status BETWEEN 100 AND 599),
 checked_at timestamptz NOT NULL
);
ALTER TABLE midan_schedule.awareness_diagnostic_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON midan_schedule.awareness_diagnostic_v1 FROM PUBLIC, anon, authenticated;
CREATE FUNCTION midan_schedule.record_awareness_diagnostic_v1(p_attempt uuid,p_outcome text,p_status smallint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $body$
DECLARE target timestamptz; observed timestamptz:=clock_timestamp();
BEGIN
 IF session_user NOT IN ('postgres','midan_dispatch_sender_login_v1') THEN RAISE insufficient_privilege; END IF;
 IF p_outcome IS NULL OR p_outcome NOT IN ('transport_timeout','transport_error','invalid_response_json','caption_mismatch','receipt_received','telegram_rejected','telegram_response_unverified','receipt_confirmed','receipt_rejected','receipt_database_error')
   OR p_status NOT BETWEEN 100 AND 599 THEN RETURN false; END IF;
 SELECT slot_at INTO target FROM midan_schedule.dispatch WHERE kind='awareness' AND attempt=p_attempt AND state IN ('sending','sent','failed','uncertain');
 IF target IS NULL OR observed NOT BETWEEN target AND target+interval '22 minutes' THEN RETURN false; END IF;
 INSERT INTO midan_schedule.awareness_diagnostic_v1 AS a(bucket,slot_at,outcome,http_status,checked_at)
 VALUES (mod(floor(extract(epoch from target)/86400)::bigint,32)::smallint,target,p_outcome,p_status,observed)
 ON CONFLICT(bucket) DO UPDATE SET slot_at=excluded.slot_at,outcome=excluded.outcome,http_status=excluded.http_status,checked_at=excluded.checked_at
 WHERE a.slot_at<excluded.slot_at OR (a.slot_at=excluded.slot_at AND a.outcome<>'receipt_confirmed');
 RETURN true;
END $body$;
REVOKE ALL ON FUNCTION midan_schedule.record_awareness_diagnostic_v1(uuid,text,smallint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION midan_schedule.record_awareness_diagnostic_v1(uuid,text,smallint) TO midan_dispatch_sender_login_v1;
