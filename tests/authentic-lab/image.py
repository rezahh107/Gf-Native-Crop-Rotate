#!/usr/bin/env python3
"""Generate a deterministic synthetic two-color PNG without dependencies."""
import struct, zlib, pathlib, sys, hashlib
width, height = 400, 200
colors = (b"\x17\xa2\x67", b"\xd1\x31\xa8") if len(sys.argv)>2 and sys.argv[2]=='alternate' else (b"\x22\x66\xdd", b"\xdd\x55\x22")
raw = b"".join(
    b"\0" + b"".join(
        (colors[0] if x < width // 2 else colors[1])
        for x in range(width)
    )
    for _ in range(height)
)
def chunk(tag, content):
    return struct.pack(">I",len(content)) + tag + content + struct.pack(">I",zlib.crc32(tag + content)&0xffffffff)
data=(b"\x89PNG\r\n\x1a\n" +
      chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,2,0,0,0)) +
      chunk(b"IDAT",zlib.compress(raw,9)) +
      chunk(b"IEND",b""))
path=pathlib.Path(sys.argv[1]);path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
print("SYNTHETIC_PNG",width,height,len(data),hashlib.sha256(data).hexdigest())
