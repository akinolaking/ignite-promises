// Retire only the former Promises web shell, leaving unrelated origin storage alone.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key==='promises-v1'||key.startsWith('promises-shell-'))await caches.delete(key)
 await self.registration.unregister()
})()))
