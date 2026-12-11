"""Bounded MediaWiki retries; retain maxlag and obey Retry-After.
No concurrency, IP rotation, or bypass of source limits.
"""
import json
import urllib.error
import email.utils
import time

def retry_seconds(value, now):
    if not value:return 0
    try:return max(0,float(value))
    except (ValueError,TypeError):
        try:return max(0,email.utils.parsedate_to_datetime(value).timestamp()-now())
        except (ValueError,TypeError,OverflowError):return 0

class SourceCooldown(ValueError):
    pass

def fetch_json(open_request, *, deadline, clock=time.monotonic, wall=time.time, sleep=time.sleep, attempts=4):
    for attempt in range(attempts):
        if clock()>=deadline:raise SourceCooldown('batch time budget')
        retry=None;error=None
        try:
            raw,headers=open_request()
            data=json.loads(raw)
            if not isinstance(data,dict):raise ValueError('invalid API object')
            error=data.get('error')
            if not error:return data
            if error.get('code') not in ('maxlag','ratelimited'):raise ValueError('API: '+str(error.get('code','error')))
            retry=headers.get('Retry-After')
            reason='API: '+error['code']
        except urllib.error.HTTPError as ex:
            if ex.code not in (429,503):raise
            retry=ex.headers.get('Retry-After') if ex.headers else None
            reason='HTTP '+str(ex.code)
        wait=max(5*(2**attempt),retry_seconds(retry,wall()))
        if attempt+1>=attempts or clock()+wait+1>=deadline:
            raise SourceCooldown(reason+'; retry deferred')
        print(reason+'; respecting retry interval '+str(round(wait,1))+'s',flush=True)
        sleep(wait)
    raise SourceCooldown('retry budget exhausted')
