"""Conservative parser for observed Android apksigner certificate output."""
import re

LEGACY = re.compile(r'^Signer #(\d+) certificate SHA-256 digest: ([0-9a-fA-F]{64})[ \t]*$')
MODERN = re.compile(r'^V3\.0 Signer: certificate SHA-256 digest: ([0-9a-fA-F]{64})[ \t]*$')


def parse_certificates(output):
    """Return sorted certificate fingerprints, or None for ambiguous output.

    Support the legacy numbered format and the observed single-signer V3.0
    format of SDK build-tools 37.0.0. Other schemes/rotation formats fail closed.
    Caller must independently check the SDK exit code and the v2 fingerprints.
    """
    lines=output.splitlines()
    cert_lines=[s for s in lines if 'certificate SHA-256 digest:' in s]
    if not cert_lines:
        return None
    old=[LEGACY.fullmatch(s) for s in cert_lines]
    counts=[s for s in lines if s.startswith('Number of signers:')]
    if all(old):
        ids=[int(m.group(1)) for m in old]
        certs=[m.group(2).lower() for m in old]
        if sorted(ids)!=list(range(1,len(ids)+1)) or len(set(certs))!=len(certs):
            return None
        if counts and counts!=['Number of signers: '+str(len(ids))]:
            return None
        return sorted(certs)
    if len(cert_lines)!=1 or counts!=['Number of signers: 1']:
        return None
    match=MODERN.fullmatch(cert_lines[0])
    if not match:
        return None
    required=('Verified using v2 scheme (APK Signature Scheme v2): true',
              'Verified using v3 scheme (APK Signature Scheme v3): true')
    if any(lines.count(s)!=1 for s in required):
        return None
    for s in lines:
        if s.startswith(('Verified using v3.1 scheme','Verified using v3.2 scheme')) and not s.endswith(': false'):
            return None
    return [match.group(1).lower()]
