"""Offline, deliberately narrow APK v2 audit. Not an Android installation verifier.
No network, no APK execution, no release authorization. RSA/SHA-256 (0x0103) only.
"""
import hashlib, hmac, io, re, struct, zipfile
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.exceptions import InvalidSignature

MAX=20*1024*1024
class AuditError(ValueError): pass

def require(ok):
    if not ok: raise AuditError('invalid_or_unsupported_apk')
def u16(b,i):
    require(0<=i<=len(b)-2);return struct.unpack_from('<H',b,i)[0]
def u32(b,i):
    require(0<=i<=len(b)-4);return struct.unpack_from('<I',b,i)[0]
def u64(b,i):
    require(0<=i<=len(b)-8);return struct.unpack_from('<Q',b,i)[0]
def lp(b,i):
    n=u32(b,i);i+=4;require(n<=len(b)-i);return b[i:i+n],i+n
def seq(b):
    i=0
    while i<len(b):
        x,i=lp(b,i);require(bool(x));yield x

def records(b):
    out={}
    for r in seq(b):
        k=u32(r,0);v,i=lp(r,4);require(i==len(r) and k not in out);out[k]=v
    return out

def chunk_digest(parts):
    ds=[]
    for p in parts:
        for i in range(0,len(p),1048576):
            c=p[i:i+1048576];ds.append(hashlib.sha256(b'\xa5'+struct.pack('<I',len(c))+c).digest())
    return hashlib.sha256(b'\x5a'+struct.pack('<I',len(ds))+b''.join(ds)).digest()

def verify_v2(b):
    require(1024<=len(b)<=MAX)
    # EOCD must end precisely at EOF; reject split/ZIP64 archives.
    candidates=[i for i in range(max(0,len(b)-65557),len(b)-21) if b[i:i+4]==b'PK\x05\x06' and i+22+u16(b,i+20)==len(b)]
    require(len(candidates)==1);e=candidates[0]
    require(u16(b,e+4)==u16(b,e+6)==0 and u16(b,e+8)==u16(b,e+10) and u16(b,e+10)<65535)
    cd=u32(b,e+16);require(32<=cd<=e and cd+u32(b,e+12)==e and b[cd-16:cd]==b'APK Sig Block 42')
    size=u64(b,cd-24);start=cd-size-8;require(start>=0 and size>=24 and u64(b,start)==size)
    blocks={};i=start+8
    while i<cd-24:
        n=u64(b,i);i+=8;require(4<=n<=cd-24-i);k=u32(b,i);require(k not in blocks);blocks[k]=b[i+4:i+n];i+=n
    require(i==cd-24 and 0x7109871a in blocks)
    v2=blocks[0x7109871a];signers,end=lp(v2,0);require(end==len(v2))
    footer=bytearray(b[e:]);struct.pack_into('<I',footer,16,start)
    expected=chunk_digest([b[:start],b[cd:e],footer]);certs=[]
    for signer in seq(signers):
        signed,i=lp(signer,0);sig,i=lp(signer,i);pub,i=lp(signer,i);require(i==len(signer))
        dig,i=lp(signed,0);chain,i=lp(signed,i);attrs,i=lp(signed,i);require(signed[i:] in (b"", b"\0\0\0\0"))
        d=records(dig);s=records(sig);require(list(d)==list(s)==[0x0103])
        require(hmac.compare_digest(d[0x0103],expected))
        cs=list(seq(chain));require(bool(cs));cert=x509.load_der_x509_certificate(cs[0]);key=cert.public_key()
        require(isinstance(key,rsa.RSAPublicKey) and key.key_size>=2048 and key.public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)==pub)
        try:key.verify(s[0x0103],signed,padding.PKCS1v15(),hashes.SHA256())
        except InvalidSignature:raise AuditError('signature_invalid') from None
        certs.append(hashlib.sha256(cs[0]).hexdigest())
    require(bool(certs) and len(certs)==len(set(certs)))
    return {'certificate_sha256':certs,'v2_verified':True,'v3_present':0xf05368c0 in blocks or 0x1b93ad61 in blocks}

def strings(b):
    count=u32(b,8);flags=u32(b,16);start=u32(b,20);head=u16(b,2);require(count<=100000 and head+4*count<=start<=len(b));out=[]
    def l8(p):
        require(p<len(b));v=b[p];p+=1
        if v&128:require(p<len(b));v=((v&127)<<8)|b[p];p+=1
        return v,p
    def l16(p):
        v=u16(b,p);p+=2
        if v&32768:v=((v&32767)<<16)|u16(b,p);p+=2
        return v,p
    for i in range(count):
        p=start+u32(b,head+i*4);require(p<len(b))
        if flags&256:
            _,p=l8(p);n,p=l8(p);require(p+n<len(b) and b[p+n]==0);out.append(b[p:p+n].decode('utf-8','strict'))
        else:
            n,p=l16(p);require(p+n*2+2<=len(b) and b[p+n*2:p+n*2+2]==b'\0\0');out.append(b[p:p+n*2].decode('utf-16le','strict'))
    return out

def manifest(b):
    with zipfile.ZipFile(io.BytesIO(b)) as z:
        entries=z.infolist();require(len(entries)<=20000 and len({x.filename for x in entries})==len(entries))
        m=z.getinfo('AndroidManifest.xml');require(0<m.file_size<=1048576 and not(m.flag_bits&1));raw=z.read(m)
    require(u16(raw,0)==3 and u16(raw,2)==8 and u32(raw,4)==len(raw))
    i=8;pool=None
    while i<len(raw):
        typ=u16(raw,i);head=u16(raw,i+2);n=u32(raw,i+4);require(8<=head<=n<=len(raw)-i);c=raw[i:i+n];i+=n
        if typ==1:require(pool is None);pool=strings(c)
        if typ==0x102:
            require(pool is not None and head==16 and n>=36)
            def string(idx):
                require(idx<len(pool));return pool[idx]
            require(string(u32(c,20))=='manifest')
            off=16+u16(c,24);step=u16(c,26);count=u16(c,28);require(step==20 and off>=36 and off+step*count<=len(c));attrs={}
            for j in range(count):
                p=off+j*step;ns=u32(c,p);name=string(u32(c,p+4));val=u32(c,p+8);require(u16(c,p+12)==8);kind=c[p+15];data=u32(c,p+16)
                namespace=None if ns==0xffffffff else string(ns);k=(namespace,name);require(k not in attrs)
                attrs[k]=(string(val) if val!=0xffffffff else string(data) if kind==3 else None,kind,data)
            android='http://schemas.android.com/apk/res/android'
            pkg=attrs[(None,'package')][0];v=attrs[(android,'versionName')][0];_,kind,code=attrs[(android,'versionCode')]
            require(isinstance(pkg,str) and re.fullmatch(r'[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+',pkg) and isinstance(v,str) and re.fullmatch(r'[A-Za-z0-9._+-]{1,64}',v) and kind in (16,17) and 0<code<=2147483647)
            require((android,'versionCodeMajor') not in attrs or attrs[(android,'versionCodeMajor')][2]==0)
            return {'package':pkg,'version':v,'code':code}
    raise AuditError('manifest_missing')

def inspect_apk(b):
    try:return {**verify_v2(b),**manifest(b),'sha256':hashlib.sha256(b).hexdigest(),'bytes':len(b),'publication_authorized':False}
    except (ValueError,KeyError,IndexError,struct.error,zipfile.BadZipFile,RuntimeError,NotImplementedError) as e:
        if isinstance(e,AuditError):raise
        raise AuditError('invalid_or_unsupported_apk') from None
