"""Optional offline Android SDK cross-check. Never authorizes publication."""
import os, subprocess, tempfile
from pathlib import Path
from .apk_audit import inspect_apk, AuditError, MAX

from .sdk_output import parse_certificates


def cross_check(data, executable):
    """Use a locally installed, operator-selected official apksigner executable.

    No shell, external services, signing keys or publication. Reject disagreement
    between the independent v2 audit and the SDK. Strict warning policy.
    """
    result={'sdk_verified':False,'publication_authorized':False}
    if not isinstance(data,bytes) or not 1024<=len(data)<=MAX:
        return {**result,'sdk_result':'invalid_apk'}
    try:
        info=inspect_apk(data)
    except AuditError:
        return {**result,'sdk_result':'local_audit_rejected'}
    if not executable:
        return {**result,'sdk_result':'sdk_unavailable'}
    path=Path(executable)
    if not path.is_absolute() or not path.is_file() or not os.access(path,os.X_OK):
        return {**result,'sdk_result':'sdk_unavailable'}
    try:
        with tempfile.TemporaryDirectory(prefix='apk-sdk-audit-') as tmp:
            apk=Path(tmp)/'candidate.apk'
            apk.write_bytes(data);apk.chmod(0o600)
            completed=subprocess.run([str(path),'verify','--verbose','--print-certs','-Werr',str(apk)],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=45,check=False,env={**os.environ,'LC_ALL':'C'})
    except (OSError,subprocess.TimeoutExpired):
        return {**result,'sdk_result':'sdk_execution_failed'}
    if completed.returncode!=0:
        return {**result,'sdk_result':'sdk_rejected'}
    output=completed.stdout.decode('utf-8','replace')
    certs=parse_certificates(output)
    if certs is None:
        return {**result,'sdk_result':'sdk_output_invalid'}
    if certs!=sorted(info['certificate_sha256']):
        return {**result,'sdk_result':'sdk_signer_disagreement'}
    return {**result,'sdk_verified':True,'sdk_result':'sdk_and_v2_verified','sdk_certificate_sha256':certs}
