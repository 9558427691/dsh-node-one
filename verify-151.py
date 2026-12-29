"""Compare npm 1.5.1 with an isolated rebuild of the original Git tree."""
import base64, difflib, hashlib, io, pathlib, subprocess, sys, tarfile, tempfile, urllib.request, zipfile

commit = 'aa1e22c08d0b420fb8bfaf108e15171aed244320'
url = 'https://registry.npmjs.org/dsh-node-one/-/dsh-node-one-1.5.1.tgz'
expected = '8fvtH1id9IBCtTNok8sMkg+8VPwF9xslsxY0bE2qYeVy2PcPNaJxmppiNr96ztKvnVe8beYnbyzb3+5CT49jpw=='
raw = pathlib.Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(url, timeout=40).read()
if base64.b64encode(hashlib.sha512(raw).digest()).decode() != expected:
    sys.exit('npm SHA-512 mismatch')
published = {}
with tarfile.open(fileobj=io.BytesIO(raw), mode='r:gz') as tar:
    for entry in tar:
        if entry.isdir(): continue
        if not entry.isfile() or not entry.name.startswith('package/') or entry.name[8:] in published:
            sys.exit('unexpected archive member')
        published[entry.name[8:]] = tar.extractfile(entry).read()
def files(root):
    return {p.relative_to(root).as_posix():p.read_bytes() for p in root.rglob('*') if p.is_file()}
with tempfile.TemporaryDirectory() as temp:
    root = pathlib.Path(temp)
    data = subprocess.check_output(['git','-c','core.autocrlf=false','archive','--format=zip',commit])
    zipfile.ZipFile(io.BytesIO(data)).extractall(root)
    original = files(root/'plugin')
    subprocess.run(['node','src/bundle-oss.mjs'], cwd=root, check=True)
    rebuilt = files(root/'plugin')
    print('npm verified, files and bytes:',len(published),sum(map(len,published.values())))
    print('Rebuild matches Git:',original==rebuilt)
    for name in sorted(original.keys() | published.keys() | rebuilt.keys()):
        a,b = original.get(name),published.get(name)
        print(name, *[(len(v),hashlib.sha256(v).hexdigest()) if v is not None else 'missing' for v in (a,b)])
        if a!=b and None not in (a,b):
            print('EOL only:',a.replace(b'\r\n',b'\n')==b.replace(b'\r\n',b'\n'))
            for line in difflib.unified_diff(a.decode().splitlines(True),b.decode().splitlines(True),n=0):
                print(repr(line[:180]))
    sys.exit(0 if original==published==rebuilt else 1)
