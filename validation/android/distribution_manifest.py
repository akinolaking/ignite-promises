# Read Android's binary XML manifest directly from a signed APK; used when
# Android SDK build tools are unavailable, alongside Android apksig verification.
import sys,struct as s,zipfile,json
u16=lambda d,i:s.unpack_from('<H',d,i)[0]
u32=lambda d,i:s.unpack_from('<I',d,i)[0]
def length(d,i,utf8):
 if utf8:
  n=d[i];return (((n&127)<<8)|d[i+1],i+2) if n&128 else (n,i+1)
 n=u16(d,i);return (((n&32767)<<16)|u16(d,i+2),i+4) if n&32768 else (n,i+2)
with zipfile.ZipFile(sys.argv[1]) as z:
 d=z.read('AndroidManifest.xml')
 native=any(n.startswith('lib/') and n.endswith('.so') for n in z.namelist())
i=u16(d,2); strings=[]; result={}; seen_application=False
while i<len(d):
 t,h,size=s.unpack_from('<HHI',d,i)
 if size<h or not size or i+size>len(d):raise ValueError('Invalid XML chunk')
 if t==1:
  count,_,flags,start,_=s.unpack_from('<IIIII',d,i+8)
  for j in range(count):
   p=i+start+u32(d,i+h+j*4);utf8=bool(flags&0x100);n,p=length(d,p,utf8)
   if utf8:n,p=length(d,p,True)
   strings.append(d[p:p+n*(1 if utf8 else 2)].decode('utf-8' if utf8 else 'utf-16le'))
 if t==0x102:
  tag=strings[u32(d,i+20)]
  if tag in ('manifest','application'):
   start,asize,count=s.unpack_from('<HHH',d,i+24);attrs={}
   for j in range(count):
    p=i+16+start+j*asize;ns,idx,raw=s.unpack_from('<III',d,p);ty=d[p+15];val=u32(d,p+16)
    attrs[strings[idx]]=strings[raw] if raw!=0xffffffff else strings[val] if ty==3 else val
   if tag=='manifest':result={k:attrs[k] for k in ('package','versionCode','versionName')}
   else:
    seen_application=True
    result['debuggable']=attrs.get('debuggable',False) not in (0,False,'false')
 i+=size
if not seen_application or not result:raise ValueError('Required manifest elements missing')
result['native']=native
print(json.dumps(result))
