"""Exercise the actual PHP multipart boundary without WordPress or GF; synthetic files only."""
import base64, json, os, socket, struct, subprocess, time, urllib.request, zlib
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
def chunk(tag, data):
    return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
png = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b'\0\xff\0\0'))+chunk(b'IEND',b'')
jpg = base64.b64decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxyiiiv3E8w//Z')
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
url=f'http://127.0.0.1:{port}/'
server=subprocess.Popen(['php','-S',f'127.0.0.1:{port}',str(ROOT/'tests/native-upload-http.php')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
def post(name=None,data=b'',marker='confirmed',field='input_3',query=''):
    boundary='gfncr-synthetic-boundary'; parts=[]
    if marker is not None:
        parts.append(b'Content-Disposition: form-data; name="gfncr_confirm_5_3"\r\n\r\n'+marker.encode())
    if name is not None:
        parts.append(f'Content-Disposition: form-data; name="{field}"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n'.encode()+data)
    body=b''.join(b'--'+boundary.encode()+b'\r\n'+x+b'\r\n' for x in parts)+b'--'+boundary.encode()+b'--\r\n'
    with urllib.request.urlopen(urllib.request.Request(url+query, data=body,headers={'Content-Type':'multipart/form-data; boundary='+boundary}),timeout=3) as res:
        return json.load(res)
try:
    for _ in range(50):
        try: urllib.request.urlopen(url,timeout=.2).close();break
        except OSError: time.sleep(.05)
    else: raise RuntimeError('PHP HTTP server unavailable')
    cases=[('valid PNG','real.png',png,True),('valid JPEG','real.JPG',jpg,True),('forged marker/text','fake.png',b'not an image',False),('mismatched type','fake.jpg',png,False),('unsupported extension','fake.txt',png,False)]
    for label,name,data,expected in cases:
        result=post(name,data);assert result['actual_upload'] and result['valid'] is expected,(label,result);print('PASS',label)
    assert post('real.png',png,None)['valid'] is False
    assert post('real.png',png,field='input_3[]')['valid'] is False
    assert post('',b'',None)['valid'] is True
    assert post(marker=None)['valid'] is True
    # A pending edit has already cleared the native FileList. Do not silently accept it as optional empty.
    assert post(marker='pending')['valid'] is False, 'pending empty upload silently accepted'
    assert post('',b'',marker='pending')['valid'] is False
    assert post('real.png',png,marker='pending')['valid'] is False
    assert post(marker='pending',query='?off=1')['valid'] is True
    assert post(marker='pending',query='?native_error=1')['message']=='native failure'
    # A confirmed or untouched retry may have a host-owned temporary file; do not require a second upload.
    assert post(marker='confirmed')['valid'] is True
    assert post('fake.png',b'text',query='?off=1')['valid'] is True
    assert post('fake.png',b'text',query='?native_error=1')['message']=='native failure'
    print('PASS missing marker, malformed array, empty optional, opt-out, native error preservation')
finally:
    server.terminate();server.wait(timeout=5)
